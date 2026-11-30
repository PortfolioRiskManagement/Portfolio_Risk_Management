import { API_BASE_URL } from "../../../services/apiClient"
import type { Holding } from "../../portfolio/hooks/useHoldings"
import type { RiskTolerance } from "../../portfolio/types/portfolio.types"
import type { AnalysisPosition, Insight, PortfolioReport, RiskLevel } from "../types"

export const LOOKBACK_OPTIONS = [
  { days: 182, label: "6 months" },
  { days: 365, label: "1 year" },
  { days: 730, label: "2 years" },
  { days: 1095, label: "3 years" },
  { days: 1825, label: "5 years" },
] as const

export const RISK_OPTIONS: { value: RiskLevel; label: string; hint: string }[] = [
  { value: "low", label: "Conservative", hint: "Under 10% yearly volatility" },
  { value: "medium", label: "Balanced", hint: "10–15% yearly volatility" },
  { value: "high", label: "Aggressive", hint: "Over 15% yearly volatility" },
]

const DAY_MS = 24 * 60 * 60 * 1000
const HISTORY_GAP_TOLERANCE_DAYS = 14

export function hasPartialHistoryCoverage(
  dataQuality: Pick<PortfolioReport["data_quality"], "start_date" | "end_date">,
  lookbackDays: number
): boolean {
  const { start_date, end_date } = dataQuality
  if (!start_date || !end_date || !Number.isFinite(lookbackDays) || lookbackDays <= 0) return false

  const start = Date.parse(`${start_date}T00:00:00Z`)
  const end = Date.parse(`${end_date}T00:00:00Z`)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return false

  const availableDays = Math.floor((end - start) / DAY_MS) + 1
  return lookbackDays - availableDays > HISTORY_GAP_TOLERANCE_DAYS
}

const REQUEST_TIMEOUT_MS = 60_000

/** The investor profile says conservative/moderate/aggressive; the analyzer says low/medium/high. */
export function toRiskLevel(tolerance: RiskTolerance | undefined): RiskLevel | undefined {
  if (tolerance === "conservative") return "low"
  if (tolerance === "moderate") return "medium"
  if (tolerance === "aggressive") return "high"
  return undefined
}

/**
 * One position per symbol, valued in dollars: the brokerage's value when connected,
 * otherwise the live quote, otherwise what was paid (until a quote is available).
 */
export function buildPositions(holdings: Holding[], quotes: Record<string, number | null | undefined>): AnalysisPosition[] {
  const bySymbol = new Map<string, AnalysisPosition>()
  for (const h of holdings) {
    const symbol = h.symbol.trim().toUpperCase()
    if (!symbol || !(h.quantity > 0)) continue

    let value: number
    let priceSource: AnalysisPosition["priceSource"]
    const quote = quotes[symbol]
    if (h.source === "live" && Number.isFinite(h.value) && (h.value as number) > 0) {
      value = h.value as number
      priceSource = "brokerage"
    } else if (typeof quote === "number" && Number.isFinite(quote) && quote > 0) {
      value = quote * h.quantity
      priceSource = "live"
    } else {
      value = h.entry * h.quantity
      priceSource = "entry"
    }
    if (!Number.isFinite(value) || value <= 0) continue

    const existing = bySymbol.get(symbol)
    if (existing) {
      existing.value += value
      // Report the weakest price source of the combined lots
      if (priceSource === "entry") existing.priceSource = "entry"
    } else {
      bySymbol.set(symbol, { symbol, value, priceSource })
    }
  }
  return [...bySymbol.values()].sort((a, b) => b.value - a.value)
}

/** Weights that sum to 1, as the analyzer expects. */
export function toWeights(positions: AnalysisPosition[]): { Ticker: string; Weight: number }[] {
  const valid = positions.filter((p) => Number.isFinite(p.value) && p.value > 0 && p.symbol.trim())
  const combined = new Map<string, number>()
  for (const p of valid) {
    const symbol = p.symbol.trim().toUpperCase()
    combined.set(symbol, (combined.get(symbol) ?? 0) + p.value)
  }
  const total = [...combined.values()].reduce((sum, v) => sum + v, 0)
  if (total <= 0) return []
  return [...combined.entries()].map(([Ticker, value]) => ({ Ticker, Weight: value / total }))
}

export class AnalysisError extends Error {
  readonly code: "empty" | "offline" | "timeout" | "invalid" | "server"

  constructor(message: string, code: AnalysisError["code"]) {
    super(message)
    this.code = code
  }
}

export async function analyzePortfolio(
  opts: { positions: AnalysisPosition[]; riskTolerance: RiskLevel; lookbackDays: number },
  signal?: AbortSignal
): Promise<PortfolioReport> {
  const weights = toWeights(opts.positions)
  if (weights.length === 0) {
    throw new AnalysisError("Add holdings or connect an account to analyze your portfolio.", "empty")
  }

  const controller = new AbortController()
  const onAbort = () => controller.abort()
  signal?.addEventListener("abort", onAbort)
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, REQUEST_TIMEOUT_MS)

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/portfolio/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        risk_tolerance: opts.riskTolerance,
        lookback_days: opts.lookbackDays,
        portfolio_data: weights,
      }),
      signal: controller.signal,
    })
  } catch (err) {
    if (signal?.aborted) throw err
    if (timedOut) throw new AnalysisError("The analysis took too long. Try a shorter period or fewer holdings.", "timeout")
    throw new AnalysisError("Can't reach the analysis server. Make sure the backend is running, then try again.", "offline")
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener("abort", onAbort)
  }

  let payload: { success?: boolean; data?: PortfolioReport; error?: string } = {}
  try {
    payload = await response.json()
  } catch {
    // not JSON; handled below
  }

  if (!response.ok || !payload.success || !payload.data) {
    const message = payload.error || `The analysis server returned an error (${response.status}).`
    throw new AnalysisError(message, response.status === 400 ? "invalid" : "server")
  }
  return payload.data
}

const pct = (v: number, digits = 1) => `${(v * 100).toFixed(digits)}%`
const RISK_WORD: Record<RiskLevel, string> = { low: "conservative", medium: "balanced", high: "aggressive" }

/** Plain-language findings from a report, most important first. */
export function buildInsights(report: PortfolioReport): Insight[] {
  const insights: Insight[] = []
  const a = report.risk_alignment
  const div = report.diversification
  const corr = report.correlation_analysis
  const top = report.risk_concentration.top_contributors[0]

  if (a.direction === "riskier") {
    insights.push({
      id: "risk-high",
      tone: a.user_risk_tolerance === "low" ? "critical" : "warning",
      title: "Riskier than your comfort level",
      body: `Your portfolio swings about ${pct(report.volatility, 0)} a year, which is ${a.portfolio_risk_classification} risk. You chose ${RISK_WORD[a.user_risk_tolerance]}. Shifting some money into steadier holdings such as broad index funds or bonds would bring it closer.`,
    })
  } else if (a.direction === "safer") {
    insights.push({
      id: "risk-low",
      tone: "info",
      title: "More cautious than your comfort level",
      body: `At about ${pct(report.volatility, 0)} yearly volatility your portfolio is ${a.portfolio_risk_classification} risk, below the ${RISK_WORD[a.user_risk_tolerance]} level you chose. That's fine if it's intentional; otherwise you may be leaving long-term growth on the table.`,
    })
  } else {
    insights.push({
      id: "risk-aligned",
      tone: "positive",
      title: "Risk matches your comfort level",
      body: `About ${pct(report.volatility, 0)} yearly volatility fits the ${RISK_WORD[a.user_risk_tolerance]} profile you chose.`,
    })
  }

  if (div.actual_number_of_assets === 1) {
    insights.push({
      id: "single-asset",
      tone: "critical",
      title: "Everything rides on one holding",
      body: `All of the analyzed money is in ${div.largest_position.ticker}. Any bad news for it hits your whole portfolio.`,
    })
  } else if (div.largest_position.weight_pct > 40) {
    insights.push({
      id: "large-position",
      tone: "warning",
      title: `${div.largest_position.ticker} is ${div.largest_position.weight_pct.toFixed(0)}% of your portfolio`,
      body: "One position this large dominates how your portfolio moves. Consider capping single holdings at 20–25%.",
    })
  }

  if (top && div.actual_number_of_assets > 1 && top.risk_contribution_pct - top.weight_pct > 15) {
    insights.push({
      id: "risk-driver",
      tone: "warning",
      title: `${top.ticker} drives ${top.risk_contribution_pct.toFixed(0)}% of your risk`,
      body: `It's only ${top.weight_pct.toFixed(0)}% of your money but moves so much that it accounts for most of the ups and downs.`,
    })
  }

  if (corr.average_pairwise_correlation !== null) {
    if (corr.average_pairwise_correlation > 0.7) {
      insights.push({
        id: "corr-high",
        tone: "warning",
        title: "Your holdings move together",
        body: `Average correlation is ${corr.average_pairwise_correlation.toFixed(2)}, so when one falls the others usually do too. Assets from different sectors, regions or asset classes would spread the risk.`,
      })
    } else if (corr.average_pairwise_correlation < 0.3) {
      insights.push({
        id: "corr-low",
        tone: "positive",
        title: "Holdings move independently",
        body: `Average correlation is ${corr.average_pairwise_correlation.toFixed(2)}, so a drop in one is often offset by others.`,
      })
    }
  }

  const clusters = Object.values(report.pca_clustering.clusters)
  if (div.actual_number_of_assets >= 3 && clusters.length === 1) {
    insights.push({
      id: "one-cluster",
      tone: "warning",
      title: "All holdings behave alike",
      body: "The AI grouped every holding into one behaviour cluster: you own several names, but they act like one bet.",
    })
  }

  if (report.max_drawdown < -0.3) {
    insights.push({
      id: "drawdown",
      tone: "warning",
      title: `Fell as much as ${pct(Math.abs(report.max_drawdown), 0)} in this period`,
      body: `At its worst, $10,000 in this portfolio would have dropped to $${Math.round(10000 * (1 + report.max_drawdown)).toLocaleString()}. Make sure you could hold through a drop like that.`,
    })
  }

  if (report.sharpe_ratio >= 1) {
    insights.push({
      id: "sharpe-good",
      tone: "positive",
      title: "Strong return for the risk taken",
      body: `A Sharpe ratio of ${report.sharpe_ratio.toFixed(2)} means returns have more than paid for the volatility over this period.`,
    })
  } else if (report.sharpe_ratio < 0) {
    insights.push({
      id: "sharpe-negative",
      tone: "info",
      title: "Returns trailed cash over this period",
      body: "A negative Sharpe ratio means a savings account would have done better after accounting for risk. Try a longer period before drawing conclusions.",
    })
  }

  const order: Record<Insight["tone"], number> = { critical: 0, warning: 1, info: 2, positive: 3 }
  return insights.sort((x, y) => order[x.tone] - order[y.tone])
}
