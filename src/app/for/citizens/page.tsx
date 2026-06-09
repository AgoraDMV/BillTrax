import { MarketingNav } from "@/components/marketing-nav"
import Link from "next/link"

export const metadata = { title: "BillTrax for Citizens" }

export default function CitizensPage() {
  return (
    <div className="min-h-screen bg-background">
      <MarketingNav />
      <main className="mx-auto max-w-3xl px-6 py-20">
        <p className="text-sm uppercase tracking-[0.18em] text-gold">For citizens & journalists</p>
        <h1 className="mt-2 font-serif text-5xl font-semibold leading-tight">
          The public record, made readable.
        </h1>
        <p className="mt-6 text-lg text-muted-foreground">
          No account needed to read and compare bills. BillTrax is built on the principle that
          legislative text should be accessible to everyone — not just lobbyists with expensive
          subscriptions.
        </p>
        <ul className="mt-10 space-y-4 text-muted-foreground">
          <li className="flex gap-3"><span className="text-gold">→</span> Browse the full catalog anonymously</li>
          <li className="flex gap-3"><span className="text-gold">→</span> Compare any two versions side-by-side</li>
          <li className="flex gap-3"><span className="text-gold">→</span> Create a free account to track the bills that matter to you</li>
        </ul>
        <div className="mt-10 flex gap-3">
          <Link
            href="/bills"
            className="inline-flex rounded-md border border-border px-5 py-2.5 text-sm font-medium hover:bg-secondary"
          >
            Browse bills
          </Link>
          <Link
            href="/register"
            className="inline-flex rounded-md bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground hover:opacity-90"
          >
            Get a free account →
          </Link>
        </div>
      </main>
    </div>
  )
}
