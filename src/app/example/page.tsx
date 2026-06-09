import Link from "next/link"
import { MarketingNav } from "@/components/marketing-nav"
import { getCatalogBills } from "@/lib/bills"
import { ensureDb } from "@/lib/db"

export const metadata = {
  title: "Example Comparison — BillTrax",
}

export default async function ExamplePage() {
  await ensureDb()

  // Use a real ingested bill if available, otherwise show a static demo
  const bills = await getCatalogBills({ congress: 119 })
  const showcaseBill = bills.find((b) => b.versions.length >= 2) ?? bills[0]

  return (
    <div className="min-h-screen bg-background">
      <MarketingNav />
      <main className="mx-auto max-w-4xl px-6 py-20">
        <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
          Live example
        </div>
        <h1 className="font-serif text-5xl font-semibold leading-tight">
          See a real bill comparison
        </h1>
        <p className="mt-4 text-lg text-muted-foreground">
          This is what BillTrax looks like in practice — every addition in green, every deletion in
          red, every moved provision labelled.
        </p>

        {showcaseBill ? (
          <div className="mt-10 rounded-xl border border-border bg-card p-8 shadow-soft">
            <div className="mb-2 font-mono text-sm text-muted-foreground">
              {showcaseBill.number} · {showcaseBill.congress}th Congress
            </div>
            <h2 className="font-serif text-2xl font-semibold">{showcaseBill.title}</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              {showcaseBill.versions.length} version
              {showcaseBill.versions.length !== 1 ? "s" : ""} available
            </p>
            <Link
              href={`/bills/${showcaseBill.id}`}
              className="mt-6 inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground hover:opacity-90"
            >
              View full comparison →
            </Link>
          </div>
        ) : (
          <div className="mt-10 rounded-xl border border-dashed border-border bg-card/50 p-16 text-center">
            <p className="text-muted-foreground">
              No bills ingested yet.{" "}
              <Link href="/bills" className="text-primary underline-offset-2 hover:underline">
                Browse the catalog
              </Link>{" "}
              once bills have been added.
            </p>
          </div>
        )}
      </main>
    </div>
  )
}
