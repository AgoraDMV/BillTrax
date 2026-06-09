"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { ChevronDown, ChevronUp, Info, Loader2, Search, X } from "lucide-react"
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso"
import type { SectionDiff, SectionDiffItem } from "@/lib/section-diff"
import type { VersionKind } from "@/lib/version-kind"

const POLL_INTERVAL_MS = 1500
const POLL_TIMEOUT_MS = 5 * 60 * 1000
const PAGE_LIMIT = 25

interface Props {
  billId: string
  fromId: string
  toId: string
  fromKind?: VersionKind | null
  toKind?: VersionKind | null
  fromLabel?: string
  toLabel?: string
  fromSource?: "congress" | "upload" | "govinfo" | "govinfo-pdf" | null
  toSource?: "congress" | "upload" | "govinfo" | "govinfo-pdf" | null
  /** γ.7.4 — pair type from getBestDiffPair, drives the comparison banner. */
  pairType?: "pdf-pdf" | "pdf-xml" | "xml-xml"
}

type Phase = "idle" | "queued" | "running" | "loaded" | "error" | "timeout"
type Mode = "changed" | "all"

/**
 * Inline-text Compare view for large bills.
 *
 * Renders the bill as continuous flowing serif text in document order. Each
 * section opens with a run-in heading (`SEC. 101. SHORT TITLE.—`) and is
 * indented by its `matchPath` depth, mirroring how a printed bill PDF reads.
 * Word-level diffs are inline `<ins>`/`<del>` spans inside the section body
 * (data from `wordSegments` precomputed by the Python engine).
 *
 * Virtuoso `useWindowScroll` keeps only ~30 sections mounted at once so a
 * 4,757-section bill stays interactive. Cursor pagination (`after_seq`)
 * appends pages as the user scrolls toward the bottom.
 *
 * Two modes:
 *   "changed" — filter=changed (default). Smaller payload, faster.
 *   "all"     — filter=all + include_full_bodies. Whole bill, unchanged
 *               sections dimmed. Required for on-page search to cover the
 *               full document.
 *
 * On cache miss the diff route returns 202 + jobId; we poll the diff-job
 * until done, then refetch.
 */
export function SectionDiffEmbed({ billId, fromId, toId, fromKind, toKind, fromLabel, toLabel, fromSource, toSource, pairType = "xml-xml" }: Props) {
  const [mode, setMode] = useState<Mode>("changed")
  const [phase, setPhase] = useState<Phase>("idle")
  const [items, setItems] = useState<SectionDiffItem[]>([])
  const [summary, setSummary] = useState<SectionDiff["summary"] | null>(null)
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [queuedAhead, setQueuedAhead] = useState(0)

  const [searchOpen, setSearchOpen] = useState(false)
  const [searchInput, setSearchInput] = useState("")
  const [searchActive, setSearchActive] = useState("")
  const [currentMatch, setCurrentMatch] = useState(0)

  const cancelKeyRef = useRef<string>("")
  const virtuosoRef = useRef<VirtuosoHandle>(null)

  useEffect(() => {
    const key = `${fromId}:${toId}:${mode}`
    cancelKeyRef.current = key
    let cancelled = false
    let pollTimer: ReturnType<typeof setTimeout> | null = null

    setPhase("idle")
    setItems([])
    setSummary(null)
    setHasMore(false)
    setErrorMsg(null)
    setCurrentMatch(0)

    const fullParam = mode === "all" ? "&full=1" : ""
    const filterParam = mode === "all" ? "all" : "changed"

    const fetchFirstPage = async () => {
      const r = await fetch(
        `/api/bills/${billId}/diff?from=${encodeURIComponent(fromId)}&to=${encodeURIComponent(toId)}&mode=async&limit=${PAGE_LIMIT}&filter=${filterParam}${fullParam}`
      )
      if (cancelled || cancelKeyRef.current !== key) return
      if (r.status === 202) {
        const body = (await r.json()) as { status: "queued" | "running"; jobId: string }
        setPhase(body.status)
        pollJob(body.jobId)
        return
      }
      if (!r.ok) {
        const body = await r.json().catch(() => ({}))
        setErrorMsg(body.error ?? `HTTP ${r.status}`)
        setPhase("error")
        return
      }
      const body = (await r.json()) as { diff: SectionDiff }
      setItems(body.diff.items)
      setSummary(body.diff.summary)
      setHasMore(body.diff.hasMore)
      setPhase("loaded")
    }

    const pollJob = (jobId: string) => {
      const start = Date.now()
      const tick = async () => {
        if (cancelled || cancelKeyRef.current !== key) return
        if (Date.now() - start > POLL_TIMEOUT_MS) {
          setPhase("timeout")
          return
        }
        try {
          const r = await fetch(`/api/diff-jobs/${jobId}`)
          if (cancelled || cancelKeyRef.current !== key) return
          if (!r.ok) {
            setErrorMsg(`Job poll failed: HTTP ${r.status}`)
            setPhase("error")
            return
          }
          const body = (await r.json()) as {
            status: "queued" | "running" | "done" | "error"
            diffId: string | null
            error: string | null
            queuedAhead: number
          }
          setQueuedAhead(body.queuedAhead)
          if (body.status === "done") {
            await fetchFirstPage()
            return
          }
          if (body.status === "error") {
            setErrorMsg(body.error ?? "Diff job failed")
            setPhase("error")
            return
          }
          setPhase(body.status)
          pollTimer = setTimeout(tick, POLL_INTERVAL_MS)
        } catch (e) {
          if (cancelled || cancelKeyRef.current !== key) return
          setErrorMsg(e instanceof Error ? e.message : "Network error")
          setPhase("error")
        }
      }
      tick()
    }

    fetchFirstPage().catch((e) => {
      if (cancelled || cancelKeyRef.current !== key) return
      setErrorMsg(e instanceof Error ? e.message : "Network error")
      setPhase("error")
    })

    return () => {
      cancelled = true
      if (pollTimer) clearTimeout(pollTimer)
    }
  }, [billId, fromId, toId, mode])

  const loadMore = async () => {
    if (!hasMore || loadingMore || items.length === 0) return
    setLoadingMore(true)
    try {
      const lastSeq = items[items.length - 1].seq
      const fullParam = mode === "all" ? "&full=1" : ""
      const filterParam = mode === "all" ? "all" : "changed"
      const r = await fetch(
        `/api/bills/${billId}/diff?from=${encodeURIComponent(fromId)}&to=${encodeURIComponent(toId)}&after_seq=${lastSeq}&limit=${PAGE_LIMIT}&filter=${filterParam}${fullParam}`
      )
      if (!r.ok) return
      const body = (await r.json()) as { diff: SectionDiff }
      setItems((prev) => [...prev, ...body.diff.items])
      setHasMore(body.diff.hasMore)
    } finally {
      setLoadingMore(false)
    }
  }

  // Build a list of (item-index, char-offset, char-length) for every match
  // of the active search query across all rendered section text.
  const matches = useMemo(() => {
    if (!searchActive) return [] as { idx: number; sectionId: string }[]
    const needle = normalize(searchActive)
    if (!needle) return []
    const hits: { idx: number; sectionId: string }[] = []
    for (let i = 0; i < items.length; i++) {
      const hay = sectionPlainText(items[i])
      if (normalize(hay).includes(needle)) hits.push({ idx: i, sectionId: items[i].id })
    }
    return hits
  }, [items, searchActive])

  // Whenever currentMatch changes, scroll Virtuoso to it.
  useEffect(() => {
    if (matches.length === 0) return
    const target = matches[Math.max(0, Math.min(currentMatch, matches.length - 1))]
    virtuosoRef.current?.scrollToIndex({ index: target.idx, align: "center", behavior: "smooth" })
  }, [currentMatch, matches])

  const goPrev = () => setCurrentMatch((c) => (c - 1 + matches.length) % matches.length)
  const goNext = () => setCurrentMatch((c) => (c + 1) % matches.length)

  if (phase === "queued" || phase === "running" || phase === "idle") {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-border bg-card p-8 text-sm text-muted-foreground shadow-soft">
        <Loader2 className="h-4 w-4 animate-spin" />
        {phase === "queued"
          ? `Preparing comparison… ${queuedAhead > 0 ? `(${queuedAhead} ahead in queue)` : ""}`
          : phase === "running"
          ? "Computing section diff…"
          : "Starting…"}
      </div>
    )
  }
  if (phase === "timeout") {
    return (
      <div className="rounded-xl border border-border bg-card p-8 text-sm text-muted-foreground shadow-soft">
        Comparison is taking longer than expected. Try the Sections tab, or reload this page in a minute.
      </div>
    )
  }
  if (phase === "error") {
    return (
      <div className="rounded-xl border border-diff-remove bg-diff-remove/10 p-8 text-sm text-diff-remove-foreground shadow-soft">
        Section diff failed: {errorMsg ?? "unknown error"}
      </div>
    )
  }
  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-card p-8 text-sm text-muted-foreground shadow-soft">
        {mode === "changed" ? "No changed sections between these two versions." : "No sections found."}
      </div>
    )
  }

  const PROCEDURAL_KINDS = new Set<string>(["procedural_amendments", "procedural_summary"])
  const proceduralSide =
    fromKind && PROCEDURAL_KINDS.has(fromKind) ? { label: fromLabel ?? "Base version", kind: fromKind }
    : toKind && PROCEDURAL_KINDS.has(toKind)   ? { label: toLabel   ?? "New version",  kind: toKind }
    : null

  // Source-mix banner for pairs that involve uploaded PDFs.
  const fromIsUpload = fromSource === "upload"
  const toIsUpload = toSource === "upload"
  const bothUpload = fromIsUpload && toIsUpload

  return (
    <>
      {/* γ.7.6 — pairType banner: pdf-pdf / pdf-xml / xml-xml */}
      {pairType === "pdf-pdf" && (
        <div className="mb-4 flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Comparing your PDF upload against the Congress.gov PDF for the same version.
            Both sides have been normalized identically.
          </span>
        </div>
      )}
      {pairType === "pdf-xml" && (
        <div className="mb-4 flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Comparing your PDF upload against the Congress.gov XML. The govinfo PDF was not
            available; some differences below may reflect formatting rather than content changes.
          </span>
        </div>
      )}
      {/* γ.4 — both-upload banner (not replaced by pairType, separate code path) */}
      {bothUpload && (
        <div className="mb-4 flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Comparing two PDF uploads. Both sides have been normalized; minor extraction
            differences may appear as diff noise.
          </span>
        </div>
      )}

      {/* Procedural-version warning banner */}
      {proceduralSide && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
          <span className="font-semibold">⚠ Misleading comparison.</span>{" "}
          &ldquo;{proceduralSide.label}&rdquo; is an edit-instructions document, not full bill text.
          The diff measures a full bill against a procedural amendment document — most &ldquo;removed&rdquo; sections
          were not deleted; they simply are not present in the amendment file.
          Select two full-text versions to see how the bill actually changed.
        </div>
      )}

      {/* Toolbar */}
      <div className="mb-4 flex flex-wrap items-center gap-2 text-xs">
        {summary && (
          <>
            <span className="rounded-md bg-diff-add px-2 py-1 font-medium text-diff-add-foreground">
              +{summary.added} added
            </span>
            <span className="rounded-md bg-diff-remove px-2 py-1 font-medium text-diff-remove-foreground">
              −{summary.removed} removed
            </span>
            <span className="rounded-md bg-diff-modify px-2 py-1 font-medium text-diff-modify-foreground">
              ~{summary.modified} modified
            </span>
            {summary.moved > 0 && (
              <span className="rounded-md bg-diff-modify/50 px-2 py-1 font-medium">
                ↔{summary.moved} moved
              </span>
            )}
          </>
        )}
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMode(mode === "changed" ? "all" : "changed")}
            className="rounded-md border border-border bg-card px-2 py-1 text-xs font-medium hover:bg-muted"
            title={mode === "all" ? "Show only changed sections (faster)" : "Show every section including unchanged"}
          >
            {mode === "all" ? "Hide unchanged" : "Load all text"}
          </button>
          <button
            type="button"
            onClick={() => setSearchOpen((s) => !s)}
            className="flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-xs font-medium hover:bg-muted"
          >
            <Search className="h-3 w-3" /> Search
          </button>
        </div>
      </div>

      {/* Search bar */}
      {searchOpen && (
        <div className="mb-3 flex items-center gap-2 rounded-md border border-border bg-card p-2 shadow-soft">
          <Search className="h-4 w-4 text-muted-foreground" />
          <input
            autoFocus
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                if (e.shiftKey) goPrev()
                else if (searchActive === searchInput) goNext()
                else { setSearchActive(searchInput); setCurrentMatch(0) }
              } else if (e.key === "Escape") {
                setSearchOpen(false); setSearchInput(""); setSearchActive("")
              }
            }}
            placeholder="Find in this comparison… (Enter to search, Shift+Enter for previous)"
            className="flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
          <span className="min-w-[60px] text-right text-xs text-muted-foreground tabular-nums">
            {searchActive
              ? matches.length > 0
                ? `${currentMatch + 1} / ${matches.length}`
                : "0 / 0"
              : ""}
          </span>
          <button type="button" onClick={goPrev} disabled={matches.length === 0}
            className="rounded p-1 hover:bg-muted disabled:opacity-40">
            <ChevronUp className="h-4 w-4" />
          </button>
          <button type="button" onClick={goNext} disabled={matches.length === 0}
            className="rounded p-1 hover:bg-muted disabled:opacity-40">
            <ChevronDown className="h-4 w-4" />
          </button>
          <button type="button" onClick={() => { setSearchOpen(false); setSearchActive(""); setSearchInput("") }}
            className="rounded p-1 hover:bg-muted">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {mode === "changed" && (
        <div className="mb-3 rounded-md border border-dashed border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
          Showing changed sections only. Click <strong>Load all text</strong> above to include unchanged sections (required for full-text search).
        </div>
      )}

      <article className="rounded-xl border border-border bg-card px-6 py-5 font-serif text-[15px] leading-[1.7] text-foreground shadow-soft">
        <Virtuoso
          ref={virtuosoRef}
          useWindowScroll
          data={items}
          endReached={loadMore}
          overscan={{ main: 800, reverse: 600 }}
          itemContent={(_idx, item) => (
            <SectionRun item={item} highlight={searchActive} isCurrent={matches[currentMatch]?.sectionId === item.id} />
          )}
        />
        {loadingMore && (
          <div className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-3 w-3 animate-spin" /> Loading more…
          </div>
        )}
        {!hasMore && items.length > 0 && (
          <div className="mt-4 border-t border-border pt-3 text-center text-xs text-muted-foreground">
            End of {mode === "changed" ? "changed sections" : "bill text"}.
          </div>
        )}
      </article>
    </>
  )
}

/**
 * Render one section as continuous flowing text matching a bill's reading
 * experience: indented by hierarchy depth, run-in heading at the start of
 * the body (small-caps with em-dash), `<ins>`/`<del>` inline word-level
 * diffs when available.
 */
function SectionRun({
  item,
  highlight,
  isCurrent,
}: {
  item: SectionDiffItem
  highlight: string
  isCurrent: boolean
}) {
  const sec = item.toSection ?? item.fromSection
  const depth = Math.min(sec?.matchPath?.length ?? 0, 5)
  const indentPx = depth * 16
  const heading = formatHeading(sec?.heading ?? "", sec?.matchPath ?? [])
  const segs = item.wordSegments
  const opLabel = item.op === "unchanged" ? "" : item.op.toUpperCase()

  const isUnchanged = item.op === "unchanged"

  return (
    <div
      className={`mb-4 ${isCurrent ? "ring-2 ring-yellow-400/60 rounded-md -mx-2 px-2 py-1" : ""}`}
      style={{ paddingLeft: `${indentPx}px` }}
    >
      {opLabel && (
        <div className="mb-1 inline-flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
          <span className={`rounded px-1.5 py-0.5 ${OP_BADGE[item.op] ?? ""}`}>{opLabel}</span>
        </div>
      )}
      <div className={`whitespace-pre-wrap break-words ${isUnchanged ? "opacity-60" : ""}`}>
        {heading && (
          <span className="font-bold uppercase tracking-wide text-foreground">
            {heading}
            {" — "}
          </span>
        )}
        {segs && segs.length > 0 ? (
          segs.map((s, i) => {
            if (s.type === "same") return <Highlighted key={i} text={s.text} highlight={highlight} />
            if (s.type === "add") return (
              <ins key={i} className="rounded-sm bg-diff-add px-0.5 text-diff-add-foreground no-underline">
                <Highlighted text={s.text} highlight={highlight} />
              </ins>
            )
            return (
              <del key={i} className="rounded-sm bg-diff-remove px-0.5 text-diff-remove-foreground">
                <Highlighted text={s.text} highlight={highlight} />
              </del>
            )
          })
        ) : (
          <span className={
            item.op === "added" ? "rounded-sm bg-diff-add px-0.5" :
            item.op === "removed" ? "rounded-sm bg-diff-remove px-0.5 line-through" :
            ""
          }>
            <Highlighted
              text={item.toSection?.body ?? item.fromSection?.body ?? ""}
              highlight={highlight}
            />
          </span>
        )}
      </div>
    </div>
  )
}

/**
 * Render `text` with case-insensitive substring matches of `highlight` wrapped
 * in a yellow span. Punctuation/whitespace in the haystack is not normalized
 * here (would mis-align with character offsets), so the match is purely
 * case-insensitive substring. Normalization happens in the global match-finder
 * to be tolerant of double-spaces and quotation marks when deciding WHICH
 * sections contain the term.
 */
function Highlighted({ text, highlight }: { text: string; highlight: string }) {
  if (!highlight || !text) return <>{text}</>
  const needle = highlight.toLowerCase()
  const out: React.ReactNode[] = []
  let i = 0
  const hay = text.toLowerCase()
  while (i < text.length) {
    const found = hay.indexOf(needle, i)
    if (found === -1) {
      out.push(text.slice(i))
      break
    }
    if (found > i) out.push(text.slice(i, found))
    out.push(
      <mark key={`m-${found}`} className="rounded-sm bg-yellow-200/80 px-0 text-foreground">
        {text.slice(found, found + needle.length)}
      </mark>
    )
    i = found + needle.length
  }
  return <>{out}</>
}

/**
 * Build a bill-style heading from the displayPath / heading text.
 * Returns a string ready to be styled as small-caps run-in heading.
 */
function formatHeading(heading: string, matchPath: string[]): string {
  // Prefer the last matchPath segment if it looks like a section number ("Sec. 101", "(a)", "(1)")
  const lastPath = matchPath[matchPath.length - 1] ?? ""
  const isSectionMarker = /^sec\.?\s*\d/i.test(lastPath) || /^\([a-z0-9]+\)$/i.test(lastPath)
  if (isSectionMarker && heading) return `${lastPath.toUpperCase()}. ${heading}`
  if (heading) return heading
  return lastPath.toUpperCase()
}

/** Normalize text for fuzzy search: lowercase, collapse whitespace, strip outer punctuation noise. */
function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/[‘’“”]/g, "'") // smart quotes → straight
    .replace(/\s+/g, " ")
    .trim()
}

/** Plain text content of a section (heading + body), used for match-finding. */
function sectionPlainText(item: SectionDiffItem): string {
  const sec = item.toSection ?? item.fromSection
  const heading = sec?.heading ?? ""
  if (item.wordSegments && item.wordSegments.length > 0) {
    return heading + " " + item.wordSegments.map((s) => s.text).join("")
  }
  return heading + " " + (item.toSection?.body ?? item.fromSection?.body ?? "")
}

const OP_BADGE: Record<string, string> = {
  added: "bg-diff-add text-diff-add-foreground",
  removed: "bg-diff-remove text-diff-remove-foreground",
  modified: "bg-diff-modify text-diff-modify-foreground",
  moved: "bg-diff-modify/60",
}
