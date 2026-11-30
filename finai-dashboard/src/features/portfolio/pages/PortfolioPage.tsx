
import PageShell from "../../../components/layout/PageShell"
import { useNavigate } from "react-router-dom"
import { useMemo, useState } from "react"
import EmptyPortfolio from "../../../components/ui/EmptyPortfolio"
import { useHoldings } from "../hooks/useHoldings"
import AssetCard from "../components/AssetCard"
import { useLivePrices } from "../hooks/useLivePrice"

const TYPE_OPTION_LABELS: Record<string, string> = {
  stock: "Stock",
  etf: "ETF",
  crypto: "Crypto",
  bond: "Bond",
  commodity: "Commodity",
  cash: "Cash",
}

export default function PortfolioPage() {
  const navigate = useNavigate()
  const { holdings, ready } = useHoldings()
  const prices = useLivePrices(holdings.map(h => h.symbol))
  const [query, setQuery] = useState("")
  const [platformFilter, setPlatformFilter] = useState("All Platforms")
  const [typeFilter, setTypeFilter] = useState("All Types")
  const [riskFilter, setRiskFilter] = useState("All Risk Levels")

  // helper: infer type from symbol if missing and normalize values for comparison
  function inferType(symbol: string) {
    const s = symbol.toUpperCase()
    if (s === "BTC" || s === "ETH" || s === "SOL" || s === "ADA") return "Crypto"
    if (s.includes("ETF") || s === "SPY" || s === "VTI") return "ETF"
    return "Stock"
  }

  function getTypeFor(h: any) {
    return (h.type ?? inferType(h.symbol)).toString()
  }

  // Platforms the user actually holds assets on
  const platforms = useMemo(
    () => [...new Set(holdings.map(h => h.platform).filter((p): p is string => Boolean(p)))].sort(),
    [holdings]
  )

  // Types the user actually holds (bonds, commodities and cash included), like the platform list
  const typeOptions = [...new Set(holdings.map(h => getTypeFor(h).toLowerCase()))].sort()

  const visible = holdings
    .filter(h => h.symbol.toLowerCase().includes(query.toLowerCase()) || h.name.toLowerCase().includes(query.toLowerCase()))
    .filter(h => {
      if (platformFilter === "All Platforms") return true
      return (h.platform ?? "").toLowerCase() === platformFilter.toLowerCase()
    })
    .filter(h => {
      if (typeFilter === "All Types") return true
      // normalize/compare inferred type
      return getTypeFor(h).toLowerCase() === typeFilter.toLowerCase()
    })
    .filter(h => {
      if (riskFilter === "All Risk Levels") return true
      const current = h.source === "live" ? (prices[h.symbol] ?? h.price) : prices[h.symbol]
      if (current === undefined) return false
      const pct = h.entry > 0 ? ((current - h.entry) / h.entry) * 100 : 0
      if (riskFilter === "High") return pct <= 0
      if (riskFilter === "Medium") return pct > 0 && pct <= 30
      if (riskFilter === "Low") return pct > 30
      return true
    })

  if (ready && holdings.length === 0) {
    return (
      <PageShell title="Assets">
        <EmptyPortfolio feature="assets" />
      </PageShell>
    )
  }

  return (
    <PageShell title="Assets">
      <div className="mb-6">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h2 className="text-2xl text-zinc-600 dark:text-zinc-400">Clean, simple view of your portfolio</h2>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate("/portfolio/add")}
              title="Add Stock"
              className="inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-white px-4 py-2 text-zinc-900 shadow-sm transition-colors hover:bg-zinc-100 dark:border-white/8 dark:bg-white/6 dark:text-white dark:hover:bg-white/10"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              <span className="font-medium">Add</span>
            </button>
          </div>
        </div>

        <div className="mb-6 flex flex-wrap items-center gap-3">
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search assets, symbol or name"
            className="basis-full rounded-2xl border border-zinc-200 bg-white p-3 text-zinc-900 placeholder-zinc-400 sm:basis-auto sm:flex-1 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-zinc-800/50 dark:bg-zinc-900/60 dark:text-zinc-100 dark:placeholder-zinc-500"
          />
          <select className="rounded-2xl border border-zinc-200 bg-white p-3 text-zinc-900 dark:border-zinc-800/50 dark:bg-zinc-900/60 dark:text-zinc-100" value={platformFilter} onChange={e => setPlatformFilter(e.target.value)}>
            <option>All Platforms</option>
            {platforms.map(p => <option key={p}>{p}</option>)}
          </select>
          <select className="rounded-2xl border border-zinc-200 bg-white p-3 text-zinc-900 dark:border-zinc-800/50 dark:bg-zinc-900/60 dark:text-zinc-100" value={typeFilter} onChange={e => setTypeFilter(e.target.value)}>
            <option>All Types</option>
            {typeOptions.map(t => <option key={t} value={t}>{TYPE_OPTION_LABELS[t] ?? t}</option>)}
          </select>
          <select className="rounded-2xl border border-zinc-200 bg-white p-3 text-zinc-900 dark:border-zinc-800/50 dark:bg-zinc-900/60 dark:text-zinc-100" value={riskFilter} onChange={e => setRiskFilter(e.target.value)}>
            <option>All Risk Levels</option>
            <option>High</option>
            <option>Medium</option>
            <option>Low</option>
          </select>
        </div>

        <div className="space-y-3">
          {visible.length === 0 && (
            <p className="py-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
              {holdings.length === 0 ? "Loading your holdings…" : "No holdings match these filters."}
            </p>
          )}
          {visible
            .map((h, i) => (
              <div key={h.id} style={{ animation: `fadeUp 220ms cubic-bezier(.2,.9,.2,1) ${i * 28}ms both` }}>
                <AssetCard holding={h} currentPrice={prices[h.symbol] ?? h.price ?? null} />
              </div>
            ))}
        </div>
      </div>
    </PageShell>
  )
}
