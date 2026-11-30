// Purpose: Verify News & Impact: matching headlines to holdings, rating their impact, price-move alerts, and fallbacks.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

type AlertsModule = typeof import("./alertsService")

const NOW = Math.floor(Date.now() / 1000)
let mod: AlertsModule

type News = { id: number; headline: string; summary?: string; related?: string; datetime?: number; category?: string }
const news = ({ id, headline, summary = "", related = "", datetime = NOW - 600, category = "company" }: News) => ({
  id,
  headline,
  summary,
  related,
  datetime,
  category,
  source: "Reuters",
  url: `https://news.test/${id}`,
})

const quote = (dp: number, c = 100, d = (c * dp) / 100) => ({ c, d, dp, h: 0, l: 0, o: 0, pc: 0, t: NOW })

/** A fake Finnhub that answers by endpoint and symbol. Unlisted calls fail like a real outage. */
function finnhub(routes: { market?: unknown[]; company?: Record<string, unknown[]>; quotes?: Record<string, unknown> }) {
  const fn = vi.fn(async (input: string) => {
    const url = new URL(input)
    const symbol = url.searchParams.get("symbol") ?? ""
    let body: unknown
    if (url.pathname.endsWith("/news")) body = routes.market
    else if (url.pathname.endsWith("/company-news")) body = routes.company?.[symbol]
    else if (url.pathname.endsWith("/quote")) body = routes.quotes?.[symbol]
    if (body === undefined) return { ok: false, status: 429, statusText: "Too Many Requests", json: async () => ({}) }
    return { ok: true, status: 200, statusText: "OK", json: async () => body }
  })
  vi.stubGlobal("fetch", fn)
  return fn
}

async function load(apiKey: string) {
  vi.stubEnv("VITE_FINNHUB_API_KEY", apiKey)
  vi.resetModules()
  mod = await import("./alertsService")
}

beforeEach(async () => {
  await load("test-key")
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("without a Finnhub key", () => {
  beforeEach(async () => {
    await load("")
    finnhub({})
  })

  it("shows a setup message plus one tracking card per holding, up to four", async () => {
    const alerts = await mod.fetchPortfolioAlerts(["aapl", "msft", "tsla", "nvda", "shop"])

    expect(alerts.map((a) => a.id)).toEqual([
      "fallback-market-1",
      "fallback-stock-AAPL",
      "fallback-stock-MSFT",
      "fallback-stock-TSLA",
      "fallback-stock-NVDA",
    ])
    expect(fetch).not.toHaveBeenCalled()
  })

  it("portfolio-only view leaves out the general market card", async () => {
    const alerts = await mod.fetchPortfolioOnlyAlerts(["AAPL"])

    expect(alerts.map((a) => a.id)).toEqual(["fallback-stock-AAPL"])
  })

  it("holding news is simply empty", async () => {
    expect(await mod.fetchHoldingNews(["AAPL"])).toEqual([])
  })
})

describe("fetchPortfolioAlerts", () => {
  it("tags a headline with the holdings it mentions by name, not just by ticker", async () => {
    finnhub({ market: [news({ id: 1, headline: "Apple unveils new iPhone" })], company: {}, quotes: {} })

    const [alert] = await mod.fetchPortfolioAlerts(["AAPL", "MSFT"])

    expect(alert.relatedTickers).toEqual(["AAPL"])
    expect(alert.category).toBe("stock")
    expect(alert.link).toBe("https://news.test/1")
  })

  it("matches whole words only, so META does not match 'metal'", async () => {
    finnhub({ market: [news({ id: 1, headline: "Metal prices climb as metallurgy demand rises" })] })

    const [alert] = await mod.fetchPortfolioAlerts(["META"])

    expect(alert.relatedTickers).toEqual([])
  })

  it("matches the distinctive part of the company name the user entered", async () => {
    finnhub({ market: [news({ id: 1, headline: "Shopify beats expectations" })] })

    const [alert] = await mod.fetchPortfolioAlerts(["SHOP"], [{ ticker: "SHOP", companyName: "Shopify Inc.", percentageOfPortfolio: 10 }])

    expect(alert.relatedTickers).toEqual(["SHOP"])
  })

  it("uses Finnhub's related tickers, but only ones the user holds", async () => {
    finnhub({ market: [news({ id: 1, headline: "Chip stocks move", related: "nvda,amd" })] })

    const [alert] = await mod.fetchPortfolioAlerts(["NVDA"])

    expect(alert.relatedTickers).toEqual(["NVDA"])
  })

  it.each([
    ["Earnings beat estimates", "high"],
    ["Regulator opens investigation", "high"],
    ["Fed signals a rate cut", "high"],
    ["Analyst sets new outlook", "medium"],
    ["Company opens a new office", "low"],
  ])("rates '%s' as %s impact", async (headline, impact) => {
    finnhub({ market: [news({ id: 1, headline })] })

    const [alert] = await mod.fetchPortfolioAlerts(["ZZZZ"])

    expect(alert.impact).toBe(impact)
  })

  it("rates a headline touching two holdings as high impact", async () => {
    finnhub({ market: [news({ id: 1, headline: "Microsoft and Nvidia announce a deal" })] })

    const [alert] = await mod.fetchPortfolioAlerts(["MSFT", "NVDA"])

    expect(alert.impact).toBe("high")
  })

  it.each([
    ["inflation data surprises", "economy"],
    ["Semiconductor stocks rally", "sector"],
    ["Stocks drift sideways", "market"],
  ])("files '%s' under %s", async (headline, category) => {
    finnhub({ market: [news({ id: 1, headline })] })

    const [alert] = await mod.fetchPortfolioAlerts(["ZZZZ"])

    expect(alert.category).toBe(category)
  })

  it("turns big daily price moves into alerts", async () => {
    finnhub({ market: [], company: { AAPL: [], TSLA: [], KO: [] }, quotes: { AAPL: quote(-6.2), TSLA: quote(2.5), KO: quote(0.4) } })

    const alerts = await mod.fetchPortfolioAlerts(["AAPL", "TSLA", "KO"])

    expect(alerts.map((a) => [a.title, a.impact])).toEqual([
      ["AAPL is down 6.20% today", "high"],
      ["TSLA is up 2.50% today", "medium"],
    ])
  })

  it("sorts by impact first, then newest first", async () => {
    finnhub({
      market: [
        news({ id: 1, headline: "Quiet day", datetime: NOW - 60 }),
        news({ id: 2, headline: "Earnings season starts", datetime: NOW - 3600 }),
        news({ id: 3, headline: "Earnings beat", datetime: NOW - 30 }),
      ],
    })

    const alerts = await mod.fetchPortfolioAlerts(["ZZZZ"])

    expect(alerts.map((a) => a.id)).toEqual(["news-3", "news-2", "news-1"])
  })

  it("skips crypto for news and quotes, which Finnhub does not cover", async () => {
    const fetchMock = finnhub({ market: [], company: { AAPL: [] }, quotes: { AAPL: quote(0) } })

    await mod.fetchPortfolioAlerts(["BTC", "ETH-USD", "AAPL"])

    const symbols = fetchMock.mock.calls.map(([url]) => new URL(url).searchParams.get("symbol")).filter(Boolean)
    expect(new Set(symbols)).toEqual(new Set(["AAPL"]))
  })

  it("keeps working when Finnhub is rate-limited", async () => {
    finnhub({ company: { AAPL: [news({ id: 9, headline: "Apple earnings" })] } })

    const alerts = await mod.fetchPortfolioAlerts(["AAPL"])

    expect(alerts.map((a) => a.id)).toEqual(["news-9"])
  })

  it("removes duplicate stories", async () => {
    const story = news({ id: 1, headline: "Apple earnings" })
    finnhub({ market: [story], company: { AAPL: [story] }, quotes: {} })

    expect(await mod.fetchPortfolioAlerts(["AAPL"])).toHaveLength(1)
  })

  it("fills in a missing summary", async () => {
    finnhub({ market: [news({ id: 1, headline: "Headline only" })] })

    const [alert] = await mod.fetchPortfolioAlerts(["ZZZZ"])

    expect(alert.description).toBe("No summary available.")
  })

  it("sends the API key and a one-week window for company news", async () => {
    const fetchMock = finnhub({ market: [], company: { AAPL: [] }, quotes: {} })

    await mod.fetchPortfolioAlerts(["AAPL"])

    const companyUrl = new URL(fetchMock.mock.calls.map(([u]) => u).find((u) => u.includes("company-news"))!)
    expect(companyUrl.searchParams.get("token")).toBe("test-key")
    const days = (Date.parse(companyUrl.searchParams.get("to")!) - Date.parse(companyUrl.searchParams.get("from")!)) / 86_400_000
    expect(days).toBe(7)
  })
})

describe("fetchPortfolioOnlyAlerts", () => {
  it("only keeps stories about the user's holdings", async () => {
    finnhub({
      company: { AAPL: [news({ id: 1, headline: "Apple earnings" }), news({ id: 2, headline: "Markets are calm" })] },
      quotes: { AAPL: quote(0.1) },
    })

    const alerts = await mod.fetchPortfolioOnlyAlerts(["AAPL"])

    expect(alerts.map((a) => a.id)).toEqual(["news-1"])
  })
})

describe("fetchHoldingNews", () => {
  it("returns only recent, high-impact stories about a holding", async () => {
    finnhub({
      company: {
        AAPL: [
          news({ id: 1, headline: "Apple earnings beat" }),
          news({ id: 2, headline: "Apple opens a store" }),
          news({ id: 3, headline: "Apple faces lawsuit", datetime: NOW - 3 * 86400 }),
        ],
      },
    })

    const alerts = await mod.fetchHoldingNews(["AAPL"])

    expect(alerts.map((a) => a.id)).toEqual(["news-1"])
  })
})

describe("isCryptoTicker", () => {
  it.each([["btc", true], ["SOL", true], ["PEPE-USD", true], ["AAPL", false], ["USDC.TO", false]])("%s -> %s", (ticker, expected) => {
    expect(mod.isCryptoTicker(ticker)).toBe(expected)
  })
})
