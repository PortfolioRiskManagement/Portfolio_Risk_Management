"""
Portfolio Analyzer - CORE DIAGNOSTIC ENGINE

Deterministic diagnostics:
- Risk metrics (volatility, drawdown, Sharpe, Sortino, return, value at risk)
- Risk alignment with the user's tolerance
- Risk concentration (each asset's share of portfolio variance)
- Correlation analysis
- Diversification (weight balance, effective assets, diversification ratio)

ML diagnostics:
- PCA (latent risk factors and the assets that drive each one)
- Correlation clustering (assets that behave alike)

Diagnostic only. No predictions, no trading advice.

The analyzer only ever runs on the portfolio it is given. Tickers without enough price
history are left out (and reported in `data_quality.excluded`) and the remaining weights
are rescaled, so one bad symbol never breaks the whole report.
"""

import math
from datetime import datetime, timedelta

import numpy as np
import pandas as pd
import yfinance as yf
from sklearn.cluster import AgglomerativeClustering
from sklearn.decomposition import PCA
from sklearn.preprocessing import StandardScaler

TRADING_DAYS = 252
# Fewer daily returns than this and the statistics are mostly noise
MIN_OBSERVATIONS = 30
# Assets whose returns correlate at least this much (on average) are grouped together
CLUSTER_CORRELATION = 0.6

RISK_TOLERANCE_ALIASES = {
    "low": "low",
    "conservative": "low",
    "medium": "medium",
    "moderate": "medium",
    "balanced": "medium",
    "high": "high",
    "aggressive": "high",
}


def normalize_risk_tolerance(value):
    """Map the labels used across the app (conservative/moderate/aggressive) to low/medium/high."""
    key = str(value).strip().lower()
    if key not in RISK_TOLERANCE_ALIASES:
        raise ValueError("risk_tolerance must be one of: low, medium, high")
    return RISK_TOLERANCE_ALIASES[key]


def _finite(value, default=None):
    """JSON has no NaN or Infinity; turn them into `default`."""
    try:
        number = float(value)
    except (TypeError, ValueError):
        return default
    return number if math.isfinite(number) else default


def _clean(obj):
    """Recursively make a report JSON-safe (numpy types, NaN, Infinity)."""
    if isinstance(obj, dict):
        return {str(k): _clean(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_clean(v) for v in obj]
    if isinstance(obj, (np.integer,)):
        return int(obj)
    if isinstance(obj, (float, np.floating)):
        return _finite(obj)
    return obj


def _normalize_weights(raw):
    """Combine duplicate tickers, drop non-positive or invalid weights, rescale to 1."""
    combined = {}
    for ticker, weight in raw:
        symbol = str(ticker).strip().upper()
        w = _finite(weight)
        if not symbol or w is None or w <= 0:
            continue
        combined[symbol] = combined.get(symbol, 0.0) + w

    if not combined:
        raise ValueError("Portfolio has no holdings with a positive weight")

    total = sum(combined.values())
    return {t: w / total for t, w in combined.items()}, total


class PortfolioAnalyzer:
    def __init__(self, portfolio_data, risk_tolerance="medium", lookback_days=504):
        self.risk_tolerance = normalize_risk_tolerance(risk_tolerance)
        self.lookback_days = int(lookback_days)

        if isinstance(portfolio_data, pd.DataFrame):
            if not {"Ticker", "Weight"} <= set(portfolio_data.columns):
                raise ValueError("Portfolio needs Ticker and Weight columns")
            pairs = list(zip(portfolio_data["Ticker"], portfolio_data["Weight"]))
        elif isinstance(portfolio_data, dict):
            pairs = list(portfolio_data.items())
        else:
            raise TypeError("portfolio_data must be DataFrame or dict")

        weights, total = _normalize_weights(pairs)
        if not np.isclose(total, 1.0, atol=0.01):
            raise ValueError("Portfolio weights must sum to ~1.0")

        self.requested_weights = weights
        self.excluded = []

        self._fetch_data()
        self._calculate_metrics()

    # ==================================================
    # DATA
    # ==================================================
    def _download(self, tickers, start_date, end_date):
        return yf.download(
            tickers,
            start=start_date,
            end=end_date,
            progress=False,
            auto_adjust=False,
        )

    @staticmethod
    def _price_frame(data, tickers):
        if data is None or len(data) == 0:
            return pd.DataFrame(columns=tickers)

        if isinstance(data.columns, pd.MultiIndex):
            level = data.columns.get_level_values(0)
            if "Adj Close" in level:
                prices = data["Adj Close"]
            elif "Close" in level:
                prices = data["Close"]
            else:
                raise ValueError("No Adj Close or Close prices found")
        else:
            if "Adj Close" in data.columns:
                prices = data["Adj Close"]
            elif "Close" in data.columns:
                prices = data["Close"]
            else:
                raise ValueError("No Adj Close or Close prices found")

        if isinstance(prices, pd.Series):
            prices = prices.to_frame(name=tickers[0] if len(tickers) == 1 else prices.name)
        prices.columns = [str(c).upper() for c in prices.columns]
        return prices.apply(pd.to_numeric, errors="coerce")

    def _fetch_data(self):
        end_date = datetime.now()
        start_date = end_date - timedelta(days=self.lookback_days)
        tickers = list(self.requested_weights)

        prices = self._price_frame(self._download(tickers, start_date, end_date), tickers)
        prices = prices.where(prices > 0)

        usable = []
        for ticker in tickers:
            series = prices[ticker].dropna() if ticker in prices.columns else pd.Series(dtype=float)
            if len(series) <= MIN_OBSERVATIONS:
                self.excluded.append({
                    "ticker": ticker,
                    "weight": self.requested_weights[ticker],
                    "reason": "no price data" if series.empty else "not enough price history",
                })
            else:
                usable.append(ticker)

        if not usable:
            raise ValueError(
                "No price history found for: " + ", ".join(tickers)
                + ". Check the symbols (Canadian listings need a suffix such as .TO)."
            )

        # Crypto trades on weekends and exchanges have different holidays. Keep the days most
        # assets traded (drops crypto-only weekends), carry the last close over the odd local
        # holiday, then keep only days where every asset has a price.
        usable_prices = prices[usable]
        traded = usable_prices.notna().sum(axis=1) > len(usable) / 2
        aligned = usable_prices.loc[traded].ffill(limit=3).dropna()
        returns = aligned.pct_change().dropna()

        if len(returns) < MIN_OBSERVATIONS:
            raise ValueError(
                "Not enough overlapping price history to analyze this portfolio. "
                "Try a longer period."
            )

        kept = {t: self.requested_weights[t] for t in usable}
        kept_total = sum(kept.values())
        self.portfolio_data = {t: w / kept_total for t, w in kept.items()}
        self.prices = aligned
        self.returns = returns[list(self.portfolio_data)]

    # ==================================================
    # METRICS
    # ==================================================
    def _calculate_metrics(self):
        self.weights = np.array(list(self.portfolio_data.values()))
        self.cov = self.returns.cov() * TRADING_DAYS

        variance = float(self.weights @ self.cov.values @ self.weights)
        self.volatility = math.sqrt(max(variance, 0.0))

        self.portfolio_returns = self.returns @ self.weights
        cumulative = (1 + self.portfolio_returns).cumprod()
        drawdown = cumulative / cumulative.cummax() - 1
        self.max_drawdown = float(min(drawdown.min(), 0.0))

        self.individual_volatility = (
            self.returns.std() * np.sqrt(TRADING_DAYS)
        ).to_dict()

        self.corr_matrix = self.returns.corr()

    def _annual_return(self):
        """Compound annual growth rate of the portfolio over the window."""
        growth = float((1 + self.portfolio_returns).prod())
        years = len(self.portfolio_returns) / TRADING_DAYS
        if growth <= 0 or years <= 0:
            return None
        return growth ** (1 / years) - 1

    # ==================================================
    # SHARPE / SORTINO
    # ==================================================
    def _sharpe_ratio(self, risk_free_rate=0.02):
        """
        Annualized Sharpe Ratio
        risk_free_rate: annual (e.g. 0.02 = 2%)
        """
        excess = self.portfolio_returns - risk_free_rate / TRADING_DAYS
        std = excess.std()
        if not std or not math.isfinite(std):
            return 0.0
        return float(np.sqrt(TRADING_DAYS) * excess.mean() / std)

    def _sortino_ratio(self, risk_free_rate=0.02):
        """Like Sharpe, but only counts downside moves as risk."""
        excess = self.portfolio_returns - risk_free_rate / TRADING_DAYS
        downside = np.sqrt((np.minimum(excess, 0) ** 2).mean())
        if not downside or not math.isfinite(downside):
            return None
        return float(np.sqrt(TRADING_DAYS) * excess.mean() / downside)

    def _value_at_risk(self, confidence=0.95):
        """Historical one-day loss not exceeded on `confidence` of days (as a negative return)."""
        return float(np.percentile(self.portfolio_returns, (1 - confidence) * 100))

    # ==================================================
    # RISK CLASSIFICATION
    # ==================================================
    def _classify_risk(self):
        if self.volatility < 0.10:
            return "low"
        elif self.volatility < 0.15:
            return "medium"
        return "high"

    def _risk_alignment(self):
        classification = self._classify_risk()
        order = ["low", "medium", "high"]
        gap = order.index(classification) - order.index(self.risk_tolerance)
        return {
            "status": "aligned" if gap == 0 else "misaligned",
            # "riskier" = portfolio is riskier than the user wants; "safer" = more cautious
            "direction": "aligned" if gap == 0 else ("riskier" if gap > 0 else "safer"),
            "user_risk_tolerance": self.risk_tolerance,
            "portfolio_risk_classification": classification,
        }

    # ==================================================
    # RISK CONCENTRATION
    # ==================================================
    def _risk_concentration(self, top_n=3):
        """
        Each asset's share of portfolio variance: w_i * (Σw)_i / σ².
        Accounts for correlation, sums to 100%, and is negative for assets that hedge.
        """
        tickers = list(self.portfolio_data)
        variance = float(self.weights @ self.cov.values @ self.weights)

        if variance > 0:
            marginal = self.cov.values @ self.weights
            pct = {t: float(self.weights[i] * marginal[i] / variance * 100) for i, t in enumerate(tickers)}
        else:
            # No measurable risk at all: fall back to weights
            pct = {t: float(w * 100) for t, w in self.portfolio_data.items()}

        ranked = sorted(pct.items(), key=lambda x: x[1], reverse=True)

        return {
            "top_contributors": [
                {
                    "ticker": t,
                    "risk_contribution_pct": p,
                    "weight_pct": float(self.portfolio_data[t] * 100),
                }
                for t, p in ranked[:top_n]
            ],
            "full_distribution": pct,
        }

    # ==================================================
    # CORRELATION
    # ==================================================
    def _correlation_analysis(self):
        vals = self.corr_matrix.values
        n = vals.shape[0]
        tickers = list(self.corr_matrix.columns)

        if n < 2:
            return {
                "average_pairwise_correlation": None,
                "assessment": "single asset — no diversification between holdings",
                "most_correlated_pair": None,
                "least_correlated_pair": None,
            }

        upper = np.triu_indices(n, k=1)
        pairs = [
            (tickers[i], tickers[j], float(vals[i, j]))
            for i, j in zip(*upper)
            if math.isfinite(vals[i, j])
        ]
        avg_corr = float(np.mean([p[2] for p in pairs])) if pairs else None

        if avg_corr is None:
            label = "not enough data to measure correlation"
        elif avg_corr > 0.7:
            label = "very high correlation — poor diversification"
        elif avg_corr > 0.5:
            label = "high correlation — limited diversification"
        elif avg_corr > 0.3:
            label = "moderate correlation — partial diversification"
        else:
            label = "low correlation — good diversification"

        def pair(p):
            return {"assets": [p[0], p[1]], "correlation": p[2]} if p else None

        return {
            "average_pairwise_correlation": avg_corr,
            "assessment": label,
            "most_correlated_pair": pair(max(pairs, key=lambda p: p[2]) if pairs else None),
            "least_correlated_pair": pair(min(pairs, key=lambda p: p[2]) if pairs else None),
        }

    # ==================================================
    # DIVERSIFICATION SCORE
    # ==================================================
    def _diversification_score(self):
        weights = np.array(list(self.portfolio_data.values()))
        hhi = float(np.sum(weights ** 2))
        vols = np.array([self.individual_volatility[t] for t in self.portfolio_data])
        weighted_vol = float(weights @ vols)

        return {
            # How evenly the money is spread (100 = equal weights)
            "diversification_score": float((1 / hhi) / len(weights) * 100),
            "effective_number_of_assets": float(1 / hhi),
            "actual_number_of_assets": int(len(weights)),
            # Weighted average volatility / portfolio volatility; 1.0 = no benefit from mixing
            "diversification_ratio": weighted_vol / self.volatility if self.volatility > 0 else None,
            "largest_position": {
                "ticker": max(self.portfolio_data, key=self.portfolio_data.get),
                "weight_pct": float(max(weights) * 100),
            },
        }

    # ==================================================
    # ML: PCA + CLUSTERING
    # ==================================================
    def ml_similarity_analysis(self, n_components=3):
        n_assets = self.returns.shape[1]
        tickers = list(self.returns.columns)

        if n_assets < 2:
            return {
                "explained_variance": [1.0],
                "asset_loadings": {tickers[0]: {"PC1": 1.0}},
                "factors": [{
                    "name": "PC1",
                    "explained_variance": 1.0,
                    "kind": "single_asset",
                    "top_assets": [{"ticker": tickers[0], "loading": 1.0}],
                }],
                "clusters": {"0": tickers},
            }

        n_components = min(n_components, n_assets)
        X_scaled = StandardScaler().fit_transform(self.returns)
        # Constant columns become NaN after scaling
        X_scaled = np.nan_to_num(X_scaled)

        pca = PCA(n_components=n_components, random_state=0)
        pca.fit(X_scaled)

        components = pca.components_.copy()
        # PCA signs are arbitrary; make each factor's biggest loading positive so results are stable
        for k in range(components.shape[0]):
            if components[k, np.argmax(np.abs(components[k]))] < 0:
                components[k] *= -1

        names = [f"PC{i+1}" for i in range(n_components)]
        loadings = pd.DataFrame(components.T, index=tickers, columns=names)

        factors = []
        for k, name in enumerate(names):
            column = loadings[name]
            same_sign = bool((column > 0).all() or (column < 0).all())
            top = column.abs().sort_values(ascending=False).index[:3]
            factors.append({
                "name": name,
                "explained_variance": float(pca.explained_variance_ratio_[k]),
                # The first factor usually moves everything in the same direction: the market
                "kind": "market" if k == 0 and same_sign else "contrast",
                "top_assets": [{"ticker": t, "loading": float(column[t])} for t in top],
            })

        return {
            "explained_variance": pca.explained_variance_ratio_.tolist(),
            "asset_loadings": loadings.to_dict("index"),
            "factors": factors,
            "clusters": self._correlation_clusters(),
        }

    def _correlation_clusters(self):
        """Group assets whose returns move together (average-linkage on 1 - correlation)."""
        tickers = list(self.corr_matrix.columns)
        distance = (1 - self.corr_matrix.fillna(0).values).clip(min=0)
        np.fill_diagonal(distance, 0)

        model = AgglomerativeClustering(
            n_clusters=None,
            metric="precomputed",
            linkage="average",
            distance_threshold=1 - CLUSTER_CORRELATION,
        )
        labels = model.fit_predict(distance)

        groups = {}
        for ticker, label in zip(tickers, labels):
            groups.setdefault(int(label), []).append(ticker)

        # Largest group first, renumbered 0..n so ids are stable between runs
        ordered = sorted(groups.values(), key=lambda g: (-len(g), g[0]))
        return {str(i): sorted(g) for i, g in enumerate(ordered)}

    # ==================================================
    # SUMMARY
    # ==================================================
    def get_summary_report(self):
        ml = self.ml_similarity_analysis()
        index = self.returns.index

        report = {
            "assets": list(self.portfolio_data.keys()),
            "weights": dict(self.portfolio_data),

            # Core diagnostics
            "portfolio_risk_classification": self._classify_risk(),
            "risk_alignment": self._risk_alignment(),
            "risk_concentration": self._risk_concentration(),
            "correlation_analysis": self._correlation_analysis(),
            "diversification": self._diversification_score(),

            # Risk metrics
            "volatility": self.volatility,
            "max_drawdown": self.max_drawdown,
            "sharpe_ratio": self._sharpe_ratio(),
            "sortino_ratio": self._sortino_ratio(),
            "annual_return": self._annual_return(),
            "value_at_risk_95": self._value_at_risk(),
            "individual_volatility": self.individual_volatility,

            # ML diagnostics
            "pca_clustering": ml,

            "data_quality": {
                "observations": int(len(self.returns)),
                "start_date": index[0].strftime("%Y-%m-%d") if len(index) else None,
                "end_date": index[-1].strftime("%Y-%m-%d") if len(index) else None,
                "excluded": self.excluded,
                "analyzed_weight_pct": float(
                    sum(self.requested_weights[t] for t in self.portfolio_data) * 100
                ),
            },
        }
        return _clean(report)
