import Card from "../../../components/ui/Card"
import type { PortfolioReport } from "../types"

const fmtPct = (v: number | null, digits = 1) => (v === null ? "—" : `${(v * 100).toFixed(digits)}%`)
const fmtNum = (v: number | null) => (v === null ? "—" : v.toFixed(2))

export default function RiskProfileCard({ report }: { report: PortfolioReport }) {
  const rows: { label: string; value: string; hint: string; tone?: string }[] = [
    { label: "Yearly volatility", value: fmtPct(report.volatility), hint: "How much the value typically swings in a year" },
    {
      label: "Max drawdown",
      value: fmtPct(report.max_drawdown),
      hint: "Largest peak-to-trough drop in the period",
      tone: "text-rose-600 dark:text-rose-400",
    },
    { label: "1-day value at risk (95%)", value: fmtPct(report.value_at_risk_95, 2), hint: "On 19 days out of 20, the daily loss was smaller than this" },
    { label: "Sharpe ratio", value: fmtNum(report.sharpe_ratio), hint: "Return per unit of risk, above a 2% risk-free rate (above 1 is good)" },
    { label: "Sortino ratio", value: fmtNum(report.sortino_ratio), hint: "Like Sharpe, but only counts downside swings" },
    {
      label: "Annual return",
      value: fmtPct(report.annual_return),
      hint: "Compound yearly growth over the period",
      tone: (report.annual_return ?? 0) >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400",
    },
  ]

  return (
    <Card title="Risk metrics">
      <dl className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
        {rows.map((row) => (
          <div key={row.label} className="flex items-start justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
            <div>
              <dt className="text-sm font-medium text-zinc-800 dark:text-zinc-200">{row.label}</dt>
              <dd className="text-xs text-zinc-500 dark:text-zinc-400">{row.hint}</dd>
            </div>
            <span className={`shrink-0 text-sm font-semibold tabular-nums ${row.tone ?? "text-zinc-950 dark:text-white"}`}>{row.value}</span>
          </div>
        ))}
      </dl>
    </Card>
  )
}
