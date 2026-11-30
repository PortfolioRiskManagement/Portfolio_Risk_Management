import Card from "../../../components/ui/Card"
import type { PortfolioReport } from "../types"

export default function DiversificationCard({ report }: { report: PortfolioReport }) {
  const div = report.diversification
  const balance = Math.max(0, Math.min(100, div.diversification_score))
  const bar = balance > 70 ? "bg-emerald-500" : balance > 50 ? "bg-amber-500" : "bg-rose-500"

  return (
    <Card title="Diversification">
      <div className="mb-1 flex items-baseline justify-between">
        <span className="text-sm font-medium text-zinc-800 dark:text-zinc-200">Weight balance</span>
        <span className="text-sm font-semibold tabular-nums text-zinc-950 dark:text-white">{balance.toFixed(0)}/100</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-white/[0.06]">
        <div className={`h-full rounded-full ${bar}`} style={{ width: `${Math.max(3, balance)}%` }} />
      </div>
      <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">100 means money is spread evenly across your holdings.</p>

      <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-zinc-100 pt-4 dark:border-white/[0.06]">
        <div>
          <dt className="text-xs text-zinc-500 dark:text-zinc-400">Effective holdings</dt>
          <dd className="text-lg font-semibold tabular-nums text-zinc-950 dark:text-white">
            {div.effective_number_of_assets.toFixed(1)}
            <span className="text-sm font-normal text-zinc-500 dark:text-zinc-400"> of {div.actual_number_of_assets}</span>
          </dd>
        </div>
        <div>
          <dt className="text-xs text-zinc-500 dark:text-zinc-400">Largest position</dt>
          <dd className="text-lg font-semibold tabular-nums text-zinc-950 dark:text-white">
            {div.largest_position.ticker}
            <span className="text-sm font-normal text-zinc-500 dark:text-zinc-400"> {div.largest_position.weight_pct.toFixed(0)}%</span>
          </dd>
        </div>
        {div.diversification_ratio !== null && div.actual_number_of_assets > 1 && (
          <div className="col-span-2">
            <dt className="text-xs text-zinc-500 dark:text-zinc-400">Risk reduced by mixing</dt>
            <dd className="text-sm text-zinc-700 dark:text-zinc-300">
              <span className="font-semibold tabular-nums text-zinc-950 dark:text-white">
                {Math.max(0, (1 - 1 / div.diversification_ratio) * 100).toFixed(0)}%
              </span>{" "}
              less volatile than holding each position on its own
            </dd>
          </div>
        )}
      </dl>
    </Card>
  )
}
