import { Link } from "react-router-dom"
import Icon from "./Icon"

interface Props {
  /** What the page would show once there are holdings, e.g. "risk analysis". */
  feature?: string
  className?: string
}

/** Shown wherever a page needs holdings and the user has none yet: connect a brokerage or add them by hand. */
export default function EmptyPortfolio({ feature, className = "" }: Props) {
  return (
    <div
      className={`flex flex-col items-center rounded-2xl border border-dashed border-zinc-300 bg-white/60 px-6 py-14 text-center dark:border-white/[0.1] dark:bg-zinc-900/40 ${className}`}
    >
      <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-500 via-indigo-500 to-purple-500 text-white shadow-lg shadow-indigo-500/25">
        <Icon name="portfolio" className="h-6 w-6" />
      </span>
      <h3 className="text-lg font-semibold text-zinc-950 dark:text-white">No holdings yet</h3>
      <p className="mt-1 max-w-md text-sm text-zinc-500 dark:text-zinc-400">
        {feature ? `To see your ${feature}, ` : "To get started, "}
        connect your brokerage account or add the investments you hold.
      </p>
      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <Link
          to="/connections"
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 transition-transform hover:-translate-y-0.5"
        >
          <Icon name="link" className="h-4 w-4" />
          Connect an account
        </Link>
        <Link
          to="/portfolio/add"
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-800 transition-colors hover:bg-zinc-50 dark:border-white/[0.1] dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
        >
          <Icon name="plus" className="h-4 w-4" />
          Add a holding
        </Link>
      </div>
    </div>
  )
}
