import Link from "next/link"
import { Activity } from "lucide-react"
import { getRecentPublicActivity, describeEvent } from "@/lib/public-activity"
import type { MoneyBillKind } from "@/lib/money-bills"

export async function PublicActivityCard({
  limit = 8,
  title = "Recent activity",
  filterKind,
  showAllLink = true,
}: {
  limit?: number
  title?: string
  filterKind?: MoneyBillKind
  showAllLink?: boolean
}) {
  const events = await getRecentPublicActivity(
    limit,
    filterKind ? { kind: filterKind } : undefined,
  )
  if (events.length === 0) return null

  return (
    <section
      aria-label={title}
      className="rounded-xl border border-border bg-card p-5 shadow-soft"
    >
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Activity className="h-4 w-4 text-gold" />
          {title}
        </div>
        {showAllLink && (
          <Link
            href="/activity"
            className="text-[10px] uppercase tracking-wider text-muted-foreground hover:text-foreground"
          >
            All activity
          </Link>
        )}
      </div>
      <ul className="space-y-2">
        {events.map((e) => {
          const label = describeEvent(e)
          const dateLabel = new Date(e.occurredAt).toISOString().slice(0, 10)
          return (
            <li key={e.id}>
              <Link
                href={`/bills/${e.billId}`}
                className="group flex items-start gap-3 rounded-md border border-transparent px-2 py-1.5 text-xs transition-colors hover:border-border hover:bg-secondary/40"
              >
                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-primary/60" />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 font-medium leading-snug text-foreground group-hover:text-gold">
                    {label}
                  </p>
                  <p className="mt-0.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                    {dateLabel} · {e.billNumber}
                  </p>
                </div>
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
