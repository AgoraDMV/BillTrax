import { MarketingNav } from "@/components/marketing-nav"
import Link from "next/link"

export const metadata = { title: "BillTrax for Industry" }

export default function IndustryPage() {
  return (
    <div className="min-h-screen bg-background">
      <MarketingNav />
      <main className="mx-auto max-w-3xl px-6 py-20">
        <p className="text-sm uppercase tracking-[0.18em] text-gold">For industry</p>
        <h1 className="mt-2 font-serif text-5xl font-semibold leading-tight">
          Procurement posture changes before the award.
        </h1>
        <p className="mt-6 text-lg text-muted-foreground">
          Program office priorities, set-asides, and acquisition policy riders are embedded in
          appropriations. BillTrax gives your BD team early visibility into what&apos;s changing.
        </p>
        <ul className="mt-10 space-y-4 text-muted-foreground">
          <li className="flex gap-3"><span className="text-gold">→</span> Track DoD, DHS, and civilian agency accounts</li>
          <li className="flex gap-3"><span className="text-gold">→</span> Spot set-aside or reporting changes before RFP release</li>
          <li className="flex gap-3"><span className="text-gold">→</span> Compare year-over-year funding trends by program</li>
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
