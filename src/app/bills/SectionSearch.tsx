"use client"

import { useState, useRef, useEffect } from "react"
import Link from "next/link"
import { Loader2, Search, BookOpen, Sparkles, X } from "lucide-react"
import { useDebounced } from "@/lib/hooks/useDebounced"

interface SearchResult {
  sectionId: string
  heading: string | null
  excerpt: string
  versionId: string
  billId: string
  billNumber: string
  billTitle: string
  congress: number
  chamber: string
}

export function SectionSearch({ defaultCongress }: { defaultCongress?: number }) {
  const [q, setQ] = useState("")
  const [mode, setMode] = useState<"keyword" | "semantic">("keyword")
  const [results, setResults] = useState<SearchResult[] | null>(null)
  const [expandedTerms, setExpandedTerms] = useState<string[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  // B++.3: Debounce keyword input so the API is not called on every keystroke.
  // Semantic mode is more expensive (AI expansion) so we apply a longer delay.
  const debouncedQ = useDebounced(q, mode === "semantic" ? 600 : 250)

  // Auto-search on debounced value change (keyword mode only — semantic is
  // intentionally form-submit to avoid unexpected AI calls while typing).
  useEffect(() => {
    if (mode !== "keyword") return
    if (debouncedQ.trim().length >= 2) {
      void search(debouncedQ, mode)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQ, mode])

  async function search(query: string, searchMode: "keyword" | "semantic") {
    if (query.trim().length < 2) return
    setLoading(true)
    setError(null)
    setExpandedTerms(null)
    try {
      const params = new URLSearchParams({ q: query.trim() })
      if (defaultCongress) params.set("congress", String(defaultCongress))
      if (searchMode === "semantic") params.set("mode", "semantic")
      const res = await fetch(`/api/search?${params}`)
      if (!res.ok) throw new Error("Search failed")
      const data = await res.json()
      setResults(data.results)
      setExpandedTerms(data.expandedTerms ?? null)
    } catch {
      setError("Search failed — please try again.")
    } finally {
      setLoading(false)
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    search(q, mode)
  }

  // Group semantic results by bill for a cleaner presentation
  const grouped = results && mode === "semantic"
    ? Object.values(
        results.reduce<Record<string, { billId: string; billNumber: string; billTitle: string; congress: number; chamber: string; sections: SearchResult[] }>>(
          (acc, r) => {
            if (!acc[r.billId]) acc[r.billId] = { billId: r.billId, billNumber: r.billNumber, billTitle: r.billTitle, congress: r.congress, chamber: r.chamber, sections: [] }
            acc[r.billId].sections.push(r)
            return acc
          },
          {}
        )
      )
    : null

  return (
    <div className="rounded-xl border border-border bg-card p-6 shadow-soft">
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-muted-foreground" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            Search bill sections
          </h2>
        </div>
        <div className="flex items-center gap-1 rounded-md border border-border bg-background p-0.5">
          <button
            type="button"
            onClick={() => setMode("keyword")}
            className={`flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
              mode === "keyword" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Search className="h-3 w-3" /> Keyword
          </button>
          <button
            type="button"
            onClick={() => setMode("semantic")}
            className={`flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
              mode === "semantic" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Sparkles className="h-3 w-3" /> Topic
          </button>
        </div>
      </div>

      {mode === "semantic" && (
        <p className="mb-3 text-xs text-muted-foreground">
          Topic mode uses AI to expand your search across related terms and agencies — finds sections a keyword search would miss.
        </p>
      )}

      <form onSubmit={handleSubmit} className="flex gap-2">
        <input
          ref={inputRef}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={mode === "semantic" ? "e.g. clean energy, rural broadband, food safety…" : "e.g. defense, rural broadband, climate…"}
          className="flex-1 rounded-md border border-border bg-background px-4 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
        />
        <button
          type="submit"
          disabled={loading || q.trim().length < 2}
          className="flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : mode === "semantic" ? <Sparkles className="h-4 w-4" /> : <Search className="h-4 w-4" />}
          {mode === "semantic" ? "Find" : "Search"}
        </button>
      </form>

      {error && <p className="mt-3 text-sm text-destructive">{error}</p>}

      {expandedTerms && expandedTerms.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">Searched for:</span>
          {expandedTerms.map((t) => (
            <span key={t} className="rounded-full border border-border bg-secondary px-2 py-0.5 text-[11px] font-medium text-foreground">
              {t}
            </span>
          ))}
        </div>
      )}

      {results !== null && (
        <div className="mt-4">
          {results.length === 0 ? (
            <p className="text-sm text-muted-foreground">No matching sections found.</p>
          ) : grouped ? (
            // Semantic: grouped by bill
            <div className="space-y-4">
              <p className="text-xs text-muted-foreground">{results.length} section{results.length !== 1 ? "s" : ""} across {grouped.length} bill{grouped.length !== 1 ? "s" : ""}</p>
              {grouped.map((g) => (
                <div key={g.billId} className="rounded-lg border border-border bg-background">
                  <div className="flex items-center gap-2 border-b border-border px-4 py-2.5">
                    <span className="font-mono text-xs font-semibold">{g.billNumber}</span>
                    <span className="text-xs text-muted-foreground">{g.billTitle}</span>
                    <span className="ml-auto text-[10px] uppercase tracking-wider text-muted-foreground">{g.congress}th · {g.chamber}</span>
                  </div>
                  <ul className="divide-y divide-border">
                    {g.sections.map((r) => (
                      <li key={r.sectionId}>
                        <Link
                          href={`/bills/${r.billId}`}
                          className="block px-4 py-3 text-sm hover:bg-card transition-colors"
                        >
                          {r.heading && <p className="font-medium text-foreground mb-1">{r.heading}</p>}
                          <p className="text-muted-foreground line-clamp-2">{r.excerpt}…</p>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : (
            // Keyword: flat list
            <>
              <p className="mb-3 text-xs text-muted-foreground">{results.length} section{results.length !== 1 ? "s" : ""} matched</p>
              <ul className="space-y-3">
                {results.map((r) => (
                  <li key={r.sectionId}>
                    <Link
                      href={`/bills/${r.billId}`}
                      className="block rounded-lg border border-border bg-background p-4 text-sm hover:border-border/80 hover:bg-card transition-colors"
                    >
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span className="font-mono text-xs font-medium text-muted-foreground">{r.billNumber}</span>
                        <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                          {r.chamber === "house" ? "House" : "Senate"} · {r.congress}th Congress
                        </span>
                      </div>
                      {r.heading && <p className="font-medium text-foreground mb-1">{r.heading}</p>}
                      <p className="text-muted-foreground line-clamp-3">{r.excerpt}…</p>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  )
}
