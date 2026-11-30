// Purpose: Browser tests for the signed-in app against the real Flask back end and live market data.
import { DEMO_HOLDINGS, DEMO_PROFILE, expect, expectTitle, signIn, test } from "./support"

const money = /\$[\d,]+/

test.describe("with a sample portfolio", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page, { holdings: DEMO_HOLDINGS, profile: DEMO_PROFILE })
  })

  test("dashboard summarises the portfolio with live prices", async ({ page, shot }) => {
    await page.goto("/dashboard")

    await expect(page.getByRole("heading", { name: /^Good (morning|afternoon|evening), Alex$/ })).toBeVisible()
    await expect(page.getByText("Tracking 6 holdings across 3 platforms")).toBeVisible()
    for (const label of ["Total value", "Risk score", "Diversification", "Total assets"]) {
      await expect(page.getByText(label, { exact: true }).first()).toBeVisible()
    }
    for (const holding of DEMO_HOLDINGS) {
      await expect(page.getByRole("link", { name: new RegExp(`^${holding.symbol} `) })).toBeVisible()
    }
    // Asset-type legend uses proper labels for every type (bonds used to show as "bond")
    await expect(page.getByText(/^Bonds \d+%$/)).toBeVisible()
    // The performance chart loads real price history
    await expect(page.getByText("Your current holdings at past prices")).toBeVisible()
    await shot("10-dashboard")
  })

  test("sidebar reaches every section", async ({ page, shot }) => {
    const sections: [string, string, string][] = [
      ["Portfolio", "Portfolio", "11-portfolio"],
      ["Assets", "Assets", "12-assets"],
      ["AI Advisor", "AI Advisor", "13-advisor"],
      ["Scenario Lab", "Scenario Lab", "14-scenario-lab"],
      ["News & Impact", "News & Impact", "15-news"],
      ["Alerts", "Alerts", "16-alerts"],
      ["Credit Cards", "Credit Card Assistant", "17-credit-cards"],
      ["Connections", "Connections", "18-connections"],
      ["Settings", "Settings", "19-settings"],
      ["Dashboard", "Dashboard", "10-dashboard-again"],
    ]
    await page.goto("/dashboard")

    for (const [link, title, name] of sections) {
      // "Alerts" also announces its unread count, e.g. "Alerts 5 unread alerts"
      await page.getByRole("navigation").getByRole("link", { name: new RegExp(`^${link}( \\d+ unread alerts)?$`) }).click()
      await expectTitle(page, title)
      if (name !== "10-dashboard-again") await shot(name)
      // The credit card questionnaire is full screen, with its own Back button instead of the sidebar
      if (title === "Credit Card Assistant") {
        await page.getByRole("button", { name: "Go back" }).click()
        await expect(page.getByRole("navigation")).toBeVisible()
      }
    }
  })

  test("portfolio groups holdings into TFSA, RRSP and personal accounts", async ({ page }) => {
    await page.goto("/portfolio")

    for (const account of ["Tax-Free Savings Account", "Registered Retirement Savings Plan", "Personal Investment Account"]) {
      await expect(page.getByRole("heading", { name: account })).toBeVisible()
    }
    await expect(page.getByRole("heading", { name: "Your investor profile" })).toBeVisible()
  })

  test("assets can be searched, opened, and charted", async ({ page, shot }) => {
    await page.goto("/assets")
    await page.getByPlaceholder("Search assets, symbol or name").fill("nvidia")

    await expect(page.getByRole("button", { name: /^NVDA/ })).toBeVisible()
    await expect(page.getByRole("button", { name: /^AAPL/ })).toHaveCount(0)

    await page.getByRole("button", { name: /^NVDA/ }).click()
    await expectTitle(page, "NVDA Details")
    for (const range of ["7D", "30D", "90D", "1Y", "5Y"]) {
      await expect(page.getByRole("button", { name: range })).toBeVisible()
    }
    await page.getByRole("button", { name: "1Y" }).click()
    await expect(page.getByText(money).first()).toBeVisible()
    await shot("20-asset-details")
  })

  test("assets can be filtered by type, including bonds and crypto", async ({ page }) => {
    await page.goto("/assets")
    const typeFilter = page.locator("select").filter({ hasText: "All Types" })

    await typeFilter.selectOption({ label: "Bond" })
    await expect(page.getByRole("button", { name: /^BND/ })).toBeVisible()
    await expect(page.getByRole("button", { name: /^(AAPL|BTC|SPY)/ })).toHaveCount(0)

    await typeFilter.selectOption({ label: "Crypto" })
    await expect(page.getByRole("button", { name: /^BTC/ })).toBeVisible()
    await expect(page.getByRole("button", { name: /^BND/ })).toHaveCount(0)
  })

  test("moving a holding to another account is saved", async ({ page }) => {
    await page.goto("/assets/demo-1")
    await page.getByLabel("Account").selectOption("RRSP")

    await page.reload()
    await expect(page.getByLabel("Account")).toHaveValue("RRSP")
  })

  test("AI Advisor analyses the portfolio with real market history", async ({ page, shot }) => {
    await page.goto("/advisor")

    await expect(page.getByRole("heading", { name: "Portfolio analysis" })).toBeVisible()
    await expect(page.getByText(/6 holdings · \$[\d,]+ analyzed with real market history/)).toBeVisible({ timeout: 60_000 })
    for (const label of ["Risk level", "Annual return", "Worst drop", "Sharpe ratio"]) {
      await expect(page.getByText(label, { exact: true })).toBeVisible()
    }
    await shot("21-advisor-overview")

    for (const [tab, name] of [["Risk details", "22-advisor-risk"], ["AI patterns", "23-advisor-patterns"], ["What-if", "24-advisor-what-if"]]) {
      await page.getByRole("button", { name: tab, exact: true }).click()
      await shot(name)
    }

    const comfort = page.getByRole("group", { name: "Risk comfort" })
    await expect(comfort.getByRole("button", { name: "Balanced" })).toHaveAttribute("aria-pressed", "true")
    await comfort.getByRole("button", { name: "Conservative" }).click()
    await expect(comfort.getByRole("button", { name: "Conservative" })).toHaveAttribute("aria-pressed", "true")
    await expect(comfort.getByRole("button", { name: "Balanced" })).toHaveAttribute("aria-pressed", "false")
  })

  test("Scenario Lab replays the 2008 crisis on the portfolio", async ({ page, shot }) => {
    await page.goto("/scenario")
    await expect(page.getByRole("heading", { name: "How Scenario Lab Works" })).toBeVisible()
    await page.getByRole("button", { name: "Proceed" }).click()
    await shot("25-scenario-picker")

    await page.getByRole("button", { name: /2008 Financial Crisis/ }).click()
    await expect(page.getByText("Simulating...")).toBeVisible({ timeout: 60_000 })
    await expect(page.getByRole("button", { name: "See Key Insights & Report" })).toBeVisible({ timeout: 60_000 })
    await shot("26-scenario-replay")

    await page.getByRole("button", { name: "See Key Insights & Report" }).click()
    await expect(page.getByText("Asset Performance Breakdown")).toBeVisible()
    for (const label of ["Total Return", "Max Drawdown", "Recovery Time"]) {
      await expect(page.getByText(label).first()).toBeVisible()
    }
    for (const holding of DEMO_HOLDINGS) {
      await expect(page.getByText(holding.symbol, { exact: true }).first()).toBeVisible()
    }
    await shot("27-scenario-report")
  })

  test("Credit Card Assistant recommends cards after a short questionnaire", async ({ page, shot }) => {
    await page.goto("/creditcard")
    await expect(page.getByRole("heading", { name: "Employment status" })).toBeVisible()

    await page.getByRole("button", { name: "Student" }).click()
    await page.getByRole("button", { name: /Next/ }).click()
    await expect(page.getByRole("heading", { name: "Annual income" })).toBeVisible()
    await page.getByRole("button", { name: "Under $30,000" }).click()
    await page.getByRole("button", { name: /Next/ }).click()
    await page.getByRole("button", { name: "Skip All Questions" }).click()

    await expect(page.getByRole("heading", { name: "Your Recommendations" })).toBeVisible()
    await expect(page.getByRole("heading", { name: "American Express" }).first()).toBeVisible()
    await shot("28-credit-card-results")
  })

  test("alert settings can be changed and are kept", async ({ page }) => {
    await page.goto("/alerts")
    await page.getByRole("button", { name: "5%+" }).click()

    await page.reload()
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("finai.alertSettings.v1") ?? "{}"))
    expect(saved.threshold).toBe(5)
  })

  test("dark mode applies everywhere and is remembered", async ({ page, shot }) => {
    await page.goto("/settings")
    await page.getByRole("button", { name: "Dark mode", exact: true }).click()
    await expect(page.locator("html")).toHaveClass(/dark/)

    await page.goto("/dashboard")
    await expect(page.locator("html")).toHaveClass(/dark/)
    await expect(page.getByText("Tracking 6 holdings across 3 platforms")).toBeVisible()
    await shot("30-dashboard-dark")

    await page.goto("/scenario")
    await shot("31-scenario-dark")
  })

  test("signing out ends the session", async ({ page }) => {
    await page.goto("/settings")
    await page.getByRole("button", { name: "Sign out" }).click()

    await expect(page).not.toHaveURL(/\/settings$/)
    await page.goto("/dashboard")
    await expect(page).toHaveURL(/\/login$/)
  })
})

test.describe("a brand-new user", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page)
  })

  test("is invited to add a first holding", async ({ page, shot }) => {
    await page.goto("/dashboard")

    await expect(page.getByRole("link", { name: /add/i }).first()).toBeVisible()
    await expect(page.getByText("Total value", { exact: true })).toHaveCount(0)
    await shot("40-empty-dashboard")
  })

  test("adds a holding by searching for it, and sees it everywhere", async ({ page, shot }) => {
    await page.goto("/portfolio/add")
    await page.getByLabel("Stock").fill("Shopify")
    await page.getByRole("button", { name: /^SHOP Shopify/ }).click()
    await page.getByLabel(/Entry Price/).fill("95")
    await page.getByLabel("Account").selectOption("TFSA")
    await page.getByLabel("Platform").selectOption("Wealthsimple")
    await page.getByLabel("Quantity").fill("10")
    await expect(page.getByText("Total cost: $950")).toBeVisible()
    await shot("41-add-holding")
    await page.getByRole("button", { name: "Add", exact: true }).click()

    await expect(page).toHaveURL(/\/assets$/)
    await expect(page.getByRole("button", { name: /^SHOP/ })).toBeVisible()

    await page.goto("/dashboard")
    await expect(page.getByText("Tracking 1 holdings across 1 platform")).toBeVisible()
    await page.reload()
    await expect(page.getByRole("link", { name: /^SHOP / })).toBeVisible()
  })

  test("the quantity can be cleared and retyped (it used to become 010)", async ({ page }) => {
    await page.goto("/portfolio/add")
    const quantity = page.getByLabel("Quantity")
    await expect(quantity).toHaveValue("1")

    await quantity.fill("")
    await expect(quantity).toHaveValue("")
    await quantity.pressSequentially("10")

    await expect(quantity).toHaveValue("10")
  })

  test("adding the same stock twice merges it into one position", async ({ page }) => {
    for (const [qty, price] of [["10", "100"], ["10", "200"]]) {
      await page.goto("/portfolio/add")
      await page.getByLabel("Stock").fill("AAPL")
      await page.getByRole("button", { name: /^AAPL Apple/ }).click()
      await page.getByLabel(/Entry Price/).fill(price)
      await page.getByLabel("Quantity").fill(qty)
      await page.getByRole("button", { name: "Add", exact: true }).click()
      await expect(page).toHaveURL(/\/assets$/)
    }

    await expect(page.getByRole("button", { name: /^AAPL/ })).toHaveCount(1)
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("finai_holdings_v1") ?? "[]"))
    expect(saved).toEqual([expect.objectContaining({ symbol: "AAPL", quantity: 20, entry: 150 })])
  })

  test("removing a holding asks first, then removes it", async ({ page }) => {
    await page.goto("/portfolio/add")
    await page.getByLabel("Stock").fill("MSFT")
    await page.getByRole("button", { name: /^MSFT Microsoft/ }).click()
    await page.getByLabel(/Entry Price/).fill("400")
    await page.getByLabel("Quantity").fill("2")
    await page.getByRole("button", { name: "Add", exact: true }).click()
    await page.getByRole("button", { name: /^MSFT/ }).click()

    page.once("dialog", (dialog) => dialog.dismiss())
    await page.getByRole("button", { name: "Remove" }).click()
    await expectTitle(page, "MSFT Details")

    page.once("dialog", (dialog) => dialog.accept())
    await page.getByRole("button", { name: "Remove" }).click()
    await expect(page.getByRole("button", { name: /^MSFT/ })).toHaveCount(0)
  })
})
