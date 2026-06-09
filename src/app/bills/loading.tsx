import { Landmark } from "lucide-react"
import Link from "next/link"

export default function BillsLoading() {
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border/70 bg-card/50">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link href="/" className="flex items-center gap-2 font-serif text-xl font-semibold">
            <Landmark className="h-5 w-5 text-gold" /> BillTrax
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-12">
        <div className="mb-8 animate-pulse">
          <div className="h-10 w-48 rounded-lg bg-muted" />
          <div className="mt-2 h-4 w-72 rounded bg-muted" />
        </div>
        <div className="mb-8 flex gap-3 animate-pulse">
          <div className="h-10 flex-1 rounded-md bg-muted" />
          <div className="h-10 w-20 rounded-md bg-muted" />
        </div>
        <ul className="space-y-4">
          {[...Array(4)].map((_, i) => (
            <li key={i} className="animate-pulse rounded-xl border border-border bg-card p-5 shadow-soft">
              <div className="flex items-start gap-4">
                <div className="h-12 w-12 shrink-0 rounded-md bg-muted" />
                <div className="flex-1 space-y-2">
                  <div className="flex gap-2">
                    <div className="h-4 w-16 rounded bg-muted" />
                    <div className="h-4 w-12 rounded bg-muted" />
                  </div>
                  <div className="h-5 w-3/4 rounded bg-muted" />
                  <div className="h-3 w-1/2 rounded bg-muted" />
                </div>
              </div>
            </li>
          ))}
        </ul>
      </main>
    </div>
  )
}
