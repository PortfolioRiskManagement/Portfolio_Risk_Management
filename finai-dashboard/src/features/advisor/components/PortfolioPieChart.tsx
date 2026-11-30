const COLORS = ["#3b82f6", "#8b5cf6", "#10b981", "#f59e0b", "#ec4899", "#14b8a6", "#f97316", "#6366f1"]

type Slice = { label: string; value: number }

/** Donut of where the money is. Works for a single holding (full ring) and ignores zero values. */
export default function PortfolioPieChart({ slices }: { slices: Slice[] }) {
  const items = slices.filter((s) => Number.isFinite(s.value) && s.value > 0)
  const total = items.reduce((sum, s) => sum + s.value, 0)
  if (total <= 0) return null

  const radius = 80
  const circumference = 2 * Math.PI * radius
  let offset = 0

  return (
    <div className="flex flex-col items-center gap-6">
      <svg viewBox="0 0 200 200" className="h-44 w-44 shrink-0 -rotate-90" role="img" aria-label="Allocation by holding">
        <circle cx="100" cy="100" r={radius} fill="none" strokeWidth="28" className="stroke-zinc-100 dark:stroke-white/[0.06]" />
        {items.map((s, i) => {
          const length = (s.value / total) * circumference
          const dash = `${Math.max(0, length - (items.length > 1 ? 2 : 0))} ${circumference}`
          const el = (
            <circle
              key={s.label}
              cx="100"
              cy="100"
              r={radius}
              fill="none"
              stroke={COLORS[i % COLORS.length]}
              strokeWidth="28"
              strokeDasharray={dash}
              strokeDashoffset={-offset}
            />
          )
          offset += length
          return el
        })}
      </svg>
      <ul className="grid w-full grid-cols-2 gap-x-6 gap-y-2">
        {items.map((s, i) => (
          <li key={s.label} className="flex items-center gap-2 text-sm">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
            <span className="truncate font-medium text-zinc-900 dark:text-zinc-100">{s.label}</span>
            <span className="ml-auto tabular-nums text-zinc-500 dark:text-zinc-400">{((s.value / total) * 100).toFixed(1)}%</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
