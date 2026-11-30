// @vitest-environment jsdom
// Purpose: Verify logging in, signing up and password reset, including validation and friendly error messages.
import { act, fireEvent, render, screen } from "@testing-library/react"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const auth = vi.hoisted(() => ({ user: null as null | { id: string }, isLoading: false }))
const supa = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  resetPasswordForEmail: vi.fn(),
}))

vi.mock("../../../contexts/AuthContext", () => ({ useAuth: () => auth }))
vi.mock("../../../services/supabaseClient", () => ({ supabase: { auth: supa }, isSupabaseConfigured: true }))

import AuthPage from "./AuthPage"
import { friendlyAuthError } from "../components/AuthFormParts"

function renderAuth(mode: "login" | "signup", from?: string) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: `/${mode}`, state: from ? { from } : null }]}>
      <Routes>
        <Route path="/login" element={<AuthPage initialMode="login" />} />
        <Route path="/signup" element={<AuthPage initialMode="signup" />} />
        <Route path="/dashboard" element={<h1>Dashboard page</h1>} />
        <Route path="/scenario" element={<h1>Scenario page</h1>} />
      </Routes>
    </MemoryRouter>,
  )
}

const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const submit = async (name: RegExp) => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }))
  })
}

beforeEach(() => {
  auth.user = null
  auth.isLoading = false
  supa.signInWithPassword.mockReset().mockResolvedValue({ error: null })
  supa.signUp.mockReset().mockResolvedValue({ data: { session: null }, error: null })
  supa.resetPasswordForEmail.mockReset().mockResolvedValue({ error: null })
})

afterEach(() => vi.restoreAllMocks())

describe("log in", () => {
  it("keeps the button disabled until email and password are filled in", () => {
    renderAuth("login")
    const button = screen.getByRole("button", { name: /^log in$/i }) as HTMLButtonElement

    expect(button.disabled).toBe(true)
    type(/email/i, "me@test.com")
    expect(button.disabled).toBe(true)
    type(/^password/i, "hunter22")
    expect(button.disabled).toBe(false)
  })

  it("logs in with a trimmed email and goes to the dashboard", async () => {
    renderAuth("login")
    type(/email/i, "  me@test.com ")
    type(/^password/i, "hunter22")

    await submit(/^log in$/i)

    expect(supa.signInWithPassword).toHaveBeenCalledWith({ email: "me@test.com", password: "hunter22" })
    expect(await screen.findByText("Dashboard page")).toBeTruthy()
  })

  it("returns to the page the user originally asked for", async () => {
    renderAuth("login", "/scenario")
    type(/email/i, "me@test.com")
    type(/^password/i, "hunter22")

    await submit(/^log in$/i)

    expect(await screen.findByText("Scenario page")).toBeTruthy()
  })

  it("shows a friendly message for a wrong password", async () => {
    supa.signInWithPassword.mockResolvedValue({ error: new Error("Invalid login credentials") })
    renderAuth("login")
    type(/email/i, "me@test.com")
    type(/^password/i, "wrong-pass")

    await submit(/^log in$/i)

    expect(screen.getByText("Incorrect email or password.")).toBeTruthy()
  })

  it("skips the form when the user is already signed in", async () => {
    auth.user = { id: "u1" }
    renderAuth("login")

    expect(await screen.findByText("Dashboard page")).toBeTruthy()
  })
})

describe("sign up", () => {
  function fillSignup(password = "longenough") {
    type(/full name/i, " Ada Lovelace ")
    type(/email/i, "ada@test.com")
    type(/^password/i, password)
  }

  it("rejects passwords shorter than 8 characters without contacting the server", async () => {
    renderAuth("signup")
    fillSignup("short")

    await submit(/create account/i)

    expect(screen.getByText("Password must be at least 8 characters.")).toBeTruthy()
    expect(supa.signUp).not.toHaveBeenCalled()
  })

  it("asks the user to confirm their email when the server requires it", async () => {
    renderAuth("signup")
    fillSignup()

    await submit(/create account/i)

    expect(supa.signUp).toHaveBeenCalledWith(
      expect.objectContaining({ email: "ada@test.com", password: "longenough", options: expect.objectContaining({ data: { full_name: "Ada Lovelace" } }) }),
    )
    expect(screen.getByRole("heading", { name: "Check your email" })).toBeTruthy()
    expect(screen.getByText("ada@test.com")).toBeTruthy()
  })

  it("goes straight to the dashboard when no confirmation is needed", async () => {
    supa.signUp.mockResolvedValue({ data: { session: { access_token: "t" } }, error: null })
    renderAuth("signup")
    fillSignup()

    await submit(/create account/i)

    expect(await screen.findByText("Dashboard page")).toBeTruthy()
  })

  it("explains that the email is already registered", async () => {
    supa.signUp.mockResolvedValue({ data: {}, error: new Error("User already registered") })
    renderAuth("signup")
    fillSignup()

    await submit(/create account/i)

    expect(screen.getByText("An account with this email already exists. Try logging in.")).toBeTruthy()
  })

  it("switches between sign up and log in", async () => {
    renderAuth("signup")

    await submit(/^log in$/i)
    expect(screen.getByRole("heading", { name: "Welcome back" })).toBeTruthy()

    await submit(/create an account/i)
    expect(screen.getByRole("heading", { name: "Create your account" })).toBeTruthy()
  })
})

describe("forgot password", () => {
  it("sends a reset link and confirms without revealing whether the account exists", async () => {
    renderAuth("login")
    await submit(/forgot password/i)
    expect(screen.getByRole("heading", { name: "Reset your password" })).toBeTruthy()
    expect(screen.queryByLabelText(/^password/i)).toBeNull()

    type(/email/i, "me@test.com")
    await submit(/send reset link/i)

    expect(supa.resetPasswordForEmail).toHaveBeenCalledWith("me@test.com", expect.objectContaining({ redirectTo: expect.stringMatching(/\/reset-password$/) }))
    expect(screen.getByText("If an account exists for me@test.com, a reset link is on its way.")).toBeTruthy()
  })
})

describe("friendlyAuthError", () => {
  it.each([
    ["Invalid login credentials", "Incorrect email or password."],
    ["Email not confirmed", "Please confirm your email first. Check your inbox for the link."],
    ["User already registered", "An account with this email already exists. Try logging in."],
    ["Email rate limit exceeded", "Too many attempts. Please wait a minute and try again."],
    ["Unable to validate email address: invalid format", "Please enter a valid email address."],
    ["Failed to fetch", "Can't reach the server. Check your connection and try again."],
    ["Something odd", "Something odd"],
  ])("%s", (raw, friendly) => {
    expect(friendlyAuthError(new Error(raw))).toBe(friendly)
  })

  it("handles non-Error values and empty messages", () => {
    expect(friendlyAuthError("plain string")).toBe("plain string")
    expect(friendlyAuthError(new Error(""))).toBe("Something went wrong. Please try again.")
  })
})
