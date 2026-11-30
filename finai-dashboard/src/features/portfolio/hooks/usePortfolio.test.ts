// @vitest-environment jsdom
// Purpose: Verify the investor profile is loaded and cleaned correctly, and that account values follow live prices.
import { act, renderHook, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const livePrices: Record<string, number> = {}
vi.mock("./useLivePrice", () => ({ useLivePrices: () => livePrices }))

type PortfolioModule = typeof import("./usePortfolio")

const PROFILE_KEY = "finai_profile_v1"
const HOLDINGS_KEY = "finai_holdings_v1"
let mod: PortfolioModule

const oldSampleProfile = {
  annualIncome: 75000,
  age: 32,
  province: "ON",
  riskTolerance: "moderate",
  investingExperience: "intermediate",
  monthlyContributionBudget: 1200,
  lumpSumAvailable: 5000,
  hasHomePurchaseGoal: true,
  targetRetirementAge: 65,
  liquidityNeed: "medium",
  timeHorizon: "long",
  investmentGoal: "growth",
  hasDebtPriority: false,
  fhsaYearOpened: 2025,
}

beforeEach(async () => {
  for (const key of Object.keys(livePrices)) delete livePrices[key]
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, json: async () => ({ success: false }) }))
  vi.resetModules()
  mod = await import("./usePortfolio")
})

afterEach(() => vi.unstubAllGlobals())

describe("loadProfile", () => {
  it("starts empty instead of assuming anything about the user", () => {
    expect(mod.loadProfile()).toEqual({})
  })

  it.each([["{oops"], ["[1,2]"], ["null"], ["42"]])("ignores unreadable saved data: %s", (raw) => {
    localStorage.setItem(PROFILE_KEY, raw)

    expect(mod.loadProfile()).toEqual({})
  })

  it("drops a sample profile from older versions that was never edited", () => {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(oldSampleProfile))

    expect(mod.loadProfile()).toEqual({})
  })

  it("keeps a profile the user actually edited", () => {
    localStorage.setItem(PROFILE_KEY, JSON.stringify({ ...oldSampleProfile, age: 41 }))

    expect(mod.loadProfile()).toMatchObject({ age: 41, annualIncome: 75000, province: "ON" })
  })

  it("drops old sample contribution numbers but keeps real ones", () => {
    localStorage.setItem(PROFILE_KEY, JSON.stringify({ age: 30, tfsaContributions: 23438, rrspContributionsThisYear: 2500 }))

    expect(mod.loadProfile()).toEqual({ age: 30, rrspContributionsThisYear: 2500 })
  })
})

describe("usePortfolio", () => {
  it("reports no holdings for a new user", async () => {
    const { result } = renderHook(() => mod.usePortfolio())

    expect(result.current.hasHoldings).toBe(false)
    await waitFor(() => expect(result.current.isLoading).toBe(false))
  })

  it("values holdings at the live price, falling back to cost until it loads", () => {
    localStorage.setItem(
      HOLDINGS_KEY,
      JSON.stringify([
        { id: "1", symbol: "AAPL", name: "Apple", quantity: 10, entry: 100, account: "TFSA" },
        { id: "2", symbol: "VFV", name: "Vanguard", quantity: 5, entry: 120, account: "TFSA" },
      ]),
    )
    livePrices.AAPL = 150

    const { result } = renderHook(() => mod.usePortfolio())

    expect(result.current.summary.totalValue).toBe(10 * 150 + 5 * 120)
    expect(result.current.summary.totalGain).toBe(500)
  })

  it("saves profile changes", () => {
    const { result } = renderHook(() => mod.usePortfolio())

    act(() => result.current.updateProfile({ age: 25, annualIncome: 60000 }))

    expect(JSON.parse(localStorage.getItem(PROFILE_KEY)!)).toEqual({ age: 25, annualIncome: 60000 })
    expect(result.current.profile.age).toBe(25)
  })
})
