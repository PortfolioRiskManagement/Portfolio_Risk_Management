// Purpose: Verify how holdings become analyzer weights, how the analyze request handles failures, and the plain-language insights.
import { afterEach, describe, expect, it, vi } from "vitest"
import type { Holding } from "../../portfolio/hooks/useHoldings"
import type { PortfolioReport } from "../types"
import { AnalysisError, analyzePortfolio, buildInsights, buildPositions, hasPartialHistoryCoverage, toRiskLevel, toWeights } from "./advisorService"

const holding = (over: Partial<Holding>): Holding => ({ id: "x", symbol: "AAA", name: "A", quantity: 10, entry: 10, ...over })

afterEach(() => vi.unstubAllGlobals())

describe("buildPositions", () => {
  it("prefers the brokerage value, then the live quote, then the entry price", () => {
    const positions = buildPositions(
      [
        holding({ symbol: "LIVE", source: "live", value: 500 }),
        holding({ symbol: "QUOTED", quantity: 2 }),
        holding({ symbol: "STALE", quantity: 3, entry: 20 }),
      ],
      { QUOTED: 100, STALE: null }
    )

    expect(positions).toEqual([
      { symbol: "LIVE", value: 500, priceSource: "brokerage" },
      { symbol: "QUOTED", value: 200, priceSource: "live" },
      { symbol: "STALE", value: 60, priceSource: "entry" },
    ])
  })

  it("combines the same symbol held in two accounts", () => {
    const positions = buildPositions(
      [holding({ symbol: "aaa", account: "TFSA" }), holding({ symbol: "AAA ", account: "RRSP" })],
      { AAA: 5 }
    )

    expect(positions).toEqual([{ symbol: "AAA", value: 100, priceSource: "live" }])
  })

  it.each([
    ["zero quantity", { quantity: 0 }],
    ["blank symbol", { symbol: "  " }],
    ["no price at all", { entry: 0 }],
    ["NaN entry", { entry: Number.NaN }],
  ])("skips a holding with %s", (_label, over) => {
    expect(buildPositions([holding(over)], {})).toEqual([])
  })

  it("ignores a zero or invalid quote and falls back to the entry price", () => {
    expect(buildPositions([holding({})], { AAA: 0 })[0].priceSource).toBe("entry")
    expect(buildPositions([holding({})], { AAA: Number.NaN })[0].priceSource).toBe("entry")
  })
})

describe("toWeights", () => {
  it("returns weights that sum to one", () => {
    const weights = toWeights([
      { symbol: "A", value: 300, priceSource: "live" },
      { symbol: "B", value: 100, priceSource: "live" },
    ])

    expect(weights).toEqual([{ Ticker: "A", Weight: 0.75 }, { Ticker: "B", Weight: 0.25 }])
  })

  it("returns nothing for an empty or worthless portfolio", () => {
    expect(toWeights([])).toEqual([])
    expect(toWeights([{ symbol: "A", value: 0, priceSource: "entry" }])).toEqual([])
  })
})

describe("toRiskLevel", () => {
  it("maps the investor profile onto analyzer levels", () => {
    expect(toRiskLevel("conservative")).toBe("low")
    expect(toRiskLevel("moderate")).toBe("medium")
    expect(toRiskLevel("aggressive")).toBe("high")
    expect(toRiskLevel(undefined)).toBeUndefined()
  })
})

describe("hasPartialHistoryCoverage", () => {
  it("flags a long selection when the shared price history is much shorter", () => {
    expect(hasPartialHistoryCoverage({ start_date: "2025-10-16", end_date: "2026-11-30" }, 1825)).toBe(true)
  })

  it("does not flag history that covers the selected period or missing dates", () => {
    expect(hasPartialHistoryCoverage({ start_date: "2025-12-02", end_date: "2026-11-30" }, 365)).toBe(false)
    expect(hasPartialHistoryCoverage({ start_date: null, end_date: "2026-11-30" }, 1825)).toBe(false)
  })
})

describe("analyzePortfolio", () => {
  const positions = [{ symbol: "AAA", value: 100, priceSource: "live" as const }]
  const opts = { positions, riskTolerance: "medium" as const, lookbackDays: 365 }

  it("refuses to call the server without holdings", async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)

    await expect(analyzePortfolio({ ...opts, positions: [] })).rejects.toMatchObject({ code: "empty" })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("sends the user's weights and settings", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ success: true, data: { assets: ["AAA"] } }) }))
    vi.stubGlobal("fetch", fetchMock)

    await analyzePortfolio(opts)

    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)
    expect(body).toEqual({ risk_tolerance: "medium", lookback_days: 365, portfolio_data: [{ Ticker: "AAA", Weight: 1 }] })
  })

  it("shows the server's message for a bad portfolio", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 400, json: async () => ({ success: false, error: "No price history found for: ZZZ" }) })))

    await expect(analyzePortfolio(opts)).rejects.toMatchObject({ code: "invalid", message: "No price history found for: ZZZ" })
  })

  it("explains when the server can't be reached", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch") }))

    const err = await analyzePortfolio(opts).catch((e) => e)
    expect(err).toBeInstanceOf(AnalysisError)
    expect(err.code).toBe("offline")
  })

  it("handles a response that isn't JSON", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 502, json: async () => { throw new SyntaxError("bad") } })))

    await expect(analyzePortfolio(opts)).rejects.toMatchObject({ code: "server" })
  })
})

function report(over: Partial<PortfolioReport> = {}): PortfolioReport {
  return {
    assets: ["AAA", "BBB"],
    weights: { AAA: 0.5, BBB: 0.5 },
    portfolio_risk_classification: "medium",
    risk_alignment: { status: "aligned", direction: "aligned", user_risk_tolerance: "medium", portfolio_risk_classification: "medium" },
    volatility: 0.12,
    max_drawdown: -0.1,
    sharpe_ratio: 0.5,
    sortino_ratio: 0.7,
    annual_return: 0.06,
    value_at_risk_95: -0.012,
    individual_volatility: { AAA: 0.12, BBB: 0.14 },
    diversification: {
      diversification_score: 100,
      effective_number_of_assets: 2,
      actual_number_of_assets: 2,
      diversification_ratio: 1.1,
      largest_position: { ticker: "AAA", weight_pct: 50 },
    },
    correlation_analysis: { average_pairwise_correlation: 0.5, assessment: "", most_correlated_pair: null, least_correlated_pair: null },
    risk_concentration: {
      top_contributors: [{ ticker: "AAA", risk_contribution_pct: 50, weight_pct: 50 }],
      full_distribution: { AAA: 50, BBB: 50 },
    },
    pca_clustering: { explained_variance: [0.7, 0.3], asset_loadings: {}, factors: [], clusters: { "0": ["AAA"], "1": ["BBB"] } },
    data_quality: { observations: 250, start_date: null, end_date: null, excluded: [], analyzed_weight_pct: 100 },
    ...over,
  }
}

const ids = (r: PortfolioReport) => buildInsights(r).map((i) => i.id)

describe("buildInsights", () => {
  it("says when risk matches the chosen comfort level", () => {
    expect(ids(report())).toContain("risk-aligned")
  })

  it("flags a portfolio riskier than a conservative investor wants as critical, first", () => {
    const insights = buildInsights(report({
      risk_alignment: { status: "misaligned", direction: "riskier", user_risk_tolerance: "low", portfolio_risk_classification: "high" },
    }))

    expect(insights[0]).toMatchObject({ id: "risk-high", tone: "critical" })
  })

  it("notes a portfolio that is safer than the user wants", () => {
    expect(ids(report({
      risk_alignment: { status: "misaligned", direction: "safer", user_risk_tolerance: "high", portfolio_risk_classification: "low" },
    }))).toContain("risk-low")
  })

  it("warns about a single holding and skips correlation for it", () => {
    const single = report({
      assets: ["AAA"],
      diversification: { ...report().diversification, actual_number_of_assets: 1, largest_position: { ticker: "AAA", weight_pct: 100 } },
      correlation_analysis: { average_pairwise_correlation: null, assessment: "", most_correlated_pair: null, least_correlated_pair: null },
    })

    expect(ids(single)).toContain("single-asset")
    expect(ids(single).some((id) => id.startsWith("corr"))).toBe(false)
  })

  it("calls out a holding whose risk share is far above its money share", () => {
    const r = report({
      risk_concentration: { top_contributors: [{ ticker: "BTC", risk_contribution_pct: 70, weight_pct: 20 }], full_distribution: {} },
    })

    expect(buildInsights(r).find((i) => i.id === "risk-driver")?.title).toBe("BTC drives 70% of your risk")
  })

  it("warns when every holding lands in one behaviour group", () => {
    const r = report({
      assets: ["A", "B", "C"],
      diversification: { ...report().diversification, actual_number_of_assets: 3 },
      pca_clustering: { ...report().pca_clustering, clusters: { "0": ["A", "B", "C"] } },
    })

    expect(ids(r)).toContain("one-cluster")
  })

  it("translates a deep drawdown into dollars", () => {
    const body = buildInsights(report({ max_drawdown: -0.4 })).find((i) => i.id === "drawdown")?.body

    expect(body).toContain("$6,000")
  })
})
