// Purpose: Every button and link on every page has a name a screen reader can announce.
import { DEMO_HOLDINGS, DEMO_PROFILE, blockSupabase, expect, signIn, test } from "./support"
import type { Page } from "@playwright/test"

/** Buttons and links with no text, no aria-label and no title: a screen reader just says "button". */
async function unnamedControls(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll("button, a[href], [role=button]")]
      .filter((el) => (el as HTMLElement).offsetParent !== null)
      .filter((el) => {
        const text = (el as HTMLElement).innerText?.trim()
        const label = el.getAttribute("aria-label") || el.getAttribute("title") || el.getAttribute("aria-labelledby")
        const imgAlt = [...el.querySelectorAll("img[alt]")].some((img) => img.getAttribute("alt")?.trim())
        return !text && !label && !imgAlt
      })
      .map((el) => el.outerHTML.slice(0, 160)),
  )
}

test("public pages have no unnamed buttons or links", async ({ page }) => {
  await blockSupabase(page)
  for (const path of ["/", "/login", "/signup"]) {
    await page.goto(path)
    await page.waitForLoadState("networkidle")
    expect(await unnamedControls(page), path).toEqual([])
  }
})

test("signed-in pages have no unnamed buttons or links", async ({ page }) => {
  await signIn(page, { holdings: DEMO_HOLDINGS, profile: DEMO_PROFILE })
  for (const path of ["/dashboard", "/portfolio", "/assets", "/assets/demo-1", "/portfolio/add", "/advisor", "/news", "/alerts", "/creditcard", "/connections", "/settings", "/scenario"]) {
    await page.goto(path)
    await page.waitForLoadState("networkidle")
    expect(await unnamedControls(page), path).toEqual([])
  }
})

test("the Scenario Lab report can be closed by name", async ({ page }) => {
  await signIn(page, { holdings: DEMO_HOLDINGS })
  await page.goto("/scenario")
  await page.getByRole("button", { name: "Proceed" }).click()
  await page.getByRole("button", { name: /COVID-19 Crash/ }).click()
  await page.getByRole("button", { name: "See Key Insights & Report" }).click({ timeout: 90_000 })

  expect(await unnamedControls(page)).toEqual([])
  await page.getByRole("button", { name: "Close report" }).click()
  await expect(page.getByText("Asset Performance Breakdown")).toHaveCount(0)
})
