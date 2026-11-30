// @vitest-environment jsdom
// Purpose: Verify the holding alert monitor: checking moves and news, storing alerts once, settings, and notifications.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const quotes: Record<string, { price: number; changePercent: number | null } | null> = {}
const holdingNews = vi.fn()

vi.mock("../../portfolio/hooks/useLivePrice", () => ({
  fetchQuoteDetails: vi.fn(async (symbol: string) => quotes[symbol] ?? null),
}))
vi.mock("./alertsService", () => ({ fetchHoldingNews: (...args: unknown[]) => holdingNews(...args) }))

import {
  ALERTS_EVENT,
  DEFAULT_SETTINGS,
  checkForAlerts,
  clearAlerts,
  getAlerts,
  getSettings,
  markAllRead,
  markRead,
  saveSettings,
} from "./holdingAlertsService"

const HOLDINGS_KEY = "finai_holdings_v1"

function hold(...symbols: string[]) {
  localStorage.setItem(HOLDINGS_KEY, JSON.stringify(symbols.map((s, i) => ({ id: String(i + 10), symbol: s, name: `${s} Corp`, quantity: 1, entry: 1 }))))
}

const newsAlert = (id: string, ticker: string) => ({
  id,
  title: `${ticker} faces lawsuit`,
  description: "Details",
  source: "Reuters",
  timestamp: new Date().toISOString(),
  impact: "high",
  category: "stock",
  relatedTickers: [ticker],
  link: "https://news.test",
})

beforeEach(() => {
  for (const key of Object.keys(quotes)) delete quotes[key]
  holdingNews.mockReset().mockResolvedValue([])
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("settings", () => {
  it("starts from sensible defaults", () => {
    expect(getSettings()).toEqual({ threshold: 2, includeGains: true, newsAlerts: true, browserNotifications: true })
  })

  it("saves changes and fills in anything missing", () => {
    saveSettings({ ...DEFAULT_SETTINGS, threshold: 5 })
    expect(getSettings().threshold).toBe(5)

    localStorage.setItem("finai.alertSettings.v1", JSON.stringify({ includeGains: false }))
    expect(getSettings()).toMatchObject({ threshold: 2, includeGains: false })
  })

  it("survives corrupt saved settings", () => {
    localStorage.setItem("finai.alertSettings.v1", "{nope")

    expect(getSettings()).toEqual(DEFAULT_SETTINGS)
  })
})

describe("checkForAlerts", () => {
  it("creates one alert per big move and saves it", async () => {
    hold("AAPL", "KO")
    quotes.AAPL = { price: 180, changePercent: -3.4 }
    quotes.KO = { price: 60, changePercent: 0.5 }

    const { moves, newAlerts } = await checkForAlerts()

    expect(moves.map((m) => m.symbol)).toEqual(["AAPL", "KO"])
    expect(newAlerts.map((a) => a.title)).toEqual(["AAPL is down 3.40% today"])
    expect(getAlerts()).toHaveLength(1)
  })

  it("does not repeat an alert the user already has", async () => {
    hold("AAPL")
    quotes.AAPL = { price: 180, changePercent: -3.4 }

    await checkForAlerts()
    const second = await checkForAlerts()

    expect(second.newAlerts).toEqual([])
    expect(getAlerts()).toHaveLength(1)
  })

  it("adds high-impact news about a holding", async () => {
    hold("AAPL")
    holdingNews.mockResolvedValue([newsAlert("news-1", "AAPL")])

    const { newAlerts } = await checkForAlerts()

    expect(newAlerts[0]).toMatchObject({ id: "news-1", kind: "news", symbol: "AAPL", title: "AAPL: AAPL faces lawsuit" })
    expect(holdingNews).toHaveBeenCalledWith(["AAPL"], [{ ticker: "AAPL", companyName: "AAPL Corp", percentageOfPortfolio: 0 }])
  })

  it("skips news when the user turned news alerts off", async () => {
    hold("AAPL")
    saveSettings({ ...DEFAULT_SETTINGS, newsAlerts: false })

    await checkForAlerts()

    expect(holdingNews).not.toHaveBeenCalled()
  })

  it("still checks prices when the news service fails", async () => {
    hold("AAPL")
    quotes.AAPL = { price: 180, changePercent: 4.5 }
    holdingNews.mockRejectedValue(new Error("Finnhub down"))

    const { newAlerts } = await checkForAlerts()

    expect(newAlerts.map((a) => a.direction)).toEqual(["up"])
  })

  it("ignores holdings whose quote is unavailable", async () => {
    hold("AAPL", "GONE")
    quotes.AAPL = { price: 180, changePercent: 0 }

    expect((await checkForAlerts()).moves.map((m) => m.symbol)).toEqual(["AAPL"])
  })

  it("keeps at most 100 alerts, newest first", async () => {
    const old = Array.from({ length: 100 }, (_, i) => ({
      id: `old-${i}`,
      kind: "move",
      symbol: "X",
      title: "old",
      message: "",
      createdAt: new Date(2020, 0, 1, 0, i).toISOString(),
      read: true,
    }))
    localStorage.setItem("finai.holdingAlerts.v1", JSON.stringify(old))
    hold("AAPL")
    quotes.AAPL = { price: 180, changePercent: -9 }

    await checkForAlerts()

    const alerts = getAlerts()
    expect(alerts).toHaveLength(100)
    expect(alerts[0].symbol).toBe("AAPL")
  })

  it("lets the rest of the app know alerts changed", async () => {
    hold("AAPL")
    quotes.AAPL = { price: 180, changePercent: -3 }
    const listener = vi.fn()
    window.addEventListener(ALERTS_EVENT, listener)

    await checkForAlerts()

    window.removeEventListener(ALERTS_EVENT, listener)
    expect(listener).toHaveBeenCalled()
  })
})

describe("desktop notifications", () => {
  function fakeNotifications(permission: NotificationPermission) {
    const shown: string[] = []
    class FakeNotification {
      static permission = permission
      onclick: (() => void) | null = null
      constructor(title: string) {
        shown.push(title)
      }
    }
    vi.stubGlobal("Notification", FakeNotification)
    return shown
  }

  it("shows a notification for each new alert when allowed", async () => {
    const shown = fakeNotifications("granted")
    hold("AAPL")
    quotes.AAPL = { price: 180, changePercent: -3 }

    await checkForAlerts()

    expect(shown).toEqual(["AAPL is down 3.00% today"])
  })

  it("stays quiet without permission or when turned off", async () => {
    const shown = fakeNotifications("denied")
    hold("AAPL")
    quotes.AAPL = { price: 180, changePercent: -3 }
    await checkForAlerts()

    clearAlerts()
    fakeNotifications("granted")
    saveSettings({ ...DEFAULT_SETTINGS, browserNotifications: false })
    await checkForAlerts()

    expect(shown).toEqual([])
  })

  it("never notifies twice for an alert the user already cleared", async () => {
    const shown = fakeNotifications("granted")
    hold("AAPL")
    quotes.AAPL = { price: 180, changePercent: -3 }

    await checkForAlerts()
    clearAlerts()
    await checkForAlerts()

    expect(shown).toHaveLength(1)
    expect(getAlerts()).toHaveLength(1)
  })
})

describe("read state", () => {
  beforeEach(async () => {
    hold("AAPL", "TSLA")
    quotes.AAPL = { price: 180, changePercent: -3 }
    quotes.TSLA = { price: 250, changePercent: 5 }
    await checkForAlerts()
  })

  it("marks one alert as read", () => {
    const [first] = getAlerts()
    markRead(first.id)

    expect(getAlerts().map((a) => a.read)).toEqual([true, false])
  })

  it("marks every alert as read, and clears them", () => {
    markAllRead()
    expect(getAlerts().every((a) => a.read)).toBe(true)

    clearAlerts()
    expect(getAlerts()).toEqual([])
  })
})
