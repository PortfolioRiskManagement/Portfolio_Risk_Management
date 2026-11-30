// @vitest-environment jsdom
// Purpose: Verify the shared holdings store: loading and cleaning saved data, edits, persistence, and brokerage holdings.
import { act, renderHook, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

type HoldingsModule = typeof import("./useHoldings")

const KEY = "finai_holdings_v1"
let mod: HoldingsModule

function brokerage(body: unknown, ok = true) {
  return vi.fn().mockResolvedValue({ ok, json: async () => body })
}

const save = (value: unknown) => localStorage.setItem(KEY, JSON.stringify(value))
const saved = () => JSON.parse(localStorage.getItem(KEY) ?? "null")
const manual = (symbol: string, quantity: number, entry: number, extra: object = {}) => ({ id: symbol, symbol, name: symbol, quantity, entry, ...extra })

const liveXeqt = {
  id: "account-1-holding-1",
  accountId: "account-1",
  accountType: "TFSA",
  symbol: "XEQT",
  name: "iShares Core Equity",
  quantity: 10,
  price: 30,
  value: 300,
  currency: "CAD",
  platform: "Wealthsimple",
  kind: "etf",
}

async function load(fetchMock = brokerage({ success: false }, false)) {
  vi.stubGlobal("fetch", fetchMock)
  vi.resetModules()
  mod = await import("./useHoldings")
  return fetchMock
}

beforeEach(async () => {
  await load()
})

afterEach(() => vi.unstubAllGlobals())

describe("loadHoldings", () => {
  it("returns nothing when no holdings are saved", () => {
    expect(mod.loadHoldings()).toEqual([])
  })

  it("survives corrupt or unexpected saved data", () => {
    localStorage.setItem(KEY, "{not json")
    expect(mod.loadHoldings()).toEqual([])
    save({ AAPL: 3 })
    expect(mod.loadHoldings()).toEqual([])
  })

  it("drops entries that are not real positions", () => {
    save([
      manual("", 1, 1),
      manual("ZERO", 0, 10),
      manual("NEG", -2, 10),
      manual("BADPRICE", 1, Number.NaN),
      manual("NEGPRICE", 1, -5),
      manual("OK", 1, 0),
    ])

    expect(mod.loadHoldings().map((h) => h.symbol)).toEqual(["OK"])
  })

  it("removes untouched sample rows from older versions but keeps edited ones", () => {
    save([
      { id: "1", symbol: "AAPL", name: "Apple", quantity: 50, entry: 150.25 },
      { id: "2", symbol: "TSLA", name: "Tesla", quantity: 26, entry: 245.8 },
    ])

    expect(mod.loadHoldings().map((h) => h.symbol)).toEqual(["TSLA"])
  })

  it("combines duplicate symbols using a weighted average cost", () => {
    save([manual("AAPL", 10, 100), { ...manual("aapl", 30, 200), id: "b" }])

    const [aapl] = mod.loadHoldings()
    expect(aapl.symbol).toBe("AAPL")
    expect(aapl.quantity).toBe(40)
    expect(aapl.entry).toBe(175)
  })

  it("puts holdings without an account in the personal account", () => {
    save([manual("AAPL", 1, 1), manual("VFV", 1, 1, { account: "TFSA" })])

    expect(mod.loadHoldings().map((h) => h.account)).toEqual(["PERSONAL", "TFSA"])
  })
})

describe("editing holdings", () => {
  it("adds a new holding at the top with an upper-case symbol and saves it", () => {
    save([manual("VFV", 1, 100)])

    mod.addHolding({ symbol: "aapl", name: "Apple", quantity: 2, entry: 150, account: "TFSA" })

    expect(saved().map((h: { symbol: string }) => h.symbol)).toEqual(["AAPL", "VFV"])
  })

  it("merges a repeat purchase into the existing position", () => {
    save([manual("AAPL", 10, 100, { account: "TFSA", platform: "Wealthsimple" })])

    mod.addHolding({ symbol: "AAPL", name: "Apple", quantity: 10, entry: 200, account: "RRSP", platform: "Questrade" })

    const [aapl] = saved()
    expect(aapl).toMatchObject({ quantity: 20, entry: 150, account: "TFSA", platform: "Wealthsimple" })
  })

  it("fills in details the existing position was missing", () => {
    save([manual("AAPL", 1, 100)])

    mod.addHolding({ symbol: "AAPL", name: "Apple", quantity: 1, entry: 100, platform: "Questrade", type: "stock" })

    expect(saved()[0]).toMatchObject({ platform: "Questrade", type: "stock" })
  })

  it("updates and removes holdings by id", () => {
    save([manual("AAPL", 1, 100), manual("VFV", 2, 100)])

    mod.updateHolding("AAPL", { quantity: 5 })
    mod.removeHolding("VFV")

    expect(saved()).toEqual([expect.objectContaining({ symbol: "AAPL", quantity: 5 })])
  })

  it("never saves brokerage holdings, which are re-fetched every visit", () => {
    mod.replaceHoldings([
      { ...manual("AAPL", 1, 100), source: "manual" },
      { ...manual("XEQT", 1, 30), source: "live" },
    ])

    expect(saved().map((h: { symbol: string }) => h.symbol)).toEqual(["AAPL"])
  })
})

describe("useHoldings", () => {
  it("shows saved holdings and becomes ready once the brokerage check finishes", async () => {
    save([manual("AAPL", 3, 100)])

    const { result } = renderHook(() => mod.useHoldings())

    expect(result.current.holdings.map((h) => h.symbol)).toEqual(["AAPL"])
    await waitFor(() => expect(result.current.ready).toBe(true))
    expect(result.current.holdings.map((h) => h.symbol)).toEqual(["AAPL"])
  })

  it("switches to the connected brokerage's holdings when there are any", async () => {
    const zero = { ...liveXeqt, id: "zero", symbol: "OLD", quantity: 0, value: 0 }
    await load(brokerage({ success: true, holdings: [liveXeqt, zero], accounts: [] }))
    save([manual("AAPL", 3, 100)])

    const { result } = renderHook(() => mod.useHoldings())

    await waitFor(() => expect(result.current.holdings[0]?.symbol).toBe("XEQT"))
    expect(result.current.holdings).toHaveLength(1)
    expect(result.current.holdings[0]).toMatchObject({ source: "live", account: "TFSA", entry: 30, value: 300, type: "etf" })
    expect(saved().map((h: { symbol: string }) => h.symbol)).toEqual(["AAPL"])
  })

  it("keeps manual holdings when the brokerage has nothing", async () => {
    await load(brokerage({ success: true, holdings: [], accounts: [] }))
    save([manual("AAPL", 3, 100)])

    const { result } = renderHook(() => mod.useHoldings())

    await waitFor(() => expect(result.current.ready).toBe(true))
    expect(result.current.holdings.map((h) => h.symbol)).toEqual(["AAPL"])
  })

  it("asks the brokerage only once for the whole app", async () => {
    const fetchMock = await load()

    renderHook(() => mod.useHoldings())
    const { result } = renderHook(() => mod.useHoldings())

    await waitFor(() => expect(result.current.ready).toBe(true))
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("shows an edit on one page on every other page", () => {
    const first = renderHook(() => mod.useHoldings())
    const second = renderHook(() => mod.useHoldings())

    act(() => first.result.current.addHolding({ symbol: "VFV", name: "Vanguard S&P 500", quantity: 1, entry: 100 }))

    expect(second.result.current.holdings.map((h) => h.symbol)).toEqual(["VFV"])
  })

  it("picks up changes made in another browser tab", () => {
    const { result } = renderHook(() => mod.useHoldings())

    act(() => {
      save([manual("TSLA", 1, 200)])
      window.dispatchEvent(new StorageEvent("storage", { key: KEY }))
    })

    expect(result.current.holdings.map((h) => h.symbol)).toEqual(["TSLA"])
  })

  it("ignores storage changes to other keys", () => {
    save([manual("AAPL", 1, 1)])
    const { result } = renderHook(() => mod.useHoldings())

    act(() => {
      save([manual("TSLA", 1, 200)])
      window.dispatchEvent(new StorageEvent("storage", { key: "something_else" }))
    })

    expect(result.current.holdings.map((h) => h.symbol)).toEqual(["AAPL"])
  })
})
