import Card from "../../../components/ui/Card"
import type { PortfolioReport } from "../types"

export default function RiskConcentrationCard({ report }: { report: PortfolioReport }) {
  const rows = Object.entries(report.risk_concentration.full_distribution)
    .map(([ticker, risk]) => ({ ticker, risk, weight: (report.weights[ticker] ?? 0) * 100 }))
    .sort((a, b) => b.risk - a.risk)
  const scale = Math.max(100, ...rows.map((r) => Math.max(r.risk, r.weight)))

  return (
    <Card title="Where your risk comes from">
      <p className="mb-4 text-xs text-zinc-500 dark:text-zinc-400">
        Share of the portfolio's ups and downs from each holding, next to its share of your money.
        Negative means it cushions the rest.
      </p>
      <ul className="space-y-3">
        {rows.map((row) => (
          <li key={row.ticker}>
            <div className="mb-1 flex justify-between text-sm">
              <span className="font-medium text-zinc-900 dark:text-zinc-100">{row.ticker}</span>
              <span className="tabular-nums text-zinc-500 dark:text-zinc-400">
                <span className={`font-semibold ${row.risk < 0 ? "text-emerald-600 dark:text-emerald-400" : "text-zinc-950 dark:text-white"}`}>
                  {row.risk.toFixed(1)}% risk
                </span>{" "}
                · {row.weight.toFixed(1)}% money
              </span>
            </div>
            <div className="space-y-1">
              <div className="h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-white/[0.06]">
                <div
                  className={`h-full rounded-full ${row.risk < 0 ? "bg-emerald-500" : "bg-gradient-to-r from-amber-500 to-rose-500"}`}
                  style={{ width: `${(Math.abs(row.risk) / scale) * 100}%` }}
                />
              </div>
              <div className="h-1 overflow-hidden rounded-full bg-zinc-100 dark:bg-white/[0.06]">
                <div className="h-full rounded-full bg-indigo-400/70" style={{ width: `${(row.weight / scale) * 100}%` }} />
              </div>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  )
}
