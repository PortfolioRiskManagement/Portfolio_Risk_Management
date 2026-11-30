// @vitest-environment jsdom
// Purpose: Verify fetching, caching and error handling for connected-brokerage (SnapTrade) data.
import { act, renderHook, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

type SnapModule = typeof import("./useSnapTradePortfolio")

const portfolio = { success: true, accountValueCad: 1234.5, accountCount: 1, accounts: [], holdings: [], source: "live" }
let mod: SnapModule

function respond(body: unknown, ok = true) {
  return vi.fn().mockResolvedValue({ ok, json: async () => body })
}

async function load(fetchMock: ReturnType<typeof vi.fn>) {
  vi.stubGlobal("fetch", fetchMock)
  vi.resetModules()
  mod = await import("./useSnapTradePortfolio")
  return fetchMock
}

beforeEach(async () => {
  await load(respond(portfolio))
})

afterEach(() => vi.unstubAllGlobals())

describe("fetchSnapTradePortfolio", () => {
  it("calls the back end's portfolio route", async () => {
    const fetchMock = await load(respond(portfolio))

    await mod.fetchSnapTradePortfolio()

    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/api\/snaptrade\/portfolio$/)
  })

  it("returns the portfolio and caches it", async () => {
    const fetchMock = await load(respond(portfolio))

    expect(await mod.fetchSnapTradePortfolio()).toMatchObject({ accountValueCad: 1234.5 })
    await mod.fetchSnapTradePortfolio()

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("shares one request between callers that ask at the same time", async () => {
    const fetchMock = await load(respond(portfolio))

    await Promise.all([mod.fetchSnapTradePortfolio(), mod.fetchSnapTradePortfolio(), mod.fetchSnapTradePortfolio()])

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each([
    ["an error status", respond({ success: false, code: "snaptrade_unavailable" }, false)],
    ["success: false", respond({ success: false })],
    ["a network failure", vi.fn().mockRejectedValue(new TypeError("Failed to fetch"))],
  ])("returns null for %s and tries again next time", async (_label, fetchMock) => {
    await load(fetchMock)

    expect(await mod.fetchSnapTradePortfolio()).toBeNull()
    await mod.fetchSnapTradePortfolio()

    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("fetches again after the cache is invalidated", async () => {
    const fetchMock = await load(respond(portfolio))

    await mod.fetchSnapTradePortfolio()
    mod.invalidateSnapTradePortfolio()
    await mod.fetchSnapTradePortfolio()

    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe("useSnapTradePortfolio", () => {
  it("loads the portfolio", async () => {
    const { result } = renderHook(() => mod.useSnapTradePortfolio())

    expect(result.current.isLoading).toBe(true)
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.data?.accountValueCad).toBe(1234.5)
    expect(result.current.error).toBeNull()
  })

  it("explains when brokerage data is unavailable", async () => {
    await load(respond({ success: false }, false))

    const { result } = renderHook(() => mod.useSnapTradePortfolio())

    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.data).toBeNull()
    expect(result.current.error).toBe("SnapTrade portfolio data is unavailable")
  })

  it("starts from the cache without loading again", async () => {
    await mod.fetchSnapTradePortfolio()

    const { result } = renderHook(() => mod.useSnapTradePortfolio())

    expect(result.current.isLoading).toBe(false)
    expect(result.current.data?.accountValueCad).toBe(1234.5)
  })

  it("refresh pulls fresh numbers", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => portfolio })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ...portfolio, accountValueCad: 999 }) })
    await load(fetchMock)
    const { result } = renderHook(() => mod.useSnapTradePortfolio())
    await waitFor(() => expect(result.current.data?.accountValueCad).toBe(1234.5))

    await act(() => result.current.refresh())

    expect(result.current.data?.accountValueCad).toBe(999)
  })
})
