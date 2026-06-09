import { ArrowLeft, Landmark } from "lucide-react"
import Link from "next/link"

export default function BillDetailLoading() {
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border/70 bg-card/50">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link href="/" className="flex items-center gap-2 font-serif text-xl font-semibold">
            <Landmark className="h-5 w-5 text-gold" /> BillTrax
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-10">
        <Link href="/bills" className="mb-6 flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Browse bills
        </Link>

        {/* Bill header skeleton */}
        <div className="animate-pulse">
          <div className="flex items-start gap-4">
            <div className="h-12 w-12 shrink-0 rounded-md bg-muted" />
            <div className="flex-1 space-y-3">
              <div className="flex gap-2">
                <div className="h-4 w-20 rounded bg-muted" />
                <div className="h-4 w-16 rounded bg-muted" />
              </div>
              <div className="h-8 w-3/4 rounded bg-muted" />
              <div className="h-4 w-1/2 rounded bg-muted" />
            </div>
          </div>

          {/* Progress bar skeleton */}
          <div className="mt-8 h-16 w-full rounded-xl bg-muted" />

          {/* Tab bar skeleton */}
          <div className="mt-10 flex gap-2">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="h-9 w-24 rounded-md bg-muted" />
            ))}
          </div>

          {/* Compare content skeleton */}
          <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_300px]">
            <div className="space-y-4">
              <div className="h-20 rounded-xl bg-muted" />
              <div className="h-96 rounded-xl bg-muted" />
            </div>
            <div className="space-y-4">
              <div className="h-40 rounded-xl bg-muted" />
              <div className="h-32 rounded-xl bg-muted" />
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}
