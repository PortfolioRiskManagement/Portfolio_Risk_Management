// @vitest-environment jsdom
// Purpose: Verify brokerage connection state: which providers exist, connecting, disconnecting, and saved state.
import { act, renderHook } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { useConnections } from "./useConnections"

const KEY = "finai_connections_v1"
const providers = (result: { current: ReturnType<typeof useConnections> }) => result.current.connections.map((c) => c.provider)

describe("useConnections", () => {
  it("lists the four supported providers, all disconnected", () => {
    const { result } = renderHook(() => useConnections())

    expect(providers(result)).toEqual(["Wealthsimple", "Robinhood", "Coinbase", "Binance"])
    expect(result.current.connectedCount).toBe(0)
  })

  it("only Wealthsimple can be connected today", () => {
    const { result } = renderHook(() => useConnections())

    expect(result.current.isAvailable("Wealthsimple")).toBe(true)
    expect(result.current.isAvailable("Coinbase")).toBe(false)

    act(() => result.current.connect("Coinbase"))

    expect(result.current.isConnected("Coinbase")).toBe(false)
  })

  it("connects and disconnects Wealthsimple", () => {
    const { result } = renderHook(() => useConnections())

    act(() => result.current.connect("Wealthsimple", "My TFSA"))
    const ws = result.current.connections.find((c) => c.provider === "Wealthsimple")!
    expect(ws.connected).toBe(true)
    expect(ws.accountName).toBe("My TFSA")
    expect(Number.isNaN(Date.parse(ws.connectedAt!))).toBe(false)
    expect(result.current.connectedCount).toBe(1)

    act(() => result.current.disconnect("Wealthsimple"))
    expect(result.current.isConnected("Wealthsimple")).toBe(false)
    expect(result.current.connections.find((c) => c.provider === "Wealthsimple")?.accountName).toBeUndefined()
  })

  it("remembers connections between visits", () => {
    const first = renderHook(() => useConnections())
    act(() => first.result.current.connect("Wealthsimple"))
    first.unmount()

    const second = renderHook(() => useConnections())

    expect(second.result.current.isConnected("Wealthsimple")).toBe(true)
  })

  it("drops providers that are no longer supported and adds missing ones", () => {
    localStorage.setItem(KEY, JSON.stringify([{ provider: "Questrade", connected: true }, { provider: "Wealthsimple", connected: true }]))

    const { result } = renderHook(() => useConnections())

    expect(providers(result)).toEqual(["Wealthsimple", "Robinhood", "Coinbase", "Binance"])
    expect(result.current.connectedCount).toBe(1)
  })

  it("recovers from corrupt saved data", () => {
    localStorage.setItem(KEY, "not json")

    const { result } = renderHook(() => useConnections())

    expect(result.current.connections).toHaveLength(4)
  })

  it("says unknown providers are not connected", () => {
    expect(renderHook(() => useConnections()).result.current.isConnected("Nope")).toBe(false)
  })
})
