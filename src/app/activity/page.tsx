import Link from "next/link"
import { ensureDb } from "@/lib/db"
import { SiteHeader } from "@/components/site-header"
import { getRecentPublicActivity, describeEvent } from "@/lib/public-activity"
import { MONEY_BILL_KINDS, MONEY_BILL_KIND_LABELS, type MoneyBillKind } from "@/lib/money-bills"

export const metadata = {
  title: "Activity — BillTrax",
  description: "Recent activity across every money-related bill in Congress: new bills, new versions, stage changes, and new summaries.",
}

export default async function ActivityPage({
  searchParams,
}: {
  searchParams: Promise<{ kind?: string; limit?: string }>
}) {
  await ensureDb()
  const { kind: kindParam, limit: limitParam } = await searchParams

  const kind: MoneyBillKind | undefined =
    kindParam && (MONEY_BILL_KINDS as readonly string[]).includes(kindParam)
      ? (kindParam as MoneyBillKind)
      : undefined

  const limit = limitParam ? Math.min(200, Math.max(1, parseInt(limitParam))) : 50
  const events = await getRecentPublicActivity(limit, kind ? { kind } : undefined)

  return (
    <div className="min-h-screen bg-background">
      <SiteHeader />
      <main className="mx-auto max-w-4xl px-6 py-12">
        <header className="mb-8">
          <p className="text-sm uppercase tracking-[0.18em] text-gold">119th Congress · Live</p>
          <h1 className="mt-2 font-serif text-4xl font-semibold leading-tight">Activity</h1>
          <p className="mt-2 max-w-2xl text-base text-muted-foreground">
            Every meaningful change across money-related bills in Congress: new bills introduced,
            new versions filed, stage transitions, and new plain-language summaries.
          </p>
        </header>

        <nav aria-label="Filter by kind" className="mb-8 flex flex-wrap gap-2">
          <FilterChip href="/activity" label="All" active={!kind} />
          {MONEY_BILL_KINDS.map((k) => (
            <FilterChip
              key={k}
              href={`/activity?kind=${k}`}
              label={MONEY_BILL_KIND_LABELS[k]}
              active={kind === k}
            />
          ))}
        </nav>

        {events.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-card/50 px-6 py-12 text-center text-sm text-muted-foreground">
            No activity yet{kind ? ` for ${MONEY_BILL_KIND_LABELS[kind]}` : ""}. Events appear here once
            bills are ingested and tracked.
          </div>
        ) : (
          <ol className="space-y-2">
            {events.map((e) => {
              const dateLabel = new Date(e.occurredAt).toISOString().slice(0, 10)
              return (
                <li key={e.id}>
                  <Link
                    href={`/bills/${e.billId}`}
                    className="group block rounded-md border border-transparent px-3 py-2 transition-colors hover:border-border hover:bg-secondary/40"
                  >
                    <p className="text-sm font-medium leading-snug group-hover:text-gold">
                      {describeEvent(e)}
                    </p>
                    <p className="mt-1 text-[11px] uppercase tracking-wider text-muted-foreground">
                      {dateLabel} · {e.billNumber}
                      {e.moneyBillKind ? ` · ${MONEY_BILL_KIND_LABELS[e.moneyBillKind]}` : ""}
                    </p>
                  </Link>
                </li>
              )
            })}
          </ol>
        )}
      </main>
    </div>
  )
}

function FilterChip({ href, label, active }: { href: string; label: string; active: boolean }) {
  return (
    <Link
      href={href}
      className={
        active
          ? "rounded-full bg-primary px-3 py-1 text-xs font-medium text-primary-foreground"
          : "rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-muted-foreground hover:border-border/80 hover:bg-secondary/60 hover:text-foreground"
      }
    >
      {label}
    </Link>
  )
}
