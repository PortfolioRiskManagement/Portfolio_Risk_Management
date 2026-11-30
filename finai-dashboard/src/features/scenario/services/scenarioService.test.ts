// Purpose: Verify scenario requests, the built-in fallback when the backend is down, asset search, and asset class detection.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("../../../services/apiClient", () => ({ default: { get: vi.fn(), post: vi.fn() } }))

import apiClient from "../../../services/apiClient"
import scenarioService from "./scenarioService"
import type { PortfolioHolding, ScenarioImpact } from "../types/scenario.types"

const post = vi.mocked(apiClient.post)
const get = vi.mocked(apiClient.get)

const stock = (value = 1000): PortfolioHolding => ({ symbol: "AAPL", quantity: 1, currentValue: value, assetClass: "stock" })

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {})
  vi.spyOn(console, "warn").mockImplementation(() => {})
  vi.spyOn(console, "error").mockImplementation(() => {})
  post.mockReset()
  get.mockReset()
})

afterEach(() => vi.restoreAllMocks())

describe("calculateScenario", () => {
  it("returns the backend result when the call succeeds", async () => {
    const impact = { scenarioId: "2008-financial-crisis", totalReturn: -12.5, maxDrawdown: -20 } as ScenarioImpact
    post.mockResolvedValue({ status: 200, data: { success: true, data: impact } })

    const result = await scenarioService.calculateScenario({ holdings: [stock()], scenarioId: "2008-financial-crisis" })

    expect(result).toBe(impact)
    expect(post).toHaveBeenCalledWith("/api/scenario/calculate", expect.objectContaining({ scenarioId: "2008-financial-crisis" }))
  })

  it("reports the backend's error instead of inventing results", async () => {
    post.mockResolvedValue({ status: 200, data: { success: false, data: null, error: "No price data for XYZ" } })

    await expect(
      scenarioService.calculateScenario({ holdings: [stock()], scenarioId: "covid-2020-crash" })
    ).rejects.toThrow("No price data for XYZ")
  })

  it("explains a generic failure when the backend gives no reason", async () => {
    post.mockResolvedValue({ status: 200, data: { success: false, data: null } })

    await expect(
      scenarioService.calculateScenario({ holdings: [stock()], scenarioId: "covid-2020-crash" })
    ).rejects.toThrow("could not be calculated")
  })

  it("tells the user the server is unreachable instead of showing estimates", async () => {
    post.mockRejectedValue(new Error("HTTP 500: Server Error"))

    await expect(
      scenarioService.calculateScenario({ holdings: [stock()], scenarioId: "2008-financial-crisis" })
    ).rejects.toThrow("Could not reach the analysis server")
  })
})

describe("searchAssets", () => {
  it("returns nothing for a blank query without calling the backend", async () => {
    expect(await scenarioService.searchAssets("   ")).toEqual([])
    expect(get).not.toHaveBeenCalled()
  })

  it("returns the backend results", async () => {
    const results = [{ symbol: "AAPL", name: "Apple", type: "stock" }]
    get.mockResolvedValue({ status: 200, data: { success: true, results } })

    expect(await scenarioService.searchAssets("apple")).toEqual(results)
  })

  it("trims and URL-encodes the query", async () => {
    get.mockResolvedValue({ status: 200, data: { success: true, results: [] } })
    await scenarioService.searchAssets("  hello world ")

    expect(get).toHaveBeenCalledWith("/api/search?q=hello%20world")
  })

  it("returns nothing when the backend reports failure", async () => {
    get.mockResolvedValue({ status: 200, data: { success: false, results: [] } })

    expect(await scenarioService.searchAssets("apple")).toEqual([])
  })

  it("returns nothing when the request throws", async () => {
    get.mockRejectedValue(new Error("offline"))

    expect(await scenarioService.searchAssets("apple")).toEqual([])
  })
})

describe("convertPortfolioToHoldings", () => {
  const holdingsFor = (symbol: string) =>
    scenarioService.convertPortfolioToHoldings({ accounts: [{ positions: [{ symbol, quantity: 1, marketValue: 100 }] }] })[0]

  it("returns an empty list when there is no portfolio", () => {
    expect(scenarioService.convertPortfolioToHoldings(null)).toEqual([])
    expect(scenarioService.convertPortfolioToHoldings({})).toEqual([])
  })

  it("flattens positions across accounts", () => {
    const portfolio = {
      accounts: [
        { positions: [{ symbol: "AAPL", quantity: 2, marketValue: 300 }] },
        { positions: [{ symbol: "VTI", quantity: 1, marketValue: 200 }, { symbol: "BTC", quantity: 1, marketValue: 50 }] },
      ],
    }

    expect(scenarioService.convertPortfolioToHoldings(portfolio)).toHaveLength(3)
  })

  it("accepts the alternative field names ticker, shares and value", () => {
    const [holding] = scenarioService.convertPortfolioToHoldings({
      accounts: [{ positions: [{ ticker: "MSFT", shares: 4, value: 1600 }] }],
    })

    expect(holding).toEqual({ symbol: "MSFT", quantity: 4, currentValue: 1600, assetClass: "stock" })
  })

  it("skips accounts that have no positions", () => {
    expect(scenarioService.convertPortfolioToHoldings({ accounts: [{}] })).toEqual([])
  })

  it.each([
    ["BTC", "crypto"],
    ["ETH", "crypto"],
    ["bitcoin", "crypto"],
    ["SPY", "etf"],
    ["vti", "etf"],
    ["TLT", "bond"],
    ["GLD", "commodity"],
    ["AAPL", "stock"],
    ["UNKNOWN", "stock"],
  ])("classifies %s as %s", (symbol, assetClass) => {
    expect(holdingsFor(symbol).assetClass).toBe(assetClass)
  })
})
