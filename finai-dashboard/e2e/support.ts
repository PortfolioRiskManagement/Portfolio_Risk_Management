// Purpose: Shared helpers for the Playwright browser tests: a local sign-in, a sample portfolio, and screenshots.
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { test as base, expect, type Page } from "@playwright/test"

const here = path.dirname(fileURLToPath(import.meta.url))

/**
 * Supabase keeps the session in localStorage under sb-<project>-auth-token. We write a session there
 * directly so tests never create, sign into, or change a real Supabase account. Network calls to
 * Supabase are blocked in signIn(), so the fake token is never sent anywhere.
 */
function supabaseStorageKey() {
  const envFile = path.resolve(here, "../.env")
  const url = fs.existsSync(envFile) ? /VITE_SUPABASE_URL=(\S+)/.exec(fs.readFileSync(envFile, "utf8"))?.[1] : undefined
  if (!url) throw new Error("Browser tests need finai-dashboard/.env with VITE_SUPABASE_URL (see tests/README.md).")
  return `sb-${new URL(url).hostname.split(".")[0]}-auth-token`
}

export const DEMO_USER = { name: "Alex Morgan", email: "alex.demo@finai.app" }

const fakeSession = {
  access_token: "local-e2e-access-token",
  refresh_token: "local-e2e-refresh-token",
  token_type: "bearer",
  expires_in: 3600,
  expires_at: 4102444800, // 2100-01-01, so the client never tries to refresh it
  user: {
    id: "00000000-0000-4000-8000-00000000e2e0",
    aud: "authenticated",
    role: "authenticated",
    email: DEMO_USER.email,
    user_metadata: { full_name: DEMO_USER.name },
    app_metadata: { provider: "email" },
    created_at: "2026-01-01T00:00:00Z",
  },
}

/** A realistic mixed portfolio across TFSA, RRSP and a personal account. */
export const DEMO_HOLDINGS = [
  { id: "demo-1", symbol: "AAPL", name: "Apple Inc.", quantity: 25, entry: 175, account: "TFSA", platform: "Wealthsimple", type: "stock" },
  { id: "demo-2", symbol: "MSFT", name: "Microsoft Corporation", quantity: 12, entry: 390, account: "TFSA", platform: "Wealthsimple", type: "stock" },
  { id: "demo-3", symbol: "NVDA", name: "NVIDIA Corporation", quantity: 30, entry: 120, account: "PERSONAL", platform: "Questrade", type: "stock" },
  { id: "demo-4", symbol: "SPY", name: "SPDR S&P 500 ETF", quantity: 15, entry: 520, account: "RRSP", platform: "Questrade", type: "etf" },
  { id: "demo-5", symbol: "BND", name: "Vanguard Total Bond Market ETF", quantity: 40, entry: 72, account: "RRSP", platform: "Questrade", type: "bond" },
  { id: "demo-6", symbol: "BTC", name: "Bitcoin", quantity: 0.08, entry: 62000, account: "PERSONAL", platform: "Coinbase", type: "crypto" },
]

export const DEMO_PROFILE = {
  age: 27,
  annualIncome: 85000,
  province: "ON",
  riskTolerance: "moderate",
  investingExperience: "intermediate",
  monthlyContributionBudget: 800,
  hasHomePurchaseGoal: true,
  targetRetirementAge: 62,
  timeHorizon: "long",
  investmentGoal: "growth",
}

type SignInOptions = { holdings?: unknown[]; profile?: object; theme?: "light" | "dark" }

/** Sign in locally (no Supabase account involved) and optionally start with a portfolio. */
export async function signIn(page: Page, { holdings = [], profile, theme = "light" }: SignInOptions = {}) {
  await blockSupabase(page)
  const key = supabaseStorageKey()
  await page.addInitScript(
    ({ key, session, holdings, profile, theme }) => {
      // Only seed on the first page load, so changes made during a test survive navigation.
      if (sessionStorage.getItem("e2e-seeded")) return
      sessionStorage.setItem("e2e-seeded", "1")
      localStorage.clear()
      localStorage.setItem(key, JSON.stringify(session))
      localStorage.setItem("finai_holdings_v1", JSON.stringify(holdings))
      if (profile) localStorage.setItem("finai_profile_v1", JSON.stringify(profile))
      localStorage.setItem("finai_theme_v1", theme)
    },
    { key, session: fakeSession, holdings, profile, theme },
  )
}

/** Answer every Supabase request locally so tests never reach the real project. */
export async function blockSupabase(page: Page) {
  await page.route(/\.supabase\.co\//, (route) => {
    const url = route.request().url()
    if (url.includes("/logout")) return route.fulfill({ status: 204, body: "" })
    if (url.includes("/token")) {
      return route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({ error: "invalid_grant", error_description: "Invalid login credentials", code: "invalid_credentials" }),
      })
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: "{}" })
  })
}

/** Collects uncaught page errors and console errors so a test can assert the page ran cleanly. */
export function watchErrors(page: Page) {
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`))
  page.on("console", async (message) => {
    if (message.type() !== "error") return
    const text = message.text()
    // A browser logs failed network requests (e.g. SnapTrade without credentials, rate-limited news) as console errors.
    if (/Failed to load resource|net::ERR_|status of (4|5)\d\d/.test(text)) return
    // React formats its warnings with %s placeholders; include the arguments so the report names the culprit.
    const args = await Promise.all(message.args().map((arg) => arg.jsonValue().catch(() => "")))
    errors.push(`console: ${text} ${JSON.stringify(args.slice(1)).slice(0, 300)}`)
  })
  return errors
}

const SCREENSHOT_DIR = path.resolve(here, "../../docs/qa/screenshots")

/**
 * Every test automatically fails at the end if the page logged an error (see `errors`).
 * `shot(name)` saves a full-page screenshot to docs/qa/screenshots/<project>/<name>.jpg.
 */
export const test = base.extend<{ errors: string[]; shot: (name: string) => Promise<void> }>({
  // Automatic: every test checks for page errors without asking for it
  errors: [
    async ({ page }, provide) => {
      const errors = watchErrors(page)
      await provide(errors)
      expect(errors, "the page logged errors").toEqual([])
    },
    { auto: true },
  ],
  shot: async ({ page }, provide, testInfo) => {
    await provide(async (name: string) => {
      await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {})
      await page.evaluate(() => document.fonts?.ready)
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, testInfo.project.name, `${name}.jpg`),
        type: "jpeg",
        quality: 80,
        fullPage: true,
        animations: "disabled",
      })
    })
  },
})

export { expect }

export async function expectTitle(page: Page, title: string | RegExp) {
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible()
}
