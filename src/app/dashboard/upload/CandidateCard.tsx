"use client"

import { ChevronDown } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import type { BillCandidate } from "@/lib/bill-identify"

// ---------------------------------------------------------------------------
// Bill type display formatting
// ---------------------------------------------------------------------------

function formatBillType(billType: string): string {
  switch (billType.toUpperCase()) {
    case "HR":     return "H.R."
    case "S":      return "S."
    case "HJRES":  return "H.J.Res."
    case "SJRES":  return "S.J.Res."
    case "HCONRES": return "H.Con.Res."
    case "SCONRES": return "S.Con.Res."
    case "HRES":   return "H.Res."
    case "SRES":   return "S.Res."
    default:       return billType
  }
}

function formatOrdinal(n: number): string {
  const s = ["th", "st", "nd", "rd"]
  const v = n % 100
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0])
}

// ---------------------------------------------------------------------------
// Signal row helpers
// ---------------------------------------------------------------------------

function SignalRow({
  label,
  detail,
  score,
}: {
  label: string
  detail: string
  score: number
}) {
  const pct = Math.round(score * 100)
  return (
    <li className="flex items-start gap-2 text-xs">
      <span
        className={cn(
          "mt-0.5 inline-block h-2 w-2 shrink-0 rounded-full",
          score >= 0.8
            ? "bg-green-500"
            : score >= 0.4
            ? "bg-amber-400"
            : "bg-muted-foreground/30"
        )}
      />
      <span>
        <span className="font-medium">{label}:</span> {detail}{" "}
        <span className="text-muted-foreground">({pct}%)</span>
      </span>
    </li>
  )
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

export interface CandidateCardProps {
  candidate: BillCandidate
  isHigh: boolean   // confidence >= 0.85
  isMedium: boolean // 0.55 <= confidence < 0.85
  selected: boolean
  onSelect: () => void
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function CandidateCard({
  candidate,
  isHigh,
  isMedium,
  selected,
  onSelect,
}: CandidateCardProps) {
  const { billType, number, congress, title, confidence, signals } = candidate

  const displayBillNum = `${formatBillType(billType)} ${number}`
  const displayCongress = `${formatOrdinal(congress)} Congress`

  const confidenceLabel = isHigh
    ? "High confidence match"
    : isMedium
    ? "Possible match — confirm if this is your bill"
    : "Low confidence"

  // Build friendly signal list (skip zero-score entries)
  const signalItems: Array<{ label: string; detail: string; score: number }> = []

  if (signals.billNumberMatch && signals.billNumberMatch.score > 0) {
    signalItems.push({
      label: "Bill number",
      detail: `${signals.billNumberMatch.found} matched`,
      score: signals.billNumberMatch.score,
    })
  }
  if (signals.titleSimilarity && signals.titleSimilarity.score > 0) {
    signalItems.push({
      label: "Title similarity",
      detail: `${Math.round(signals.titleSimilarity.score * 100)}% token overlap`,
      score: signals.titleSimilarity.score,
    })
  }
  if (signals.congressMatch && signals.congressMatch.score > 0) {
    signalItems.push({
      label: "Congress",
      detail: `${displayCongress} matched`,
      score: signals.congressMatch.score,
    })
  }
  if (signals.sponsorMatch && signals.sponsorMatch.score > 0) {
    signalItems.push({
      label: "Sponsor",
      detail: `${signals.sponsorMatch.found} matched`,
      score: signals.sponsorMatch.score,
    })
  }
  if (signals.sectionHeadingOverlap && signals.sectionHeadingOverlap.score > 0) {
    const { matched, total } = signals.sectionHeadingOverlap
    signalItems.push({
      label: "Section headings",
      detail: `${matched} of ${total} headings matched`,
      score: signals.sectionHeadingOverlap.score,
    })
  }

  return (
    <div
      role="radio"
      aria-checked={selected}
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") onSelect() }}
      className={cn(
        "cursor-pointer rounded-xl border p-4 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        selected
          ? "border-primary bg-primary/5"
          : isHigh
          ? "border-primary/40 bg-primary/[0.03] hover:bg-primary/5"
          : "border-border bg-background hover:bg-secondary/40"
      )}
    >
      {/* Header row */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          {/* Radio dot */}
          <div
            className={cn(
              "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
              selected
                ? "border-primary bg-primary"
                : "border-muted-foreground/40 bg-background"
            )}
          >
            {selected && (
              <div className="h-1.5 w-1.5 rounded-full bg-primary-foreground" />
            )}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-semibold text-foreground">
                {displayBillNum}
              </span>
              <span className="text-xs text-muted-foreground">{displayCongress}</span>
              {isHigh && (
                <Badge className="bg-primary/15 text-primary border-primary/30 text-[10px] uppercase tracking-wider px-1.5 py-0">
                  Match
                </Badge>
              )}
            </div>
            <p className="mt-0.5 text-sm text-foreground/80 leading-snug line-clamp-2">
              {title}
            </p>
          </div>
        </div>
      </div>

      {/* Confidence label */}
      <p
        className={cn(
          "mt-2 ml-6 text-xs",
          isHigh
            ? "text-primary font-medium"
            : isMedium
            ? "text-amber-700 dark:text-amber-400"
            : "text-muted-foreground"
        )}
      >
        {confidenceLabel}
      </p>

      {/* "Why this match?" disclosure */}
      {signalItems.length > 0 && (
        <details className="ml-6 mt-2 group" onClick={(e) => e.stopPropagation()}>
          <summary className="flex cursor-pointer list-none items-center gap-1 text-xs text-primary hover:underline underline-offset-2 select-none">
            Why this match?
            <ChevronDown className="h-3 w-3 transition-transform group-open:rotate-180" />
          </summary>
          <ul className="mt-2 space-y-1.5 rounded-md bg-muted/40 px-3 py-2">
            {signalItems.map((item) => (
              <SignalRow
                key={item.label}
                label={item.label}
                detail={item.detail}
                score={item.score}
              />
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
