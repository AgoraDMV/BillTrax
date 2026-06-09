import { MarketingNav } from "@/components/marketing-nav"
import Link from "next/link"

export const metadata = { title: "BillTrax for Local Governments" }

export default function LocalGovernmentPage() {
  return (
    <div className="min-h-screen bg-background">
      <MarketingNav />
      <main className="mx-auto max-w-3xl px-6 py-20">
        <p className="text-sm uppercase tracking-[0.18em] text-gold">For local governments</p>
        <h1 className="mt-2 font-serif text-5xl font-semibold leading-tight">
          Know what federal funding is on the table — before the deadline.
        </h1>
        <p className="mt-6 text-lg text-muted-foreground">
          Formula grants, pass-through allocations, eligibility changes, and reporting burdens live
          inside appropriations language. BillTrax surfaces exactly what changed and why it matters
          to your budget cycle.
        </p>
        <ul className="mt-10 space-y-4 text-muted-foreground">
          <li className="flex gap-3"><span className="text-gold">→</span> Track CDBG, COPS, FEMA formula changes across bill versions</li>
          <li className="flex gap-3"><span className="text-gold">→</span> Compare House vs. Senate appropriations side-by-side</li>
          <li className="flex gap-3"><span className="text-gold">→</span> Annotate provisions that affect your jurisdiction</li>
        </ul>
        <Link
          href="/register"
          className="mt-10 inline-flex rounded-md bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground hover:opacity-90"
        >
          Start tracking →
        </Link>
      </main>
    </div>
  )
}
