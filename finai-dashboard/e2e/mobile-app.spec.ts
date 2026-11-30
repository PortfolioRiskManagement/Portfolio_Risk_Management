// Purpose: Browser tests for the Expo mobile app (finai-mobile) running on the web at http://localhost:8081.
// Start it first with `cd finai-mobile && npx expo start --web --port 8081`; these tests skip when it is not running.
import { DEMO_USER, blockSupabase, expect, signIn, test } from "./support"

const MOBILE_URL = "http://localhost:8081"

// The mobile app saves manually entered holdings on the device under this key.
const MOBILE_HOLDINGS = [
  { id: "m1", symbol: "AAPL", name: "Apple Inc.", quantity: 25, entry: 175, platform: "Wealthsimple", type: "stock", source: "manual" },
  { id: "m2", symbol: "MSFT", name: "Microsoft Corporation", quantity: 12, entry: 390, platform: "Wealthsimple", type: "stock", source: "manual" },
  { id: "m3", symbol: "SPY", name: "SPDR S&P 500 ETF", quantity: 15, entry: 520, platform: "Questrade", type: "etf", source: "manual" },
  { id: "m4", symbol: "BTC", name: "Bitcoin", quantity: 0.08, entry: 62000, platform: "Coinbase", type: "crypto", source: "manual" },
]

test.beforeAll(async ({ request }) => {
  const running = await request.get(MOBILE_URL).then((r) => r.ok()).catch(() => false)
  test.skip(!running, "Mobile app is not running on :8081 (npx expo start --web --port 8081)")
})

test("welcome screen introduces the app", async ({ page, shot }) => {
  await blockSupabase(page)
  await page.goto(MOBILE_URL)

  await expect(page.getByText("Portfolio risk, explained in plain language")).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText("Create free account")).toBeVisible()
  await shot("70-mobile-welcome")

  await page.getByText("Log in", { exact: true }).click()
  await expect(page.getByText("Forgot password?")).toBeVisible()
  await shot("71-mobile-login")
})

test("signed in, the home tab shows the portfolio with live prices", async ({ page, shot }) => {
  await signIn(page)
  await page.addInitScript((holdings) => {
    localStorage.setItem("finai_manual_holdings_v2", JSON.stringify(holdings))
  }, MOBILE_HOLDINGS)
  await page.goto(MOBILE_URL)

  await expect(page.getByText(DEMO_USER.name.split(" ")[0], { exact: false }).first()).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText("AAPL").first()).toBeVisible()
  await page.waitForLoadState("networkidle")
  await shot("72-mobile-home")

  for (const [tab, name] of [["Portfolio", "73-mobile-portfolio"], ["Holdings", "74-mobile-holdings"], ["Settings", "75-mobile-settings"]]) {
    await page.getByRole("tab", { name: new RegExp(tab, "i") }).first().click()
    await page.waitForLoadState("networkidle")
    await shot(name)
  }
})
