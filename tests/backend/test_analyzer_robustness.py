"""Purpose: Edge cases for the portfolio analyzer and its API route — bad tickers, duplicates, single assets, and JSON-safe output."""

import json

import numpy as np
import pandas as pd
import pytest

import app as app_module
from dataload import portfolio_analyzer
from dataload.portfolio_analyzer import PortfolioAnalyzer, normalize_risk_tolerance


def _prices(columns: dict, days=300) -> pd.DataFrame:
    """yfinance-shaped frame; each column is a callable(rng, days) -> closes, or None for no data."""
    rng = np.random.default_rng(7)
    index = pd.bdate_range("2024-01-01", periods=days)
    frame = {}
    for ticker, make in columns.items():
        frame[ticker] = make(rng, days) if make else np.full(days, np.nan)
    return pd.concat({"Adj Close": pd.DataFrame(frame, index=index)}, axis=1)


def _walk(scale=0.01):
    return lambda rng, days: 100 * np.cumprod(1 + rng.normal(0.0004, scale, days))


def _patch(monkeypatch, columns):
    monkeypatch.setattr(portfolio_analyzer.yf, "download", lambda *a, **k: _prices(columns))


@pytest.fixture
def client():
    return app_module.app.test_client()


# ---------- Inputs ----------

@pytest.mark.parametrize("label, expected", [
    ("conservative", "low"), ("Moderate", "medium"), ("balanced", "medium"),
    (" aggressive ", "high"), ("LOW", "low"), ("high", "high"),
])
def test_risk_tolerance_aliases(label, expected) -> None:
    assert normalize_risk_tolerance(label) == expected


def test_unknown_risk_tolerance_is_rejected() -> None:
    with pytest.raises(ValueError, match="risk_tolerance"):
        normalize_risk_tolerance("extreme")


def test_duplicate_tickers_are_combined(monkeypatch) -> None:
    _patch(monkeypatch, {"AAA": _walk(), "BBB": _walk(0.02)})
    frame = pd.DataFrame({"Ticker": ["aaa", "AAA", "BBB"], "Weight": [0.25, 0.25, 0.5]})

    analyzer = PortfolioAnalyzer(frame)

    assert analyzer.portfolio_data == pytest.approx({"AAA": 0.5, "BBB": 0.5})


def test_zero_and_negative_weights_are_ignored(monkeypatch) -> None:
    _patch(monkeypatch, {"AAA": _walk(), "BBB": _walk(0.02)})

    analyzer = PortfolioAnalyzer({"AAA": 0.5, "BBB": 0.5, "CCC": 0.0})

    assert set(analyzer.portfolio_data) == {"AAA", "BBB"}


def test_portfolio_with_no_positive_weight_is_rejected() -> None:
    with pytest.raises(ValueError, match="positive weight"):
        PortfolioAnalyzer({"AAA": 0, "BBB": -1})


# ---------- Missing or short price history ----------

def test_ticker_without_prices_is_excluded_and_weights_rescaled(monkeypatch) -> None:
    _patch(monkeypatch, {"AAA": _walk(), "BBB": _walk(0.02), "TYPO": None})

    report = PortfolioAnalyzer({"AAA": 0.4, "BBB": 0.4, "TYPO": 0.2}).get_summary_report()

    assert report["assets"] == ["AAA", "BBB"]
    assert sum(report["weights"].values()) == pytest.approx(1.0)
    assert report["data_quality"]["excluded"][0]["ticker"] == "TYPO"
    assert report["data_quality"]["excluded"][0]["reason"] == "no price data"
    assert report["data_quality"]["analyzed_weight_pct"] == pytest.approx(80.0)


def test_ticker_missing_from_download_is_excluded(monkeypatch) -> None:
    _patch(monkeypatch, {"AAA": _walk(), "BBB": _walk(0.02)})

    report = PortfolioAnalyzer({"AAA": 0.4, "BBB": 0.4, "GONE": 0.2}).get_summary_report()

    assert [e["ticker"] for e in report["data_quality"]["excluded"]] == ["GONE"]


def test_short_history_is_excluded(monkeypatch) -> None:
    def ipo(rng, days):
        closes = 100 * np.cumprod(1 + rng.normal(0, 0.01, days))
        closes[:-10] = np.nan
        return closes

    _patch(monkeypatch, {"AAA": _walk(), "BBB": _walk(0.02), "NEW": ipo})

    report = PortfolioAnalyzer({"AAA": 0.4, "BBB": 0.4, "NEW": 0.2}).get_summary_report()

    assert report["data_quality"]["excluded"][0] == {
        "ticker": "NEW", "weight": pytest.approx(0.2), "reason": "not enough price history",
    }


def test_all_tickers_without_prices_gives_a_helpful_error(monkeypatch) -> None:
    _patch(monkeypatch, {"XXX": None, "YYY": None})

    with pytest.raises(ValueError, match="No price history found for: XXX, YYY"):
        PortfolioAnalyzer({"XXX": 0.5, "YYY": 0.5})


def test_empty_download_gives_a_helpful_error(monkeypatch) -> None:
    monkeypatch.setattr(portfolio_analyzer.yf, "download", lambda *a, **k: pd.DataFrame())

    with pytest.raises(ValueError, match="No price history"):
        PortfolioAnalyzer({"AAA": 1.0})


def test_non_overlapping_price_history_gives_a_helpful_error(monkeypatch) -> None:
    dates = pd.bdate_range("2024-01-01", periods=300)
    prices = pd.DataFrame(
        {
            "AAA": np.where(np.arange(300) < 100, 100 + np.arange(300), np.nan),
            "BBB": np.where(np.arange(300) >= 200, 200 + np.arange(300), np.nan),
        },
        index=dates,
    )
    monkeypatch.setattr(
        portfolio_analyzer.yf,
        "download",
        lambda *a, **k: pd.concat({"Adj Close": prices}, axis=1),
    )

    with pytest.raises(ValueError, match="Not enough overlapping price history"):
        PortfolioAnalyzer({"AAA": 0.5, "BBB": 0.5})


def test_crypto_weekends_do_not_dilute_stock_volatility(monkeypatch) -> None:
    rng = np.random.default_rng(9)
    every_day = pd.date_range("2024-01-01", periods=420)
    weekdays = every_day[every_day.dayofweek < 5]
    stock = pd.Series(100 * np.cumprod(1 + rng.normal(0, 0.02, len(weekdays))), index=weekdays)
    coin = pd.Series(100 * np.cumprod(1 + rng.normal(0, 0.03, len(every_day))), index=every_day)
    frame = pd.concat({"Adj Close": pd.DataFrame({"STK": stock, "COIN": coin})}, axis=1)
    monkeypatch.setattr(portfolio_analyzer.yf, "download", lambda *a, **k: frame)

    analyzer = PortfolioAnalyzer({"STK": 0.5, "COIN": 0.5})

    assert len(analyzer.returns) == len(weekdays) - 1
    # Daily 2% moves annualize to about 32%; carrying prices over weekends would show ~27%
    assert analyzer.individual_volatility["STK"] == pytest.approx(0.02 * np.sqrt(252), rel=0.1)


# ---------- Small and degenerate portfolios ----------

def test_single_asset_report_is_complete_and_json_safe(monkeypatch) -> None:
    _patch(monkeypatch, {"AAA": _walk()})

    report = PortfolioAnalyzer({"AAA": 1.0}).get_summary_report()

    json.dumps(report, allow_nan=False)
    assert report["correlation_analysis"]["average_pairwise_correlation"] is None
    assert report["diversification"]["effective_number_of_assets"] == pytest.approx(1.0)
    assert report["risk_concentration"]["full_distribution"] == pytest.approx({"AAA": 100.0})
    assert report["pca_clustering"]["clusters"] == {"0": ["AAA"]}


def test_single_asset_from_a_flat_yfinance_frame(monkeypatch) -> None:
    index = pd.bdate_range("2024-01-01", periods=200)
    flat = pd.DataFrame({"Adj Close": 100 * np.cumprod(1 + np.random.default_rng(1).normal(0, 0.01, 200))}, index=index)
    monkeypatch.setattr(portfolio_analyzer.yf, "download", lambda *a, **k: flat)

    analyzer = PortfolioAnalyzer({"AAA": 1.0})

    assert analyzer.volatility > 0
    assert list(analyzer.returns.columns) == ["AAA"]


def test_constant_price_asset_does_not_produce_nan(monkeypatch) -> None:
    _patch(monkeypatch, {"AAA": _walk(), "CASH": lambda rng, days: np.full(days, 1.0) + np.arange(days) * 1e-6})

    report = PortfolioAnalyzer({"AAA": 0.5, "CASH": 0.5}).get_summary_report()

    json.dumps(report, allow_nan=False)


def test_two_identical_assets_land_in_one_cluster(monkeypatch) -> None:
    same = _walk()
    closes = same(np.random.default_rng(3), 300)
    _patch(monkeypatch, {"AAA": lambda r, d: closes, "BBB": lambda r, d: closes * 2, "CCC": _walk(0.03)})

    clusters = PortfolioAnalyzer({"AAA": 0.3, "BBB": 0.3, "CCC": 0.4}).get_summary_report()["pca_clustering"]["clusters"]

    assert ["AAA", "BBB"] in clusters.values()


# ---------- Metrics ----------

def test_risk_contributions_account_for_correlation(monkeypatch) -> None:
    rng = np.random.default_rng(5)
    days = 300
    market = rng.normal(0, 0.01, days)
    hedge = -market + rng.normal(0, 0.002, days)
    _patch(monkeypatch, {
        "MKT": lambda r, d: 100 * np.cumprod(1 + market),
        "HEDGE": lambda r, d: 100 * np.cumprod(1 + hedge),
        "OTHER": lambda r, d: 100 * np.cumprod(1 + rng.normal(0, 0.01, days)),
    })

    dist = PortfolioAnalyzer({"MKT": 0.4, "HEDGE": 0.3, "OTHER": 0.3})._risk_concentration()["full_distribution"]

    assert sum(dist.values()) == pytest.approx(100.0)
    assert dist["HEDGE"] < dist["OTHER"]


def test_risk_alignment_reports_direction(monkeypatch) -> None:
    _patch(monkeypatch, {"AAA": _walk(), "BBB": _walk()})
    analyzer = PortfolioAnalyzer({"AAA": 0.5, "BBB": 0.5}, risk_tolerance="conservative")
    analyzer.volatility = 0.30

    assert analyzer._risk_alignment()["direction"] == "riskier"
    analyzer.risk_tolerance = "high"
    analyzer.volatility = 0.05
    assert analyzer._risk_alignment()["direction"] == "safer"


def test_report_has_extended_metrics(monkeypatch) -> None:
    _patch(monkeypatch, {"AAA": _walk(), "BBB": _walk(0.02)})

    report = PortfolioAnalyzer({"AAA": 0.5, "BBB": 0.5}).get_summary_report()

    assert report["value_at_risk_95"] < 0
    assert report["annual_return"] is not None
    assert report["sortino_ratio"] is not None
    assert report["diversification"]["diversification_ratio"] >= 1.0 - 1e-9
    assert report["data_quality"]["observations"] > 200
    assert report["correlation_analysis"]["most_correlated_pair"]["assets"] == ["AAA", "BBB"]
    assert report["pca_clustering"]["factors"][0]["name"] == "PC1"


# ---------- API route ----------

@pytest.mark.parametrize("payload, phrase", [
    ({"risk_tolerance": "extreme", "portfolio_data": [{"Ticker": "A", "Weight": 1}]}, "risk_tolerance"),
    ({"lookback_days": 10, "portfolio_data": [{"Ticker": "A", "Weight": 1}]}, "between"),
    ({"lookback_days": 99999, "portfolio_data": [{"Ticker": "A", "Weight": 1}]}, "between"),
    ({"portfolio_data": []}, "No holdings"),
    ({"portfolio_data": "AAPL"}, "No holdings"),
    ({"portfolio_data": [{"Ticker": "A", "Weight": "lots"}]}, "numeric Weight"),
    ({"portfolio_data": [{"Weight": 1}]}, "Ticker"),
    ({"portfolio_data": ["AAPL"]}, "Ticker"),
    ({"portfolio_data": [{"Ticker": f"T{i}", "Weight": 0.001} for i in range(101)]}, "at most"),
])
def test_analyze_route_rejects_bad_input(client, payload, phrase) -> None:
    response = client.post("/api/portfolio/analyze", json=payload)

    assert response.status_code == 400
    assert phrase in response.get_json()["error"]


def test_analyze_route_maps_crypto_symbols(client, monkeypatch) -> None:
    seen = {}

    class _Spy:
        def __init__(self, portfolio_data, risk_tolerance, lookback_days):
            seen["tickers"] = portfolio_data["Ticker"].tolist()
            seen["risk"] = risk_tolerance

        def get_summary_report(self):
            return {}

    monkeypatch.setattr(app_module, "PortfolioAnalyzer", _Spy)
    rows = [{"Ticker": "btc", "Weight": 0.5}, {"Ticker": "AAPL", "Weight": 0.5}]
    client.post("/api/portfolio/analyze", json={"portfolio_data": rows, "risk_tolerance": "aggressive"})

    assert seen == {"tickers": ["BTC-USD", "AAPL"], "risk": "high"}


def test_analyze_route_reports_market_outage_as_502(client, monkeypatch) -> None:
    class _Down:
        def __init__(self, *args, **kwargs):
            raise ConnectionError("yahoo down")

    monkeypatch.setattr(app_module, "PortfolioAnalyzer", _Down)
    response = client.post("/api/portfolio/analyze", json={"portfolio_data": [{"Ticker": "A", "Weight": 1}]})

    assert response.status_code == 502
    assert response.get_json()["code"] == "market_data_unavailable"


def test_analyze_route_end_to_end_with_a_bad_ticker(client, monkeypatch) -> None:
    _patch(monkeypatch, {"AAA": _walk(), "BBB": _walk(0.02), "NOPE": None})
    rows = [{"Ticker": "AAA", "Weight": 0.45}, {"Ticker": "BBB", "Weight": 0.45}, {"Ticker": "NOPE", "Weight": 0.1}]

    response = client.post("/api/portfolio/analyze", json={"portfolio_data": rows})

    assert response.status_code == 200
    body = response.get_data(as_text=True)
    assert "NaN" not in body and "Infinity" not in body
    assert response.get_json()["data"]["data_quality"]["excluded"][0]["ticker"] == "NOPE"


def test_analyze_route_reports_tickers_as_the_user_entered_them(client, monkeypatch) -> None:
    _patch(monkeypatch, {"BTC-USD": _walk(0.03), "AAA": _walk()})
    rows = [{"Ticker": "BTC", "Weight": 0.5}, {"Ticker": "AAA", "Weight": 0.5}]

    data = client.post("/api/portfolio/analyze", json={"portfolio_data": rows}).get_json()["data"]

    assert data["assets"] == ["BTC", "AAA"]
    assert set(data["weights"]) == {"BTC", "AAA"}
    assert "BTC-USD" not in json.dumps(data)
