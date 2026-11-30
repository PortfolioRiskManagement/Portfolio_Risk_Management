// Purpose: Phone-size browser tests: every main page fits the screen without sideways scrolling, and the menu works.
import { DEMO_HOLDINGS, DEMO_PROFILE, blockSupabase, expect, expectTitle, signIn, test } from "./support"
import type { Page } from "@playwright/test"

async function expectNoSidewaysScroll(page: Page, where: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow, `${where} is wider than the phone screen by ${overflow}px`).toBeLessThanOrEqual(1)
}

test.describe("before signing in", () => {
  test.beforeEach(async ({ page }) => {
    await blockSupabase(page)
  })

  for (const [path, name] of [["/", "50-phone-landing"], ["/login", "51-phone-login"], ["/signup", "52-phone-signup"]]) {
    test(`${path} fits a phone screen`, async ({ page, shot }) => {
      await page.goto(path)
      await page.waitForLoadState("networkidle")
      await expectNoSidewaysScroll(page, path)
      await shot(name)
    })
  }
})

test.describe("signed in", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page, { holdings: DEMO_HOLDINGS, profile: DEMO_PROFILE })
  })

  const pages: [string, string, string][] = [
    ["/dashboard", "Dashboard", "53-phone-dashboard"],
    ["/portfolio", "Portfolio", "54-phone-portfolio"],
    ["/assets", "Assets", "55-phone-assets"],
    ["/advisor", "AI Advisor", "56-phone-advisor"],
    ["/scenario", "Scenario Lab", "57-phone-scenario"],
    ["/news", "News & Impact", "58-phone-news"],
    ["/alerts", "Alerts", "59-phone-alerts"],
    ["/settings", "Settings", "60-phone-settings"],
  ]

  for (const [path, title, name] of pages) {
    test(`${title} fits a phone screen`, async ({ page, shot }) => {
      await page.goto(path)
      await expectTitle(page, title)
      await page.waitForLoadState("networkidle")
      await expectNoSidewaysScroll(page, title)
      await shot(name)
    })
  }

  test("the menu button opens navigation and closes after choosing a page", async ({ page, shot }) => {
    await page.goto("/dashboard")
    const nav = page.getByRole("navigation")
    await expect(nav).not.toBeInViewport()

    await page.getByRole("button", { name: "Open menu" }).click()
    await expect(nav).toBeInViewport()
    await shot("61-phone-menu")

    await nav.getByRole("link", { name: "Assets", exact: true }).click()
    await expectTitle(page, "Assets")
    await expect(nav).not.toBeInViewport()
  })
})
