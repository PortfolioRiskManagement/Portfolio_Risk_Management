import { useEffect, useSyncExternalStore } from "react"
import type { AccountType } from "../types/portfolio.types"
import { fetchSnapTradePortfolio } from "./useSnapTradePortfolio"

export type Holding = {
  id: string
  symbol: string
  name: string
  quantity: number
  entry: number
  platform?: string
  type?: string
  /** Which account holds it (TFSA, RRSP, FHSA or a personal/taxable account). */
  account?: AccountType
  source?: "live" | "manual"
  price?: number
  value?: number
  currency?: string
}

const STORAGE_KEY = "finai_holdings_v1"

/**
 * Positions that earlier versions pre-filled as sample data. Saved copies that still match
 * exactly are dropped so only holdings the user entered (or a connected brokerage) show up.
 */
const LEGACY_SAMPLE: Pick<Holding, "id" | "symbol" | "quantity" | "entry">[] = [
  { id: "1", symbol: "AAPL", quantity: 50, entry: 150.25 },
  { id: "2", symbol: "TSLA", quantity: 25, entry: 245.8 },
  { id: "3", symbol: "BTC", quantity: 0.5, entry: 42000 },
  { id: "4", symbol: "ETH", quantity: 5, entry: 2200 },
  { id: "5", symbol: "SPY", quantity: 100, entry: 425 },
  { id: "6", symbol: "MSFT", quantity: 30, entry: 320 },
  { id: "7", symbol: "NVDA", quantity: 15, entry: 450 },
]

export function isLegacySample(h: Holding): boolean {
  return LEGACY_SAMPLE.some(
    (s) => s.id === h.id && s.symbol === h.symbol.toUpperCase() && s.quantity === h.quantity && s.entry === h.entry
  )
}

function isValidHolding(h: unknown): h is Holding {
  if (!h || typeof h !== "object") return false
  const x = h as Holding
  return typeof x.symbol === "string" && x.symbol.trim() !== ""
    && Number.isFinite(x.quantity) && x.quantity > 0
    && Number.isFinite(x.entry) && x.entry >= 0
}

/** Holdings saved before accounts existed are treated as personal (taxable). */
function withAccount(h: Holding): Holding {
  return h.account ? h : { ...h, account: "PERSONAL" }
}

function dedupe(arr: Holding[]) {
  const map = new Map<string, Holding>()
  for (const h of arr) {
    const key = h.symbol.toUpperCase()
    if (!map.has(key)) {
      map.set(key, { ...h, symbol: key })
      continue
    }
    const ex = map.get(key)!
    const totalQty = ex.quantity + h.quantity
    const weightedEntry = totalQty > 0 ? ((ex.entry * ex.quantity) + (h.entry * h.quantity)) / totalQty : ex.entry
    map.set(key, { ...ex, quantity: totalQty, entry: Number(weightedEntry.toFixed(6)) })
  }
  return Array.from(map.values())
}

/** Current holdings from storage; usable outside React (e.g. the alert monitor). */
export function loadHoldings(): Holding[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const saved = parsed.filter(isValidHolding).filter((h) => !isLegacySample(h))
    return dedupe(saved).map(withAccount)
  } catch {
    return []
  }
}

// One shared copy for the whole app, so a change on any page shows up everywhere
let current: Holding[] | null = null
const listeners = new Set<() => void>()
// Whether the connected-brokerage check has finished (holdings may still switch to live ones)
let liveChecked = false
let liveRequest: Promise<void> | null = null

function loadLiveHoldings(): Promise<void> {
  if (liveRequest) return liveRequest
  liveRequest = fetchSnapTradePortfolio()
    .then((provider) => {
      const live = (provider?.holdings ?? [])
        .filter((holding) => holding.quantity > 0 && holding.value > 0)
        .map((holding): Holding => ({
          id: holding.id,
          symbol: holding.symbol,
          name: holding.name,
          quantity: holding.quantity,
          entry: holding.price,
          price: holding.price,
          value: holding.value,
          currency: holding.currency,
          platform: holding.platform,
          type: holding.kind,
          account: holding.accountType,
          source: "live",
        }))
      if (live.length > 0) current = live
    })
    .catch(() => {})
    .finally(() => {
      liveChecked = true
      listeners.forEach((listener) => listener())
    })
  return liveRequest
}

function getLiveChecked() {
  return liveChecked
}

function getSnapshot(): Holding[] {
  if (current === null) current = loadHoldings()
  return current
}

function setHoldings(next: Holding[]) {
  current = next
  try {
    // Brokerage positions are re-fetched each visit; only the user's own entries are stored
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next.filter((h) => h.source !== "live")))
  } catch {
    // ignore
  }
  listeners.forEach(l => l())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  // edits from another tab
  const onStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY) return
    current = loadHoldings()
    listener()
  }
  window.addEventListener("storage", onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener("storage", onStorage)
  }
}

export function addHolding(h: Omit<Holding, "id">) {
  const prev = getSnapshot()
  const symbol = h.symbol.toUpperCase()
  const idx = prev.findIndex(p => p.symbol.toUpperCase() === symbol)
  if (idx === -1) {
    setHoldings([{ ...h, id: String(Date.now()), symbol }, ...prev])
    return
  }

  // merge with existing: sum quantities and compute weighted average entry
  const existing = prev[idx]
  const totalQty = existing.quantity + h.quantity
  const weightedEntry = totalQty > 0 ? ((existing.entry * existing.quantity) + (h.entry * h.quantity)) / totalQty : existing.entry
  const next = [...prev]
  next[idx] = {
    ...existing,
    quantity: totalQty,
    entry: Number(weightedEntry.toFixed(6)),
    // prefer existing platform/type/account, fallback to new
    platform: existing.platform ?? h.platform,
    type: existing.type ?? h.type,
    account: existing.account ?? h.account,
  }
  setHoldings(next)
}

export function updateHolding(id: string, patch: Partial<Omit<Holding, "id">>) {
  setHoldings(getSnapshot().map(h => (h.id === id ? { ...h, ...patch } : h)))
}

export function removeHolding(id: string) {
  setHoldings(getSnapshot().filter(h => h.id !== id))
}

export function replaceHoldings(next: Holding[]) {
  setHoldings(next)
}

export function useHoldings() {
  const holdings = useSyncExternalStore(subscribe, getSnapshot)
  // False until we know whether a connected brokerage supplies the holdings
  const ready = useSyncExternalStore(subscribe, getLiveChecked)
  useEffect(() => {
    loadLiveHoldings()
  }, [])
  return { holdings, ready, addHolding, updateHolding, removeHolding, replaceHoldings }
}
