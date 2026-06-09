import Link from "next/link"
import { CalendarDays, FileText, Landmark } from "lucide-react"
import { getCatalogBills } from "@/lib/bills"
import { ensureDb } from "@/lib/db"
import { formatDate } from "@/lib/utils"
import { Badge } from "@/components/ui/badge"
import { SectionSearch } from "./SectionSearch"
import type { Bill } from "@/types"

export const metadata = {
  title: "Browse Bills — BillTrax",
  description: "Browse and compare congressional bills in the public catalog.",
}

export default async function CatalogPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; congress?: string; chamber?: string; enacted?: string }>
}) {
  await ensureDb()
  const { q, congress, chamber, enacted } = await searchParams
  const enactedOnly = enacted === "true"

  const bills = await getCatalogBills({
    query: q,
    congress: congress ? parseInt(congress) : undefined,
    chamber,
    enactedOnly,
  })

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border/70 bg-card/50">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link href="/" className="flex items-center gap-2 font-serif text-xl font-semibold">
            <Landmark className="h-5 w-5 text-gold" /> BillTrax
          </Link>
          <div className="flex items-center gap-3">
            <Link href="/login" className="text-sm text-muted-foreground hover:text-foreground">
              Sign in
            </Link>
            <Link
              href="/register"
              className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground hover:opacity-90"
            >
              Get started free
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-12">
        <div className="mb-8">
          <h1 className="font-serif text-4xl font-semibold">Bill catalog</h1>
          <p className="mt-2 text-muted-foreground">
            Public record. No account needed to read and compare.
          </p>
        </div>

        <form method="GET" className="mb-6 flex gap-3">
          <input
            name="q"
            defaultValue={q ?? ""}
            placeholder="Search bills by title or number…"
            className="flex-1 rounded-md border border-border bg-background px-4 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
          />
          <button
            type="submit"
            className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground"
          >
            Search
          </button>
        </form>

        {/* Phase O.5 — enacted filter toggle */}
        <div className="mb-6 flex flex-wrap items-center gap-2">
          <Link
            href="/bills"
            className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
              !enactedOnly
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-card text-muted-foreground hover:text-foreground"
            }`}
          >
            All bills
          </Link>
          <Link
            href="/bills?enacted=true"
            className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
              enactedOnly
                ? "bg-emerald-600 text-white"
                : "border border-border bg-card text-muted-foreground hover:text-foreground"
            }`}
          >
            Enacted only
          </Link>
        </div>

        <div className="mb-8">
          <SectionSearch defaultCongress={congress ? parseInt(congress) : undefined} />
        </div>

        {bills.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-card/50 p-16 text-center">
            <FileText className="mx-auto mb-3 h-10 w-10 text-muted-foreground/50" />
            <h2 className="font-serif text-xl font-semibold">No bills yet</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Bills appear here once ingested from Congress.gov.
            </p>
          </div>
        ) : (
          <ul className="space-y-4">
            {bills.map((b) => (
              <li key={b.id}>
                <BillCard bill={b} />
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  )
}

function BillCard({ bill }: { bill: Bill }) {
  const today = new Date().toISOString().slice(0, 10)
  return (
    <Link
      href={`/bills/${bill.id}`}
      className="group block rounded-xl border border-border bg-card p-5 shadow-soft transition-all hover:-translate-y-0.5 hover:border-border/80 hover:shadow-elevated"
    >
      <div className="flex items-start gap-4">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-secondary font-mono text-xs font-semibold text-primary">
          {bill.chamber === "house" ? "H" : "S"}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-medium text-muted-foreground">
              {bill.number}
            </span>
            <Badge variant="outline" className="text-[10px] uppercase tracking-wider">
              {bill.chamber === "house" ? "House" : "Senate"}
            </Badge>
            {/* Phase O.1 — ENACTED badge */}
            {bill.publicLawNumber && (
              <Badge className="border-transparent bg-emerald-100 text-[10px] uppercase tracking-wider text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-900/40 dark:text-emerald-200">
                Enacted · PL {bill.publicLawNumber}
              </Badge>
            )}
            {bill.versions.length > 1 && (
              <Badge className="border-transparent bg-gold/20 text-[10px] uppercase tracking-wider text-gold-foreground hover:bg-gold/20">
                {bill.versions.length} versions
              </Badge>
            )}
          </div>
          <h2 className="mt-1 font-serif text-lg font-semibold leading-snug">{bill.title}</h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <span>{bill.sponsor}</span>
            <span className="flex items-center gap-1">
              <CalendarDays className="h-3 w-3" />{" "}
              {formatDate(bill.introduced ?? today, { month: "long", day: "numeric", year: "numeric" })}
            </span>
          </div>
        </div>
      </div>
    </Link>
  )
}
