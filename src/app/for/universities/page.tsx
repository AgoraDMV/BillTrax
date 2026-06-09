import { MarketingNav } from "@/components/marketing-nav"
import Link from "next/link"

export const metadata = { title: "BillTrax for Universities" }

export default function UniversitiesPage() {
  return (
    <div className="min-h-screen bg-background">
      <MarketingNav />
      <main className="mx-auto max-w-3xl px-6 py-20">
        <p className="text-sm uppercase tracking-[0.18em] text-gold">For universities</p>
        <h1 className="mt-2 font-serif text-5xl font-semibold leading-tight">
          Research funding starts in the bill text.
        </h1>
        <p className="mt-6 text-lg text-muted-foreground">
          NIH, NSF, DOE, and DOD research accounts are appropriated line by line. BillTrax lets
          your research office track account-level changes as the bill moves through Congress.
        </p>
        <ul className="mt-10 space-y-4 text-muted-foreground">
          <li className="flex gap-3"><span className="text-gold">→</span> Monitor research agency accounts from introduction to law</li>
          <li className="flex gap-3"><span className="text-gold">→</span> Tag topics like &quot;indirect cost rates&quot; or &quot;student aid&quot;</li>
          <li className="flex gap-3"><span className="text-gold">→</span> Share annotated comparisons with compliance teams</li>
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
