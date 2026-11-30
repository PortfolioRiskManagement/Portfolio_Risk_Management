// Purpose: Browser tests for the pages a visitor sees before signing in: landing, log in, sign up, password reset.
import { blockSupabase, expect, expectTitle, test } from "./support"

test.beforeEach(async ({ page }) => {
  await blockSupabase(page)
})

test("landing page explains the product and links to sign up", async ({ page, shot }) => {
  await page.goto("/")

  await expect(page.getByText(/Everything you need to understand your risk/i)).toBeVisible()
  await expect(page.getByText(/From sign-up to insight in three steps/i)).toBeVisible()
  await shot("01-landing")

  await page.getByRole("link", { name: /get started|create (an |your )?account|sign up/i }).first().click()
  await expect(page).toHaveURL(/\/signup$/)
  await expectTitle(page, "Create your account")
})

test("log in rejects a wrong password with a clear message", async ({ page, shot }) => {
  await page.goto("/login")
  await expectTitle(page, "Welcome back")
  await shot("02-login")

  await page.getByLabel("Email").fill("someone@example.com")
  await page.getByLabel("Password", { exact: true }).fill("not-the-password")
  await page.getByRole("button", { name: "Log in" }).click()

  await expect(page.getByText("Incorrect email or password.")).toBeVisible()
  await expect(page).toHaveURL(/\/login$/)
})

test("sign up checks the password length before contacting the server", async ({ page, shot }) => {
  let signupCalls = 0
  page.on("request", (request) => {
    if (request.url().includes("/auth/v1/signup")) signupCalls++
  })
  await page.goto("/signup")

  await page.getByLabel("Full name").fill("Alex Morgan")
  await page.getByLabel("Email").fill("alex@example.com")
  await page.getByLabel("Password", { exact: true }).fill("short")
  await shot("03-signup")
  await page.getByRole("button", { name: "Create account" }).click()

  await expect(page.getByText("Password must be at least 8 characters.")).toBeVisible()
  expect(signupCalls).toBe(0)
})

test("the password field can be shown and hidden", async ({ page }) => {
  await page.goto("/login")
  const password = page.getByLabel("Password", { exact: true })
  await password.fill("secret123")

  await page.getByRole("button", { name: "Show password" }).click()
  await expect(password).toHaveAttribute("type", "text")
  await page.getByRole("button", { name: "Hide password" }).click()
  await expect(password).toHaveAttribute("type", "password")
})

test("forgot password sends a reset link without revealing whether the account exists", async ({ page, shot }) => {
  await page.goto("/login")
  await page.getByRole("button", { name: "Forgot password?" }).click()
  await expectTitle(page, "Reset your password")

  await page.getByLabel("Email").fill("someone@example.com")
  await page.getByRole("button", { name: "Send reset link" }).click()

  await expect(page.getByText("If an account exists for someone@example.com, a reset link is on its way.")).toBeVisible()
  await shot("04-forgot-password")
})

test("every signed-in page sends a visitor to log in first", async ({ page }) => {
  for (const path of ["/dashboard", "/portfolio", "/assets", "/advisor", "/scenario", "/news", "/alerts", "/creditcard", "/connections", "/settings"]) {
    await page.goto(path)
    await expect(page, `${path} should require sign-in`).toHaveURL(/\/login$/)
  }
})
