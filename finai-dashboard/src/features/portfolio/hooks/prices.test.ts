// @vitest-environment jsdom
// Purpose: Verify live quotes and price history: request shape, caching, refresh timing, and failure handling.
import { act, renderHook, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("../../../services/apiClient", () => ({ default: { get: vi.fn(), post: vi.fn() }, API_BASE_URL: "http://api.test" }))

type QuoteModule = typeof import("./useLivePrice")
type HistoryModule = typeof import("./useHistoricalPrices")

let get: ReturnType<typeof vi.fn>
let quotes: QuoteModule
let history: HistoryModule

beforeEach(async () => {
  vi.resetModules()
  const api = await import("../../../services/apiClient")
  get = api.default.get as ReturnType<typeof vi.fn>
  get.mockReset()
  quotes = await import("./useLivePrice")
  history = await import("./useHistoricalPrices")
})

afterEach(() => vi.useRealTimers())

const quote = (price: number, changePercent: number | null = 1.5) => ({ status: 200, data: { success: true, price, changePercent } })
const prices = (values: number[]) => ({ status: 200, data: { success: true, prices: values, times: values.map((_, i) => i * 1000) } })

describe("fetchQuoteDetails", () => {
  it("returns the price and daily change", async () => {
    get.mockResolvedValue(quote(190.5, -2.1))

    expect(await quotes.fetchQuoteDetails("aapl")).toEqual({ price: 190.5, changePercent: -2.1 })
    expect(get).toHaveBeenCalledWith("/api/quote?symbol=aapl")
  })

  it("URL-encodes symbols like BRK.B and BTC-USD", async () => {
    get.mockResolvedValue(quote(1))

    await quotes.fetchQuoteDetails("BRK B")

    expect(get).toHaveBeenCalledWith("/api/quote?symbol=BRK%20B")
  })

  it("treats a missing daily change as unknown", async () => {
    get.mockResolvedValue({ status: 200, data: { success: true, price: 10 } })

    expect((await quotes.fetchQuoteDetails("X"))?.changePercent).toBeNull()
  })

  it("returns null when there is no price or the request fails", async () => {
    get.mockResolvedValueOnce({ status: 200, data: { success: false } })
    expect(await quotes.fetchQuoteDetails("X")).toBeNull()

    get.mockRejectedValueOnce(new Error("HTTP 404"))
    expect(await quotes.fetchQuote("X")).toBeNull()
  })
})

describe("useLiveQuotes", () => {
  it("loads each symbol once, in upper case, even if listed twice", async () => {
    get.mockImplementation(async (url: string) => quote(url.includes("AAPL") ? 190 : 400))

    const { result } = renderHook(() => quotes.useLivePrices(["aapl", "AAPL", "msft"]))

    await waitFor(() => expect(result.current).toEqual({ AAPL: 190, MSFT: 400 }))
    expect(get).toHaveBeenCalledTimes(2)
  })

  it("reuses fresh quotes across pages instead of refetching", async () => {
    get.mockResolvedValue(quote(190))
    const first = renderHook(() => quotes.useLivePrice("AAPL"))
    await waitFor(() => expect(first.result.current).toBe(190))

    const second = renderHook(() => quotes.useLivePrice("aapl"))

    expect(second.result.current).toBe(190)
    await act(async () => {})
    expect(get).toHaveBeenCalledTimes(1)
  })

  it("refreshes every minute", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    get.mockResolvedValueOnce(quote(100)).mockResolvedValue(quote(105))
    const { result } = renderHook(() => quotes.useLivePrice("AAPL"))
    await waitFor(() => expect(result.current).toBe(100))

    await act(async () => {
      await vi.advanceTimersByTimeAsync(61_000)
    })

    await waitFor(() => expect(result.current).toBe(105))
  })

  it("keeps the last good price when a refresh fails", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    get.mockResolvedValueOnce(quote(100)).mockRejectedValue(new Error("down"))
    const { result } = renderHook(() => quotes.useLivePrice("AAPL"))
    await waitFor(() => expect(result.current).toBe(100))

    await act(async () => {
      await vi.advanceTimersByTimeAsync(61_000)
    })

    expect(result.current).toBe(100)
  })

  it("is null until the price loads, and for an empty symbol", async () => {
    get.mockImplementation(() => new Promise(() => {}))

    expect(renderHook(() => quotes.useLivePrice("AAPL")).result.current).toBeNull()
    expect(renderHook(() => quotes.useLivePrice("")).result.current).toBeNull()
  })

  it("useLiveQuotes includes the daily change", async () => {
    get.mockResolvedValue(quote(50, 3.2))

    const { result } = renderHook(() => quotes.useLiveQuotes(["SHOP"]))

    await waitFor(() => expect(result.current.SHOP).toEqual({ price: 50, changePercent: 3.2 }))
  })
})

describe("fetchHistory", () => {
  it("requests the right symbol and window", async () => {
    get.mockResolvedValue(prices([1, 2]))

    await history.fetchHistory("AAPL", 90)

    expect(get).toHaveBeenCalledWith("/api/history?symbol=AAPL&days=90")
  })

  it("caches results for five minutes per symbol and window", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    get.mockResolvedValue(prices([1, 2]))

    await history.fetchHistory("AAPL", 30)
    await history.fetchHistory("aapl", 30)
    await history.fetchHistory("AAPL", 365)
    expect(get).toHaveBeenCalledTimes(2)

    vi.advanceTimersByTime(5 * 60 * 1000 + 1)
    await history.fetchHistory("AAPL", 30)
    expect(get).toHaveBeenCalledTimes(3)
  })

  it("returns null for empty history or a failed request", async () => {
    get.mockResolvedValueOnce(prices([]))
    expect(await history.fetchHistory("X", 30)).toBeNull()

    get.mockRejectedValueOnce(new Error("HTTP 404"))
    expect(await history.fetchHistory("Y", 30)).toBeNull()
  })
})

describe("useHistoricalPrices", () => {
  it("returns prices and times", async () => {
    get.mockResolvedValue(prices([10, 11, 12]))

    const { result } = renderHook(() => history.useHistoricalPrices("AAPL", 30))

    await waitFor(() => expect(result.current.data).toEqual([10, 11, 12]))
    expect(result.current.times).toEqual([0, 1000, 2000])
    expect(result.current.error).toBe(false)
  })

  it("flags an error when there is no history", async () => {
    get.mockRejectedValue(new Error("HTTP 404"))

    const { result } = renderHook(() => history.useHistoricalPrices("NOPE"))

    await waitFor(() => expect(result.current.error).toBe(true))
    expect(result.current.data).toBeNull()
  })

  it("does nothing for an empty symbol", () => {
    renderHook(() => history.useHistoricalPrices(""))

    expect(get).not.toHaveBeenCalled()
  })
})
