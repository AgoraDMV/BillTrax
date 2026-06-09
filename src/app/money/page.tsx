import { ensureDb } from "@/lib/db"
import {
  getMoneyBills,
  getAppropriationsGrid,
  getEnactedAppropriationsCount,
} from "@/lib/bills"
import { SiteHeader } from "@/components/site-header"
import { AppropriationsGrid } from "@/components/appropriations-grid"
import { MoneySection } from "@/components/money-section"
import { PublicActivityCard } from "@/components/public-activity-card"

export const metadata = {
  title: "Federal Money — BillTrax",
  description:
    "Live status of every money-moving bill in the current Congress: regular appropriations, continuing resolutions, supplementals, reconciliation, and NDAA.",
}

const CURRENT_CONGRESS = 119

export default async function MoneyPage() {
  await ensureDb()

  const [byKind, grid, enactedCount] = await Promise.all([
    getMoneyBills({ congress: CURRENT_CONGRESS }),
    getAppropriationsGrid({ congress: CURRENT_CONGRESS }),
    getEnactedAppropriationsCount({ congress: CURRENT_CONGRESS }),
  ])

  // Active funding vehicles: continuing resolutions + omnibus + supplementals + rescissions.
  // These are the vehicles that actually fund the government when regular bills don't pass.
  const activeVehicles = [
    ...byKind.continuing_resolution,
    ...byKind.omnibus,
    ...byKind.supplemental,
    ...byKind.rescission,
  ]

  return (
    <div className="min-h-screen bg-background">
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-6 py-12">
        <header className="mb-10" id="top">
          <p className="text-sm uppercase tracking-[0.18em] text-gold">
            119th Congress · Live
          </p>
          <h1 className="mt-2 font-serif text-4xl font-semibold leading-tight md:text-5xl">
            Federal Money
          </h1>
          <p className="mt-3 max-w-3xl text-base text-muted-foreground">
            Every bill moving money through Congress. Regular appropriations, the vehicles
            that actually become law (CRs and omnibus packages), supplementals, reconciliation,
            and defense authorization — tracked through every legislative stage.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
            <span className="rounded-full border border-border bg-card px-3 py-1 font-mono text-xs">
              {enactedCount.enacted} of {enactedCount.total} regular bills enacted
            </span>
            <span className="rounded-full border border-border bg-card px-3 py-1 font-mono text-xs">
              {activeVehicles.length} active funding vehicle{activeVehicles.length === 1 ? "" : "s"}
            </span>
            <span className="rounded-full border border-border bg-card px-3 py-1 font-mono text-xs">
              {byKind.ndaa.length} NDAA bill{byKind.ndaa.length === 1 ? "" : "s"}
            </span>
          </div>
        </header>

        <div className="grid gap-8 lg:grid-cols-[1fr_280px]">
          <div>
            <section className="mb-12" id="regular-appropriations">
              <header className="mb-4">
                <h2 className="font-serif text-2xl font-semibold">Regular Appropriations FY2026</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  The 12 annual appropriations bills — what Congress is supposed to pass each year.
                </p>
              </header>
              <AppropriationsGrid rows={grid} />
            </section>

            <MoneySection
              title="Active Funding Vehicles"
              description="The bills that actually keep the government funded — continuing resolutions, consolidated packages, and supplementals. These are usually what becomes law when the 12 regular bills don't pass on time."
              bills={activeVehicles}
              showKind
              emptyHint="No active funding vehicles tracked yet. CRs and omnibus bills appear here once introduced."
            />

            <MoneySection
              title="Defense Authorization (NDAA)"
              description="The NDAA authorizes defense spending levels but does NOT appropriate the money. Actual money flows through the Defense Appropriations bill in the regular grid above."
              bills={byKind.ndaa}
              emptyHint="No NDAA tracked yet for this Congress."
            />

            <MoneySection
              title="Reconciliation"
              description="Budget reconciliation bills change tax law and mandatory spending under expedited Senate procedures. They are not annual appropriations."
              bills={byKind.reconciliation}
              emptyHint="No reconciliation bills tracked yet for this Congress."
            />

            <MoneySection
              title="Other Money Bills"
              description="Other bills referred to the appropriations committee that don't fit the major categories — technical corrections, rescission packages, etc."
              bills={byKind.other_money}
              emptyHint="Nothing in this catch-all category right now."
            />
          </div>

          <aside className="space-y-6">
            <PublicActivityCard limit={10} />
          </aside>
        </div>
      </main>
    </div>
  )
}
