import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import PageShell from "../../../components/layout/PageShell"
import Card from "../../../components/ui/Card"
import Icon from "../../../components/ui/Icon"
import EmptyPortfolio from "../../../components/ui/EmptyPortfolio"
import RiskProfileCard from "../components/RiskProfileCard"
import DiversificationCard from "../components/DiversificationCard"
import CorrelationCard from "../components/CorrelationCard"
import RiskConcentrationCard from "../components/RiskConcentrationCard"
import PCAClusteringCard from "../components/PCAClusteringCard"
import InsightsPanel from "../components/InsightsPanel"
import ComparisonView from "../components/ComparisonView"
import PortfolioPieChart from "../components/PortfolioPieChart"
import { useHoldings } from "../../portfolio/hooks/useHoldings"
import { fetchQuote } from "../../portfolio/hooks/useLivePrice"
import { loadProfile } from "../../portfolio/hooks/usePortfolio"
import {
  AnalysisError,
  LOOKBACK_OPTIONS,
  RISK_OPTIONS,
  analyzePortfolio,
  buildInsights,
  buildPositions,
  hasPartialHistoryCoverage,
  toRiskLevel,
} from "../services/advisorService"
import type { AnalysisPosition, PortfolioReport, RiskLevel } from "../types"

type Tab = "overview" | "details" | "ai" | "whatif"
const TABS: { id: Tab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "details", label: "Risk details" },
  { id: "ai", label: "AI patterns" },
  { id: "whatif", label: "What-if" },
]

const SETTINGS_KEY = "finai_advisor_settings_v1"

type Settings = { riskTolerance: RiskLevel; lookbackDays: number }

function loadSettings(): Settings {
  const fromProfile = toRiskLevel(loadProfile().riskTolerance) ?? "medium"
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}") as Partial<Settings>
    const risk = RISK_OPTIONS.some((o) => o.value === saved.riskTolerance) ? saved.riskTolerance! : fromProfile
    const days = LOOKBACK_OPTIONS.some((o) => o.days === saved.lookbackDays) ? saved.lookbackDays! : 730
    return { riskTolerance: risk, lookbackDays: days }
  } catch {
    return { riskTolerance: fromProfile, lookbackDays: 730 }
  }
}

type AnalysisState =
  | { status: "idle" }
  | { status: "loading"; previous: PortfolioReport | null }
  | { status: "done"; report: PortfolioReport }
  | { status: "error"; error: AnalysisError | Error; previous: PortfolioReport | null }

/** Runs the analyzer, cancelling any request that's still in flight when a new one starts. */
function useAnalysis() {
  const [state, setState] = useState<AnalysisState>({ status: "idle" })
  const controllerRef = useRef<AbortController | null>(null)

  const run = useCallback(async (positions: AnalysisPosition[], settings: Settings) => {
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setState((prev) => ({
      status: "loading",
      previous: prev.status === "done" ? prev.report : prev.status === "loading" || prev.status === "error" ? prev.previous : null,
    }))
    try {
      const report = await analyzePortfolio({ positions, ...settings }, controller.signal)
      if (!controller.signal.aborted) setState({ status: "done", report })
    } catch (err) {
      if (controller.signal.aborted) return
      setState((prev) => ({
        status: "error",
        error: err instanceof Error ? err : new Error("Analysis failed"),
        previous: prev.status === "loading" ? prev.previous : null,
      }))
    }
  }, [])

  const reset = useCallback(() => {
    controllerRef.current?.abort()
    setState({ status: "idle" })
  }, [])

  useEffect(() => () => controllerRef.current?.abort(), [])

  const report = state.status === "done" ? state.report : state.status === "idle" ? null : state.previous
  return { state, report, run, reset }
}

const money = (v: number) => `$${v.toLocaleString(undefined, { maximumFractionDigits: 0 })}`
const pct = (v: number | null, digits = 1) => (v === null ? "—" : `${(v * 100).toFixed(digits)}%`)

function StatTile({ label, value, hint, tone }: { label: string; value: string; hint: string; tone?: string }) {
  return (
    <Card>
      <div className="text-xs font-semibold uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">{label}</div>
      <div className={`mt-2 text-2xl font-bold tracking-tight tabular-nums ${tone ?? "text-zinc-950 dark:text-white"}`}>{value}</div>
      <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{hint}</div>
    </Card>
  )
}

const RISK_TONE: Record<RiskLevel, string> = {
  low: "text-emerald-600 dark:text-emerald-400",
  medium: "text-amber-600 dark:text-amber-400",
  high: "text-rose-600 dark:text-rose-400",
}

export default function AdvisorPage() {
  const { holdings, ready } = useHoldings()
  const [settings, setSettings] = useState<Settings>(loadSettings)
  const [tab, setTab] = useState<Tab>("overview")

  // Quotes for holdings that don't come with a brokerage value; fetched once per set of holdings
  const holdingsKey = holdings.map((h) => `${h.symbol}:${h.quantity}:${h.source ?? "manual"}`).join("|")
  const [quotes, setQuotes] = useState<Record<string, number | null> | null>(null)
  useEffect(() => {
    let cancelled = false
    setQuotes(null)
    const symbols = [...new Set(holdings.filter((h) => h.source !== "live").map((h) => h.symbol.toUpperCase()))]
    Promise.all(symbols.map(async (s) => [s, await fetchQuote(s)] as const)).then((entries) => {
      if (!cancelled) setQuotes(Object.fromEntries(entries))
    })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch only when positions change
  }, [holdingsKey])

  const positions = useMemo(() => (quotes ? buildPositions(holdings, quotes) : []), [holdings, quotes])
  const totalValue = positions.reduce((sum, p) => sum + p.value, 0)

  const main = useAnalysis()
  const whatIf = useAnalysis()
  const excludedSymbols = new Set(main.report?.data_quality.excluded.map((e) => e.ticker) ?? [])
  const unpriced = positions.filter((p) => p.priceSource === "entry" && !excludedSymbols.has(p.symbol)).map((p) => p.symbol)

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
    } catch {
      // ignore
    }
  }, [settings])

  // Re-analyze whenever the holdings, their prices or the settings change
  const positionsKey = positions.map((p) => `${p.symbol}:${p.value.toFixed(2)}`).join("|")
  useEffect(() => {
    if (!ready || quotes === null) return
    if (positions.length === 0) {
      main.reset()
      return
    }
    main.run(positions, settings)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on content, not identity
  }, [ready, quotes, positionsKey, settings.riskTolerance, settings.lookbackDays])

  // What-if draft: starts as the real portfolio, edits here never touch saved holdings
  const [draft, setDraft] = useState<{ symbol: string; value: string }[]>([])
  const [draftEdited, setDraftEdited] = useState(false)
  useEffect(() => {
    if (draftEdited) return
    setDraft(positions.map((p) => ({ symbol: p.symbol, value: p.value.toFixed(2) })))
  }, [positionsKey, draftEdited]) // eslint-disable-line react-hooks/exhaustive-deps
  const [newSymbol, setNewSymbol] = useState("")
  const [newValue, setNewValue] = useState("")

  const draftPositions: AnalysisPosition[] = draft
    .map((d) => ({ symbol: d.symbol.trim().toUpperCase(), value: Number(d.value), priceSource: "manual" as const }))
    .filter((d) => d.symbol && Number.isFinite(d.value) && d.value > 0)
  const draftTotal = draftPositions.reduce((sum, p) => sum + p.value, 0)

  const editDraft = (next: { symbol: string; value: string }[]) => {
    setDraft(next)
    setDraftEdited(true)
  }
  const addDraftRow = () => {
    const symbol = newSymbol.trim().toUpperCase()
    const value = Number(newValue)
    if (!symbol || !Number.isFinite(value) || value <= 0) return
    const existing = draft.findIndex((d) => d.symbol.toUpperCase() === symbol)
    if (existing >= 0) {
      editDraft(draft.map((d, i) => (i === existing ? { ...d, value: String((Number(d.value) || 0) + value) } : d)))
    } else {
      editDraft([...draft, { symbol, value: String(value) }])
    }
    setNewSymbol("")
    setNewValue("")
  }
  const resetDraft = () => {
    setDraftEdited(false)
    whatIf.reset()
  }

  const report = main.report
  const insights = useMemo(() => (report ? buildInsights(report) : []), [report])
  const selectedLookbackLabel = LOOKBACK_OPTIONS.find((o) => o.days === settings.lookbackDays)?.label ?? "the selected period"
  const partialHistory =
    main.state.status === "done" &&
    hasPartialHistoryCoverage(main.state.report.data_quality, settings.lookbackDays)
  const preparing = !ready || quotes === null
  const analyzing = main.state.status === "loading" || (preparing && (holdings.length > 0 || !ready))
  const nothingToAnalyze = ready && quotes !== null && holdings.length > 0 && positions.length === 0

  // ---------- Empty and first-load states ----------
  if (ready && holdings.length === 0) {
    return (
      <PageShell title="AI Advisor" subtitle="Risk, diversification and the patterns behind your portfolio">
        <EmptyPortfolio feature="risk analysis" />
      </PageShell>
    )
  }

  return (
    <PageShell title="AI Advisor" subtitle="Risk, diversification and the patterns behind your portfolio">
      <div className="space-y-6">
        {/* Header and settings */}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="text-3xl font-bold tracking-tight text-zinc-950 sm:text-4xl dark:text-white">Portfolio analysis</h2>
            <p className="mt-1 text-zinc-500 dark:text-zinc-400">
              {positions.length > 0
                ? `${positions.length} ${positions.length === 1 ? "holding" : "holdings"} · ${money(totalValue)} analyzed with real market history`
                : "Pricing your holdings…"}
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            {/* A group, not a <label>: a label hands its text to the first button and makes clicks on the caption select it */}
            <div className="text-xs font-semibold uppercase tracking-[0.12em] text-zinc-500 dark:text-zinc-400">
              <span id="risk-comfort-label">Risk comfort</span>
              <div role="group" aria-labelledby="risk-comfort-label" className="mt-1 flex rounded-xl border border-zinc-200 bg-white p-1 dark:border-white/[0.08] dark:bg-zinc-900">
                {RISK_OPTIONS.map((o) => (
                  <button
                    key={o.value}
                    type="button"
                    title={o.hint}
                    aria-pressed={settings.riskTolerance === o.value}
                    onClick={() => setSettings((s) => ({ ...s, riskTolerance: o.value }))}
                    className={`rounded-lg px-3 py-1.5 text-sm font-semibold normal-case tracking-normal transition-colors ${
                      settings.riskTolerance === o.value
                        ? "bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 text-white shadow"
                        : "text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white"
                    }`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>
            <label className="text-xs font-semibold uppercase tracking-[0.12em] text-zinc-500 dark:text-zinc-400">
              History
              <select
                value={settings.lookbackDays}
                onChange={(e) => setSettings((s) => ({ ...s, lookbackDays: Number(e.target.value) }))}
                className="mt-1 block rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm font-semibold normal-case tracking-normal text-zinc-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-white/[0.08] dark:bg-zinc-900 dark:text-white"
              >
                {LOOKBACK_OPTIONS.map((o) => (
                  <option key={o.days} value={o.days}>{o.label}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => main.run(positions, settings)}
              disabled={analyzing || positions.length === 0}
              className="inline-flex items-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2 text-sm font-semibold text-zinc-800 transition-colors hover:bg-zinc-50 disabled:opacity-50 dark:border-white/[0.08] dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
            >
              <Icon name="trendUp" className="h-4 w-4" />
              {analyzing ? "Analyzing…" : "Refresh"}
            </button>
          </div>
        </div>

        {/* Errors and data notes */}
        {main.state.status === "error" && (
          <div className="flex flex-col gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 sm:flex-row sm:items-center sm:justify-between dark:border-rose-500/25 dark:bg-rose-500/10 dark:text-rose-200">
            <span>
              {main.state.error.message}
              {report && " Showing your last analysis."}
            </span>
            <button
              type="button"
              onClick={() => main.run(positions, settings)}
              className="shrink-0 rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-500"
            >
              Try again
            </button>
          </div>
        )}

        {report && partialHistory && (
          <div role="status" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-200">
            The {selectedLookbackLabel} selection is only partly covered: shared price history spans{" "}
            <strong>{report.data_quality.start_date}</strong> to <strong>{report.data_quality.end_date}</strong>{" "}
            ({report.data_quality.observations} trading days). Results use this shorter sample.
          </div>
        )}

        {report && (report.data_quality.excluded.length > 0 || unpriced.length > 0) && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-200">
            {report.data_quality.excluded.length > 0 && (
              <p>
                Left out of the analysis (no usable price history):{" "}
                <strong>{report.data_quality.excluded.map((e) => e.ticker).join(", ")}</strong>. Results cover{" "}
                {report.data_quality.analyzed_weight_pct.toFixed(0)}% of your portfolio. Canadian listings need a suffix like{" "}
                <code>.TO</code>.
              </p>
            )}
            {unpriced.length > 0 && (
              <p className={report.data_quality.excluded.length > 0 ? "mt-1" : ""}>
                No live price for <strong>{unpriced.join(", ")}</strong>, so they're weighted at what you paid.
              </p>
            )}
          </div>
        )}

        {nothingToAnalyze && (
          <Card>
            <p className="py-8 text-center text-sm text-zinc-500 dark:text-zinc-400">
              None of your holdings has a value yet. Check the quantities and prices on the Assets page.
            </p>
          </Card>
        )}

        {/* Loading */}
        {!report && analyzing && (
          <Card>
            <div className="flex flex-col items-center py-14 text-center">
              <div className="mb-4 h-10 w-10 animate-spin rounded-full border-4 border-indigo-500 border-t-transparent" />
              <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                {!ready ? "Checking your connected accounts…" : quotes === null ? "Pricing your holdings…" : "Crunching market history…"}
              </div>
              <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">This can take a few seconds the first time.</p>
            </div>
          </Card>
        )}

        {report && (
          <div className={`space-y-6 transition-opacity ${analyzing ? "opacity-60" : ""}`}>
            {/* Tabs */}
            <div className="flex gap-1 overflow-x-auto rounded-xl border border-zinc-200 bg-white p-1 dark:border-white/[0.08] dark:bg-zinc-900/60">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`flex-1 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
                    tab === t.id
                      ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900"
                      : "text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {tab === "overview" && (
              <>
                <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
                  <StatTile
                    label="Risk level"
                    value={report.portfolio_risk_classification[0].toUpperCase() + report.portfolio_risk_classification.slice(1)}
                    hint={`${pct(report.volatility)} yearly volatility`}
                    tone={RISK_TONE[report.portfolio_risk_classification]}
                  />
                  <StatTile
                    label="Annual return"
                    value={pct(report.annual_return)}
                    hint={`Annualized · ${selectedLookbackLabel} selected`}
                    tone={(report.annual_return ?? 0) >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}
                  />
                  <StatTile label="Worst drop" value={pct(report.max_drawdown)} hint="Peak to trough" tone="text-rose-600 dark:text-rose-400" />
                  <StatTile label="Sharpe ratio" value={report.sharpe_ratio.toFixed(2)} hint="Return per unit of risk" />
                </div>

                <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
                  <div className="lg:col-span-3">
                    <h3 className="mb-3 text-xs font-semibold uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">What we found</h3>
                    <InsightsPanel insights={insights} />
                  </div>
                  <div className="lg:col-span-2">
                    <Card title="Allocation analyzed">
                      <PortfolioPieChart slices={Object.entries(report.weights).map(([label, value]) => ({ label, value }))} />
                    </Card>
                  </div>
                </div>
              </>
            )}

            {tab === "details" && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <RiskProfileCard report={report} />
                <RiskConcentrationCard report={report} />
                <DiversificationCard report={report} />
                <CorrelationCard report={report} />
              </div>
            )}

            {tab === "ai" && <PCAClusteringCard report={report} />}

            {tab === "whatif" && (
              <div className="space-y-4">
                {whatIf.report && whatIf.state.status === "done" && (
                  <ComparisonView original={report} modified={whatIf.report} onClose={whatIf.reset} />
                )}
                {whatIf.state.status === "error" && (
                  <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-500/25 dark:bg-rose-500/10 dark:text-rose-200">
                    {whatIf.state.error.message}
                  </div>
                )}

                <Card
                  title="Try a different mix"
                  action={
                    draftEdited && (
                      <button type="button" onClick={resetDraft} className="text-xs font-semibold text-indigo-600 hover:text-indigo-500 dark:text-indigo-400">
                        Reset to my holdings
                      </button>
                    )
                  }
                >
                  <p className="mb-4 text-sm text-zinc-500 dark:text-zinc-400">
                    Change amounts, remove holdings or add new ones, then compare. Nothing here changes your real portfolio.
                  </p>
                  <ul className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
                    {draft.map((row, i) => {
                      const value = Number(row.value)
                      const share = draftTotal > 0 && Number.isFinite(value) && value > 0 ? (value / draftTotal) * 100 : 0
                      return (
                        <li key={`${row.symbol}-${i}`} className="flex items-center gap-3 py-2.5">
                          <span className="w-24 shrink-0 truncate font-semibold text-zinc-900 dark:text-zinc-100">{row.symbol}</span>
                          <div className="relative flex-1">
                            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-zinc-400">$</span>
                            <input
                              type="number"
                              min="0"
                              step="100"
                              inputMode="decimal"
                              aria-label={`Amount in ${row.symbol}`}
                              value={row.value}
                              onChange={(e) => editDraft(draft.map((d, j) => (j === i ? { ...d, value: e.target.value } : d)))}
                              className="w-full rounded-lg border border-zinc-200 bg-white py-1.5 pl-7 pr-3 text-sm tabular-nums text-zinc-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-white/[0.08] dark:bg-zinc-900 dark:text-white"
                            />
                          </div>
                          <span className="w-14 text-right text-sm tabular-nums text-zinc-500 dark:text-zinc-400">{share.toFixed(1)}%</span>
                          <button
                            type="button"
                            aria-label={`Remove ${row.symbol}`}
                            onClick={() => editDraft(draft.filter((_, j) => j !== i))}
                            className="rounded-lg p-1.5 text-zinc-400 hover:bg-rose-500/10 hover:text-rose-600"
                          >
                            <Icon name="close" className="h-4 w-4" />
                          </button>
                        </li>
                      )
                    })}
                  </ul>

                  <form
                    className="mt-4 flex flex-col gap-2 border-t border-zinc-100 pt-4 sm:flex-row dark:border-white/[0.06]"
                    onSubmit={(e) => {
                      e.preventDefault()
                      addDraftRow()
                    }}
                  >
                    <input
                      value={newSymbol}
                      onChange={(e) => setNewSymbol(e.target.value)}
                      placeholder="Symbol"
                      aria-label="Symbol to add"
                      className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm uppercase text-zinc-900 placeholder:normal-case placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 sm:w-32 dark:border-white/[0.08] dark:bg-zinc-900 dark:text-white"
                    />
                    <input
                      type="number"
                      min="0"
                      value={newValue}
                      onChange={(e) => setNewValue(e.target.value)}
                      placeholder="Amount ($)"
                      aria-label="Amount to add"
                      className="flex-1 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-white/[0.08] dark:bg-zinc-900 dark:text-white"
                    />
                    <button
                      type="submit"
                      disabled={!newSymbol.trim() || !(Number(newValue) > 0)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-200 px-4 py-2 text-sm font-semibold text-zinc-800 hover:bg-zinc-50 disabled:opacity-50 dark:border-white/[0.08] dark:text-zinc-100 dark:hover:bg-zinc-800"
                    >
                      <Icon name="plus" className="h-4 w-4" />
                      Add
                    </button>
                  </form>

                  <div className="mt-4 flex items-center justify-between gap-3">
                    <span className="text-sm text-zinc-500 dark:text-zinc-400">
                      Total <strong className="tabular-nums text-zinc-900 dark:text-white">{money(draftTotal)}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => whatIf.run(draftPositions, settings)}
                      disabled={draftPositions.length === 0 || whatIf.state.status === "loading"}
                      className="rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 transition-transform hover:-translate-y-0.5 disabled:translate-y-0 disabled:opacity-50"
                    >
                      {whatIf.state.status === "loading" ? "Comparing…" : "Compare with my portfolio"}
                    </button>
                  </div>
                </Card>
              </div>
            )}

            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Based on {report.data_quality.observations} trading days
              {report.data_quality.start_date && report.data_quality.end_date
                ? ` (${report.data_quality.start_date} to ${report.data_quality.end_date})`
                : ""}
              . Past behaviour doesn't guarantee future results. This is a diagnostic, not investment advice.
            </p>
          </div>
        )}
      </div>
    </PageShell>
  )
}
