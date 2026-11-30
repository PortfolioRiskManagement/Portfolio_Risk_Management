// Purpose: Shared setup for Vitest. Browser-only APIs that jsdom lacks get small stand-ins here.
import { afterEach } from "vitest"

if (typeof window !== "undefined") {
  const { cleanup } = await import("@testing-library/react")
  afterEach(() => {
    cleanup()
    localStorage.clear()
  })

  if (!window.matchMedia) {
    window.matchMedia = (query: string) =>
      ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }) as MediaQueryList
  }

  if (!("ResizeObserver" in window)) {
    class ResizeObserverStub {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    ;(window as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverStub
  }

  // jsdom only logs "not implemented" for scrolling
  window.scrollTo = () => {}
}
