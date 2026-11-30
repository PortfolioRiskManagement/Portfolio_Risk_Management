"""Purpose: Cover the price-history, quote and SnapTrade routes and the scenario engine's download, cash and timeline paths."""

import numpy as np
import pandas as pd
import pytest

import app as app_module
import scenario_service as scenario_module
from scenario_service import ScenarioService
from snaptrade_service import SnapTradeUnavailable


@pytest.fixture
def client():
    return app_module.app.test_client()


def _chart(monkeypatch, entry, seen=None):
    """Replace the Yahoo chart call with a canned entry and optionally record the request."""

    def fake(symbol, params):
        if seen is not None:
            seen.update(symbol=symbol, params=params)
        return entry

    monkeypatch.setattr(app_module, "fetch_yahoo_chart", fake)


# ---------- Yahoo symbol mapping ----------

@pytest.mark.parametrize("symbol, expected", [("BTC", "BTC-USD"), ("ETH", "ETH-USD"), ("DOGE", "DOGE-USD"), ("AAPL", "AAPL"), ("BTC-USD", "BTC-USD")])
def test_yahoo_symbol_adds_usd_suffix_for_crypto_only(symbol, expected) -> None:
    assert app_module.yahoo_symbol(symbol) == expected


# ---------- /api/quote details ----------

def test_quote_reports_daily_change_and_52_week_range(client, monkeypatch) -> None:
    meta = {"regularMarketPrice": 110, "previousClose": 100, "fiftyTwoWeekHigh": 150, "fiftyTwoWeekLow": 80}
    _chart(monkeypatch, {"meta": meta})

    body = client.get("/api/quote?symbol=aapl").get_json()

    assert body["changePercent"] == pytest.approx(10.0)
    assert (body["previousClose"], body["week52High"], body["week52Low"]) == (100.0, 150.0, 80.0)


def test_quote_falls_back_to_chart_previous_close(client, monkeypatch) -> None:
    _chart(monkeypatch, {"meta": {"regularMarketPrice": 90, "chartPreviousClose": 100}})

    assert client.get("/api/quote?symbol=x").get_json()["changePercent"] == pytest.approx(-10.0)


def test_quote_without_previous_close_has_no_daily_change(client, monkeypatch) -> None:
    _chart(monkeypatch, {"meta": {"regularMarketPrice": 90}})

    body = client.get("/api/quote?symbol=x").get_json()

    assert body["changePercent"] is None
    assert body["week52High"] is None and body["week52Low"] is None


def test_quote_unknown_symbol_is_404(client, monkeypatch) -> None:
    _chart(monkeypatch, None)

    assert client.get("/api/quote?symbol=nope").status_code == 404


# ---------- /api/history ----------

def test_history_returns_matching_times_and_prices(client, monkeypatch) -> None:
    entry = {"timestamp": [1, 2, 3], "indicators": {"quote": [{"close": [10.0, 11.0, 12.5]}]}}
    _chart(monkeypatch, entry)

    body = client.get("/api/history?symbol=aapl&days=5").get_json()

    assert body == {"success": True, "symbol": "AAPL", "times": [1000, 2000, 3000], "prices": [10.0, 11.0, 12.5]}


def test_history_drops_days_with_no_close(client, monkeypatch) -> None:
    entry = {"timestamp": [1, 2, 3], "indicators": {"quote": [{"close": [10.0, None, 12.0]}]}}
    _chart(monkeypatch, entry)

    body = client.get("/api/history?symbol=aapl").get_json()

    assert body["times"] == [1000, 3000]
    assert body["prices"] == [10.0, 12.0]


@pytest.mark.parametrize("days, expected_span", [("0", 1), ("30", 30), ("99999", 3650)])
def test_history_clamps_the_window_between_1_day_and_10_years(client, monkeypatch, days, expected_span) -> None:
    seen = {}
    _chart(monkeypatch, {"timestamp": [], "indicators": {"quote": [{"close": []}]}}, seen)

    client.get(f"/api/history?symbol=aapl&days={days}")

    params = dict(p.split("=") for p in seen["params"].split("&"))
    assert int(params["period2"]) - int(params["period1"]) == expected_span * 86400


def test_history_handles_missing_indicator_data(client, monkeypatch) -> None:
    _chart(monkeypatch, {"timestamp": [1, 2]})

    body = client.get("/api/history?symbol=aapl").get_json()

    assert body["success"] is True and body["prices"] == []


def test_history_requires_a_symbol(client) -> None:
    assert client.get("/api/history").status_code == 400


def test_history_unknown_symbol_is_404(client, monkeypatch) -> None:
    _chart(monkeypatch, None)

    assert client.get("/api/history?symbol=zzzz").status_code == 404


def test_history_rejects_a_non_numeric_window(client, monkeypatch) -> None:
    _chart(monkeypatch, {"timestamp": []})

    response = client.get("/api/history?symbol=aapl&days=week")

    assert response.status_code == 400
    assert response.get_json()["success"] is False


def test_history_reports_upstream_failure_as_400(client, monkeypatch) -> None:
    def boom(symbol, params):
        raise OSError("timeout")

    monkeypatch.setattr(app_module, "fetch_yahoo_chart", boom)

    assert client.get("/api/history?symbol=aapl").status_code == 400


# ---------- SnapTrade routes ----------

@pytest.mark.parametrize("error", [SnapTradeUnavailable("SnapTrade credentials are not configured"), RuntimeError("boom")])
def test_account_value_route_reports_502_with_a_stable_code(client, monkeypatch, error) -> None:
    def fail():
        raise error

    monkeypatch.setattr(app_module, "get_account_value_cad", fail)

    response = client.get("/api/snaptrade/account-value")

    assert response.status_code == 502
    assert response.get_json() == {"success": False, "error": str(error), "code": "snaptrade_unavailable"}


def test_portfolio_route_reports_502_when_snaptrade_is_down(client, monkeypatch) -> None:
    def fail():
        raise SnapTradeUnavailable("SnapTrade credentials are not configured")

    monkeypatch.setattr(app_module, "get_snaptrade_portfolio", fail)

    response = client.get("/api/snaptrade/portfolio")

    assert response.status_code == 502
    assert response.get_json()["code"] == "snaptrade_unavailable"


def test_history_route_reports_502_when_snaptrade_is_down(client, monkeypatch) -> None:
    def fail(days):
        raise RuntimeError("down")

    monkeypatch.setattr(app_module, "get_snaptrade_history", fail)

    assert client.get("/api/snaptrade/history").status_code == 502


@pytest.mark.parametrize("query, expected_days", [("", 182), ("?days=5", 30), ("?days=90", 90), ("?days=5000", 365)])
def test_snaptrade_history_clamps_the_window(client, monkeypatch, query, expected_days) -> None:
    seen = {}

    def fake(days):
        seen["days"] = days
        return {"success": True, "points": [], "source": "live"}

    monkeypatch.setattr(app_module, "get_snaptrade_history", fake)

    assert client.get(f"/api/snaptrade/history{query}").status_code == 200
    assert seen["days"] == expected_days


def test_snaptrade_history_rejects_a_non_numeric_window(client) -> None:
    response = client.get("/api/snaptrade/history?days=lots")

    assert response.status_code == 400
    assert "integer" in response.get_json()["error"]


def test_snaptrade_routes_without_credentials_fail_cleanly(client, monkeypatch) -> None:
    """End to end with the real service code and no keys: a clear 502, never a crash."""
    monkeypatch.delenv("SNAPTRADE_CLIENT_ID", raising=False)
    monkeypatch.delenv("SNAPTRADE_CONSUMER_KEY", raising=False)

    for path in ("/api/snaptrade/account-value", "/api/snaptrade/portfolio", "/api/snaptrade/history"):
        response = client.get(path)
        assert response.status_code == 502, path
        assert "credentials" in response.get_json()["error"], path


# ---------- Scenario engine: downloads ----------

def _prices(values, start="2008-01-02"):
    return pd.DataFrame({"Close": values}, index=pd.bdate_range(start, periods=len(values)))


@pytest.fixture
def service():
    return ScenarioService()


def test_download_extracts_closing_prices(service, monkeypatch) -> None:
    monkeypatch.setattr(scenario_module.yf, "download", lambda *a, **k: _prices([10.0, 11.0, 12.0]))

    series = service._download_close_series("AAPL", "2008-01-01", "2008-02-01")

    assert series.tolist() == [10.0, 11.0, 12.0]


def test_download_reads_multi_column_close_data(service, monkeypatch) -> None:
    frame = pd.concat({"Close": pd.DataFrame({"AAPL": [5.0, 6.0]}, index=pd.bdate_range("2008-01-02", periods=2))}, axis=1)
    monkeypatch.setattr(scenario_module.yf, "download", lambda *a, **k: frame)

    assert service._download_close_series("AAPL", "2008-01-01", "2008-02-01").tolist() == [5.0, 6.0]


def test_download_is_cached_per_symbol_and_window(service, monkeypatch) -> None:
    calls = []

    def fake(*args, **kwargs):
        calls.append(args[0])
        return _prices([1.0, 2.0])

    monkeypatch.setattr(scenario_module.yf, "download", fake)

    service._download_close_series("AAPL", "2008-01-01", "2008-02-01")
    service._download_close_series("AAPL", "2008-01-01", "2008-02-01")
    service._download_close_series("AAPL", "2020-01-01", "2020-02-01")

    assert calls == ["AAPL", "AAPL"]


def test_download_returns_none_for_all_blank_prices(service, monkeypatch) -> None:
    monkeypatch.setattr(scenario_module.yf, "download", lambda *a, **k: _prices([None, None]))

    assert service._download_close_series("AAPL", "2008-01-01", "2008-02-01") is None


def test_effective_series_gives_up_when_symbol_and_proxy_both_lack_data(service) -> None:
    service._download_close_series = lambda symbol, start, end: None

    series, symbol, used_proxy = service._get_effective_series("NEWCO", "stock", "2008-01-01", "2009-01-01")

    assert (series, symbol, used_proxy) == (None, "NEWCO", True)


# ---------- Scenario engine: cash and failures ----------

def test_cash_is_unaffected_by_any_crisis(service) -> None:
    def explode(*args):
        raise AssertionError("cash should never download prices")

    service._download_close_series = explode

    impact = service._calculate_asset_impact("CASH", "cash", "2008-01-01", "2009-01-01", 500)

    assert impact["percentChange"] == 0.0
    assert impact["finalValue"] == 500.0
    assert impact["sourceSymbol"] == "CASH"


def test_asset_impact_survives_a_download_error(service) -> None:
    def explode(*args):
        raise RuntimeError("Yahoo is down")

    service._get_effective_series = explode

    impact = service._calculate_asset_impact("AAPL", "stock", "2008-01-01", "2009-01-01", 1000)

    assert impact["percentChange"] == 0.0
    assert impact["finalValue"] == 1000.0


def test_scenario_mixing_cash_and_stock(service) -> None:
    falling = pd.Series(np.linspace(100, 50, 30), index=pd.bdate_range("2008-01-01", periods=30))
    service._download_close_series = lambda symbol, start, end: falling
    holdings = [
        {"symbol": "AAPL", "currentValue": 1000, "assetClass": "stock"},
        {"symbol": "CASH", "currentValue": 1000, "assetClass": "cash"},
    ]

    result = service.calculate_scenario(holdings, "2008-financial-crisis")

    assert result["totalReturn"] == pytest.approx(-25.0)
    assert [a["percentChange"] for a in result["affectedAssets"]] == [pytest.approx(-50.0), 0.0]


# ---------- Scenario engine: timeline ----------

def test_timeline_samples_at_most_60_points_from_long_histories(service) -> None:
    long = pd.Series(np.linspace(100, 200, 300), index=pd.bdate_range("2009-03-09", periods=300))
    service._download_close_series = lambda symbol, start, end: long

    timeline = service._generate_timeline([{"symbol": "SPY", "currentValue": 1000, "assetClass": "etf"}], "2009-03-09", "2010-03-09", 1000)

    assert len(timeline) == 60
    assert timeline[0]["portfolioValue"] == pytest.approx(1000)
    assert timeline[-1]["portfolioValue"] == pytest.approx(2000)
    assert [p["timestamp"] for p in timeline] == sorted(p["timestamp"] for p in timeline)


def test_timeline_falls_back_to_a_flat_line_without_data(service) -> None:
    service._download_close_series = lambda symbol, start, end: None

    timeline = service._generate_timeline([{"symbol": "X", "currentValue": 500, "assetClass": "stock"}], "2008-01-01", "2009-01-01", 500)

    assert len(timeline) == 60
    assert {p["portfolioValue"] for p in timeline} == {500}


def test_timeline_falls_back_when_histories_never_overlap(service) -> None:
    early = pd.Series([1.0, 2.0], index=pd.bdate_range("2008-01-01", periods=2))
    late = pd.Series([3.0, 4.0], index=pd.bdate_range("2009-01-01", periods=2))
    service._download_close_series = lambda symbol, start, end: early if symbol == "AAA" else late
    holdings = [{"symbol": "AAA", "currentValue": 100, "assetClass": "stock"}, {"symbol": "BBB", "currentValue": 100, "assetClass": "stock"}]

    timeline = service._generate_timeline(holdings, "2008-01-01", "2009-12-31", 200)

    assert {p["portfolioValue"] for p in timeline} == {200}


def test_timeline_amplifies_crypto_when_it_uses_the_bitcoin_proxy(service) -> None:
    rising = pd.Series([100.0, 110.0], index=pd.bdate_range("2020-01-01", periods=2))
    service._download_close_series = lambda symbol, start, end: rising if symbol == "BTC-USD" else None

    timeline = service._generate_timeline([{"symbol": "PEPE", "currentValue": 1000, "assetClass": "crypto"}], "2020-01-01", "2021-01-01", 1000)

    assert timeline[-1]["portfolioValue"] == pytest.approx(1150)  # +10% proxy move x 1.5


def test_timeline_skips_holdings_whose_series_starts_at_zero(service) -> None:
    zero = pd.Series([0.0, 5.0], index=pd.bdate_range("2008-01-01", periods=2))
    service._download_close_series = lambda symbol, start, end: zero

    timeline = service._generate_timeline([{"symbol": "X", "currentValue": 100, "assetClass": "stock"}], "2008-01-01", "2009-01-01", 100)

    assert {p["portfolioValue"] for p in timeline} == {100}


# ---------- CORS for the mobile app in a browser ----------

@pytest.mark.parametrize("origin", ["http://localhost:8081", "http://127.0.0.1:8081", "http://localhost:19006"])
def test_cors_allows_the_mobile_app_running_in_a_browser(client, origin) -> None:
    response = client.get("/api/health", headers={"Origin": origin})

    assert response.headers.get("Access-Control-Allow-Origin") == origin
