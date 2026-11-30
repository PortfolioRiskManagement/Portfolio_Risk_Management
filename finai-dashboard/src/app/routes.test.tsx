// @vitest-environment jsdom
// Purpose: Render every page of the app, signed in and signed out, and check each one loads without crashing.
import { render, screen, waitFor } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const auth = vi.hoisted(() => ({
  user: null as null | { id: string; email: string; user_metadata: Record<string, string> },
  isLoading: false,
  signOut: vi.fn(),
}))

vi.mock("../contexts/AuthContext", () => ({
  useAuth: () => ({ ...auth, session: null, lastEvent: null }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}))
vi.mock("../services/supabaseClient", () => ({
  isSupabaseConfigured: true,
  supabase: { auth: { signInWithPassword: vi.fn(), signUp: vi.fn(), resetPasswordForEmail: vi.fn(), updateUser: vi.fn() } },
}))

const signedInUser = { id: "user-1", email: "demo@finai.test", user_metadata: { full_name: "Demo Investor" } }

/** Fresh copies of the app's modules for every test, so shared stores (holdings, quotes) start clean. */
async function renderAt(path: string) {
  vi.resetModules()
  const { default: AppRoutes } = await import("./routes")
  const { ThemeProvider } = await import("../hooks/useTheme")
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ThemeProvider>
        <AppRoutes />
      </ThemeProvider>
    </MemoryRouter>,
  )
}

/** The back end is offline in these tests; every request fails the way a stopped server would. */
function backendDown() {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")))
}

function seedHoldings() {
  localStorage.setItem(
    "finai_holdings_v1",
    JSON.stringify([
      { id: "h1", symbol: "AAPL", name: "Apple Inc.", quantity: 10, entry: 180, account: "TFSA", type: "stock" },
      { id: "h2", symbol: "VFV", name: "Vanguard S&P 500", quantity: 20, entry: 110, account: "RRSP", type: "etf" },
    ]),
  )
}

beforeEach(() => {
  auth.user = null
  auth.isLoading = false
  backendDown()
  vi.spyOn(console, "error").mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const heading = (name: string | RegExp) => screen.findByRole("heading", { level: 1, name })

describe("public pages", () => {
  it("landing page", async () => {
    await renderAt("/")
    expect(await screen.findByText(/Everything you need to understand your risk/i)).toBeTruthy()
  })

  it.each([
    ["/login", "Welcome back"],
    ["/signup", "Create your account"],
  ])("%s", async (path, title) => {
    await renderAt(path)
    expect(await heading(title)).toBeTruthy()
  })

  it("an unknown address goes to the landing page", async () => {
    await renderAt("/no-such-page")
    expect(await screen.findByText(/Everything you need to understand your risk/i)).toBeTruthy()
  })
})

describe("sign-in guard", () => {
  it.each(["/dashboard", "/portfolio", "/assets", "/advisor", "/scenario", "/settings"])("%s sends signed-out visitors to log in", async (path) => {
    await renderAt(path)
    expect(await heading("Welcome back")).toBeTruthy()
  })

  it("shows a spinner while the session is still loading", async () => {
    auth.isLoading = true
    await renderAt("/dashboard")
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull()
  })

  it("sends signed-in visitors from the login page to the dashboard", async () => {
    auth.user = signedInUser
    await renderAt("/login")
    expect(await heading("Dashboard")).toBeTruthy()
  })
})

const signedInPages: [string, string][] = [
  ["/dashboard", "Dashboard"],
  ["/portfolio", "Portfolio"],
  ["/assets", "Assets"],
  ["/portfolio/add", "Add Stock"],
  ["/risk", "Risk Details"],
  ["/advisor", "AI Advisor"],
  ["/news", "News & Impact"],
  ["/alerts", "Alerts"],
  ["/scenario", "Scenario Lab"],
  ["/creditcard", "Credit Card Assistant"],
  ["/connections", "Connections"],
  ["/settings", "Settings"],
]

describe.each([
  ["with no holdings", () => {}],
  ["with holdings", seedHoldings],
])("signed-in pages %s and the back end offline", (_label, seed) => {
  beforeEach(() => {
    auth.user = signedInUser
    seed()
  })

  it.each(signedInPages)("%s renders", async (path, title) => {
    await renderAt(path)
    expect(await heading(title)).toBeTruthy()
  })
})

describe("pages show the user's own holdings", () => {
  beforeEach(() => {
    auth.user = signedInUser
    seedHoldings()
  })

  it.each(["/assets", "/dashboard"])("%s lists AAPL and VFV", async (path) => {
    await renderAt(path)
    await waitFor(() => {
      expect(screen.getAllByText(/AAPL/).length).toBeGreaterThan(0)
      expect(screen.getAllByText(/VFV/).length).toBeGreaterThan(0)
    })
  })

  it("the empty dashboard invites a new user to add a holding", async () => {
    localStorage.clear()
    await renderAt("/dashboard")
    await waitFor(() => expect(screen.queryAllByText(/AAPL/)).toHaveLength(0))
    expect(screen.getAllByRole("link", { name: /add/i }).length + screen.queryAllByRole("button", { name: /add/i }).length).toBeGreaterThan(0)
  })
})

describe("asset details", () => {
  beforeEach(() => {
    auth.user = signedInUser
    seedHoldings()
  })

  it("shows a holding the user owns", async () => {
    await renderAt("/assets/h1")
    await waitFor(() => expect(screen.getAllByText(/AAPL/).length).toBeGreaterThan(0))
  })

  it("explains when the holding does not exist", async () => {
    await renderAt("/assets/nope")
    expect(await heading("Asset Not Found")).toBeTruthy()
  })
})
