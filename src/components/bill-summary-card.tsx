import { Sparkles } from "lucide-react"
import type { BillSummary } from "@/lib/bill-summaries"

export function BillSummaryCard({ summary }: { summary: BillSummary | null }) {
  if (!summary) return null
  const date = new Date(summary.createdAt).toISOString().slice(0, 10)
  return (
    <section
      aria-label="Plain-language summary"
      className="mx-auto mb-6 max-w-6xl px-6 pt-6"
    >
      <div className="rounded-xl border border-border bg-card p-6 shadow-soft">
        <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          <Sparkles className="h-3.5 w-3.5 text-gold" />
          Plain-language summary
        </div>
        <p className="font-serif text-lg leading-relaxed text-foreground">
          {summary.summary}
        </p>
        <p className="mt-4 text-[10px] uppercase tracking-wider text-muted-foreground">
          Summary by AI · {summary.model} · {date} · prompt {summary.promptVersion}
        </p>
      </div>
    </section>
  )
}
