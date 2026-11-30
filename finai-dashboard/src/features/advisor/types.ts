/** Shape of the report returned by POST /api/portfolio/analyze (see dataload/portfolio_analyzer.py). */

export type RiskLevel = "low" | "medium" | "high"

export type PortfolioReport = {
  assets: string[]
  weights: Record<string, number>
  portfolio_risk_classification: RiskLevel
  risk_alignment: {
    status: "aligned" | "misaligned"
    direction: "aligned" | "riskier" | "safer"
    user_risk_tolerance: RiskLevel
    portfolio_risk_classification: RiskLevel
  }
  volatility: number
  max_drawdown: number
  sharpe_ratio: number
  sortino_ratio: number | null
  annual_return: number | null
  value_at_risk_95: number
  individual_volatility: Record<string, number>
  diversification: {
    diversification_score: number
    effective_number_of_assets: number
    actual_number_of_assets: number
    diversification_ratio: number | null
    largest_position: { ticker: string; weight_pct: number }
  }
  correlation_analysis: {
    average_pairwise_correlation: number | null
    assessment: string
    most_correlated_pair: { assets: [string, string]; correlation: number } | null
    least_correlated_pair: { assets: [string, string]; correlation: number } | null
  }
  risk_concentration: {
    top_contributors: Array<{ ticker: string; risk_contribution_pct: number; weight_pct: number }>
    full_distribution: Record<string, number>
  }
  pca_clustering: {
    explained_variance: number[]
    asset_loadings: Record<string, Record<string, number>>
    factors: Array<{
      name: string
      explained_variance: number
      kind: "market" | "contrast" | "single_asset"
      top_assets: Array<{ ticker: string; loading: number }>
    }>
    clusters: Record<string, string[]>
  }
  data_quality: {
    observations: number
    start_date: string | null
    end_date: string | null
    excluded: Array<{ ticker: string; weight: number; reason: string }>
    analyzed_weight_pct: number
  }
}

/** One line of the portfolio the analyzer is asked about, valued in dollars. */
export type AnalysisPosition = {
  symbol: string
  value: number
  /** Where the value came from, so the page can say when a price is stale. */
  priceSource: "brokerage" | "live" | "entry" | "manual"
}

export type Insight = {
  id: string
  tone: "positive" | "warning" | "critical" | "info"
  title: string
  body: string
}
