import Card from "../../../components/ui/Card"
import type { PortfolioReport } from "../types"

export default function CorrelationCard({ report }: { report: PortfolioReport }) {
  const corr = report.correlation_analysis
  const avg = corr.average_pairwise_correlation
  // -1..1 mapped onto the bar
  const position = avg === null ? 0 : ((avg + 1) / 2) * 100

  return (
    <Card title="Correlation">
      {avg === null ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Correlation compares holdings with each other, so it needs at least two. {corr.assessment}.
        </p>
      ) : (
        <>
          <div className="flex items-baseline justify-between">
            <span className="text-sm font-medium text-zinc-800 dark:text-zinc-200">Average between holdings</span>
            <span className="text-2xl font-bold tabular-nums text-zinc-950 dark:text-white">{avg.toFixed(2)}</span>
          </div>
          <div className="relative mt-3 h-1.5 rounded-full bg-gradient-to-r from-emerald-400 via-amber-400 to-rose-500">
            <span
              className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-zinc-900 shadow dark:border-zinc-900 dark:bg-white"
              style={{ left: `${position}%` }}
            />
          </div>
          <div className="mt-1 flex justify-between text-[11px] text-zinc-400">
            <span>-1 opposite</span>
            <span>0 independent</span>
            <span>1 identical</span>
          </div>
          <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-400">{corr.assessment.charAt(0).toUpperCase() + corr.assessment.slice(1)}.</p>
          <dl className="mt-4 space-y-2 border-t border-zinc-100 pt-4 text-sm dark:border-white/[0.06]">
            {corr.most_correlated_pair && (
              <div className="flex justify-between gap-3">
                <dt className="text-zinc-500 dark:text-zinc-400">Move most alike</dt>
                <dd className="font-medium text-zinc-900 dark:text-zinc-100">
                  {corr.most_correlated_pair.assets.join(" & ")}{" "}
                  <span className="tabular-nums text-zinc-500">{corr.most_correlated_pair.correlation.toFixed(2)}</span>
                </dd>
              </div>
            )}
            {corr.least_correlated_pair && report.assets.length > 2 && (
              <div className="flex justify-between gap-3">
                <dt className="text-zinc-500 dark:text-zinc-400">Best diversifiers</dt>
                <dd className="font-medium text-zinc-900 dark:text-zinc-100">
                  {corr.least_correlated_pair.assets.join(" & ")}{" "}
                  <span className="tabular-nums text-zinc-500">{corr.least_correlated_pair.correlation.toFixed(2)}</span>
                </dd>
              </div>
            )}
          </dl>
        </>
      )}
    </Card>
  )
}
