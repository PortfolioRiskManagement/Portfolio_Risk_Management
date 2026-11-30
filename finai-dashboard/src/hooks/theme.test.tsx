// @vitest-environment jsdom
// Purpose: Verify light/dark mode: the starting theme, saving it, applying it to the page, and keeping open views in sync.
import { act, render, renderHook, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { ThemeProvider, useTheme } from "./useTheme"
import { useThemeMode } from "./useThemeMode"

const KEY = "finai_theme_v1"

function prefersDark(dark: boolean) {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) => ({ matches: dark && query.includes("dark"), media: query, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
  document.documentElement.classList.remove("dark")
})

describe("useThemeMode", () => {
  it("uses the saved choice first", () => {
    prefersDark(true)
    localStorage.setItem(KEY, "light")

    expect(renderHook(() => useThemeMode()).result.current.theme).toBe("light")
  })

  it("follows the system setting when nothing is saved", () => {
    prefersDark(true)

    expect(renderHook(() => useThemeMode()).result.current.theme).toBe("dark")
  })

  it("defaults to light", () => {
    prefersDark(false)
    localStorage.setItem(KEY, "purple")

    expect(renderHook(() => useThemeMode()).result.current.theme).toBe("light")
  })

  it("applies dark mode to the page and remembers it", () => {
    prefersDark(false)
    const { result } = renderHook(() => useThemeMode())

    act(() => result.current.toggleTheme())

    expect(result.current.theme).toBe("dark")
    expect(document.documentElement.classList.contains("dark")).toBe(true)
    expect(document.documentElement.style.colorScheme).toBe("dark")
    expect(localStorage.getItem(KEY)).toBe("dark")
  })

  it("keeps every open component on the same theme", () => {
    prefersDark(false)
    const a = renderHook(() => useThemeMode())
    const b = renderHook(() => useThemeMode())

    act(() => a.result.current.setTheme("dark"))

    expect(b.result.current.theme).toBe("dark")
  })

  it("follows a change made in another tab", () => {
    prefersDark(false)
    const { result } = renderHook(() => useThemeMode())

    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue: "dark" }))
    })
    expect(result.current.theme).toBe("dark")

    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue: "neon" }))
      window.dispatchEvent(new StorageEvent("storage", { key: "other", newValue: "light" }))
    })
    expect(result.current.theme).toBe("dark")
  })
})

describe("ThemeProvider", () => {
  function Toggle() {
    const { theme, toggleTheme } = useTheme()
    return <button onClick={toggleTheme}>{theme}</button>
  }

  it("shares the theme with its children", () => {
    prefersDark(false)
    render(
      <ThemeProvider>
        <Toggle />
      </ThemeProvider>,
    )

    act(() => screen.getByRole("button").click())

    expect(screen.getByRole("button").textContent).toBe("dark")
  })

  it("explains the mistake when used outside the provider", () => {
    vi.spyOn(console, "error").mockImplementation(() => {})

    expect(() => render(<Toggle />)).toThrow("useTheme must be used within a ThemeProvider")
  })
})
