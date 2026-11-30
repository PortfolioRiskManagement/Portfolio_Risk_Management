import Card from "../../../components/ui/Card"
import type { PortfolioReport } from "../types"

type Metric = {
  label: string
  get: (r: PortfolioReport) => number | null
  format: (v: number) => string
  /** Whether a bigger number is the better outcome. */
  higherIsBetter: boolean
}

const pct = (v: number) => `${(v * 100).toFixed(1)}%`

const METRICS: Metric[] = [
  { label: "Yearly volatility", get: (r) => r.volatility, format: pct, higherIsBetter: false },
  { label: "Max drawdown", get: (r) => r.max_drawdown, format: pct, higherIsBetter: true },
  { label: "Annual return", get: (r) => r.annual_return, format: pct, higherIsBetter: true },
  { label: "Sharpe ratio", get: (r) => r.sharpe_ratio, format: (v) => v.toFixed(2), higherIsBetter: true },
  { label: "Weight balance", get: (r) => r.diversification.diversification_score, format: (v) => `${v.toFixed(0)}/100`, higherIsBetter: true },
  { label: "Avg correlation", get: (r) => r.correlation_analysis.average_pairwise_correlation, format: (v) => v.toFixed(2), higherIsBetter: false },
]

interface Props {
  original: PortfolioReport
  modified: PortfolioReport
  onClose: () => void
}

export default function ComparisonView({ original, modified, onClose }: Props) {
  return (
    <Card
      title="Your portfolio vs. the what-if"
      action={
        <button onClick={onClose} className="text-xs font-semibold text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white">
          Hide
        </button>
      }
    >
      <div className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-x-4 gap-y-2 text-sm">
        <span className="text-xs text-zinc-500 dark:text-zinc-400" />
        <span className="text-right text-xs text-zinc-500 dark:text-zinc-400">Now</span>
        <span className="text-right text-xs text-zinc-500 dark:text-zinc-400">What-if</span>
        <span />
        {METRICS.map((m) => {
          const before = m.get(original)
          const after = m.get(modified)
          const diff = before !== null && after !== null ? after - before : null
          const better = diff === null || Math.abs(diff) < 1e-9 ? null : m.higherIsBetter ? diff > 0 : diff < 0
          return (
            <div key={m.label} className="contents">
              <span className="text-zinc-700 dark:text-zinc-300">{m.label}</span>
              <span className="text-right tabular-nums text-zinc-950 dark:text-white">{before === null ? "—" : m.format(before)}</span>
              <span className="text-right font-semibold tabular-nums text-zinc-950 dark:text-white">{after === null ? "—" : m.format(after)}</span>
              <span
                className={`w-16 rounded-md px-1.5 py-0.5 text-center text-xs font-semibold ${
                  better === null
                    ? "text-zinc-400"
                    : better
                      ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                      : "bg-rose-500/10 text-rose-700 dark:text-rose-400"
                }`}
              >
                {better === null ? "same" : better ? "better" : "worse"}
              </span>
            </div>
          )
        })}
      </div>
    </Card>
  )
}
