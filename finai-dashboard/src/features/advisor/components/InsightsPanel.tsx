import Icon, { type IconName } from "../../../components/ui/Icon"
import type { Insight } from "../types"

const TONES: Record<Insight["tone"], { icon: IconName; tile: string; ring: string }> = {
  critical: {
    icon: "alert",
    tile: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
    ring: "border-rose-200 dark:border-rose-500/25",
  },
  warning: {
    icon: "alert",
    tile: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
    ring: "border-amber-200 dark:border-amber-500/25",
  },
  info: {
    icon: "sparkle",
    tile: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400",
    ring: "border-zinc-200/80 dark:border-white/[0.07]",
  },
  positive: {
    icon: "check",
    tile: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
    ring: "border-zinc-200/80 dark:border-white/[0.07]",
  },
}

export default function InsightsPanel({ insights }: { insights: Insight[] }) {
  if (insights.length === 0) return null
  return (
    <ul className="space-y-3">
      {insights.map((insight) => {
        const tone = TONES[insight.tone]
        return (
          <li
            key={insight.id}
            className={`flex gap-4 rounded-2xl border bg-white/80 p-4 dark:bg-zinc-900/50 ${tone.ring}`}
          >
            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${tone.tile}`}>
              <Icon name={tone.icon} className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h4 className="font-semibold text-zinc-950 dark:text-white">{insight.title}</h4>
              <p className="mt-0.5 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">{insight.body}</p>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
