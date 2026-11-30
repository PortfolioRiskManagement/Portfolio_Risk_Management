import Card from "../../../components/ui/Card"
import type { PortfolioReport } from "../types"

const GROUP_COLORS = ["bg-blue-500", "bg-purple-500", "bg-emerald-500", "bg-amber-500", "bg-rose-500", "bg-cyan-500"]

function factorTitle(kind: string, index: number) {
  if (kind === "market" || kind === "single_asset") return "Shared market movement"
  return `Pattern ${index + 1}`
}

function factorBody(factor: PortfolioReport["pca_clustering"]["factors"][number], index: number) {
  const names = factor.top_assets.map((a) => a.ticker)
  if (factor.kind === "single_asset") return "With one holding, all movement comes from that holding."
  if (factor.kind === "market") return "The days when most of your holdings rise or fall together."
  const up = factor.top_assets.filter((a) => a.loading > 0).map((a) => a.ticker)
  const down = factor.top_assets.filter((a) => a.loading < 0).map((a) => a.ticker)
  const verb = (list: string[]) => (list.length === 1 ? "moves" : "move")
  if (up.length && down.length) return `Days when ${up.join(", ")} ${verb(up)} one way and ${down.join(", ")} the other.`
  return `Movement mostly driven by ${names.join(", ")}${index > 0 ? ", separate from the rest" : ""}.`
}

export default function PCAClusteringCard({ report }: { report: PortfolioReport }) {
  const ml = report.pca_clustering
  const factors = ml.factors ?? []
  const groups = Object.values(ml.clusters).filter((g) => g.length > 0)
  const first = factors[0]?.explained_variance ?? 0
  const assetCount = report.assets.length

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card title="What moves your portfolio">
        <p className="mb-4 text-sm text-zinc-600 dark:text-zinc-400">
          Principal component analysis finds the few hidden patterns behind your holdings' daily moves.
          {assetCount > 1 && (
            <>
              {" "}The first explains <strong className="text-zinc-950 dark:text-white">{(first * 100).toFixed(0)}%</strong> of all movement
              {first > 0.7 ? ", so one force drives almost everything." : first > 0.5 ? ", with room for other drivers." : ", so several independent forces are at work."}
            </>
          )}
        </p>
        <ul className="space-y-4">
          {factors.map((factor, i) => (
            <li key={factor.name}>
              <div className="mb-1 flex items-baseline justify-between gap-3">
                <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{factorTitle(factor.kind, i)}</span>
                <span className="text-sm font-semibold tabular-nums text-indigo-600 dark:text-indigo-400">
                  {(factor.explained_variance * 100).toFixed(1)}%
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-white/[0.06]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-blue-500 via-indigo-500 to-purple-500"
                  style={{ width: `${Math.max(2, factor.explained_variance * 100)}%` }}
                />
              </div>
              <p className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">{factorBody(factor, i)}</p>
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Behaviour groups">
        <p className="mb-4 text-sm text-zinc-600 dark:text-zinc-400">
          Holdings whose returns are strongly correlated (0.6 or more on average) are grouped together. Each group acts
          roughly like one bet.
        </p>
        <ul className="space-y-3">
          {groups.map((group, i) => (
            <li key={group.join("|")} className="rounded-xl border border-zinc-200/80 p-3 dark:border-white/[0.07]">
              <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-zinc-500 dark:text-zinc-400">
                <span className={`h-2 w-2 rounded-full ${GROUP_COLORS[i % GROUP_COLORS.length]}`} />
                Group {i + 1} · {group.length} {group.length === 1 ? "holding" : "holdings"}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {group.map((ticker) => (
                  <span
                    key={ticker}
                    className="rounded-md bg-zinc-100 px-2 py-0.5 text-xs font-semibold text-zinc-800 dark:bg-white/[0.06] dark:text-zinc-200"
                  >
                    {ticker} <span className="font-normal text-zinc-500">{((report.weights[ticker] ?? 0) * 100).toFixed(0)}%</span>
                  </span>
                ))}
              </div>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-xs text-zinc-500 dark:text-zinc-400">
          {assetCount < 2
            ? "Add more holdings to see how they group."
            : groups.length === 1
              ? "Everything is in one group: your holdings tend to rise and fall together."
              : `${groups.length} separate groups: spreading money across groups is what actually lowers risk.`}
        </p>
      </Card>
    </div>
  )
}
