"use client"

import { useState } from "react"
import { Plus, Tag, Trash2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { InterestArea } from "@/lib/interest-areas"

export function InterestAreaPanel({ initial }: { initial: InterestArea[] }) {
  const [areas, setAreas] = useState(initial)
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState("")
  const [keywordInput, setKeywordInput] = useState("")
  const [keywords, setKeywords] = useState<string[]>([])
  const [saving, setSaving] = useState(false)

  function addKeyword() {
    const kw = keywordInput.trim()
    if (kw && !keywords.includes(kw)) setKeywords((p) => [...p, kw])
    setKeywordInput("")
  }

  async function save() {
    if (!name.trim()) return
    setSaving(true)
    try {
      const res = await fetch("/api/interest-areas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), keywords }),
      })
      if (res.ok) {
        const { area } = await res.json()
        setAreas((p) => [...p, area])
        setName("")
        setKeywords([])
        setKeywordInput("")
        setAdding(false)
      }
    } finally {
      setSaving(false)
    }
  }

  async function remove(id: string) {
    const res = await fetch(`/api/interest-areas/${id}`, { method: "DELETE" })
    if (res.ok) setAreas((p) => p.filter((a) => a.id !== id))
  }

  return (
    <div>
      <ul className="mt-4 space-y-2">
        {areas.map((a) => (
          <li key={a.id} className="rounded-xl border border-border bg-card p-3 shadow-soft">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-medium">{a.name}</p>
                {a.keywords.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {a.keywords.map((k) => (
                      <span key={k} className="rounded bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        {k}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <button
                onClick={() => remove(a.id)}
                className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </li>
        ))}
        {areas.length === 0 && !adding && (
          <li className="rounded-xl border border-dashed border-border bg-card/50 p-4 text-center text-xs text-muted-foreground">
            No interest areas yet. Add one to track cross-bill topics.
          </li>
        )}
      </ul>

      {adding ? (
        <div className="mt-3 rounded-xl border border-border bg-card p-4 shadow-soft space-y-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Area name (e.g. Rural broadband)"
            className="w-full rounded-md border border-border bg-background px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
          />
          <div className="flex gap-1.5">
            <input
              value={keywordInput}
              onChange={(e) => setKeywordInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addKeyword() } }}
              placeholder="Add keyword, press Enter"
              className="flex-1 rounded-md border border-border bg-background px-3 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-ring"
            />
            <Button size="sm" variant="outline" className="h-7 px-2" onClick={addKeyword}>
              <Plus className="h-3 w-3" />
            </Button>
          </div>
          {keywords.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {keywords.map((k) => (
                <span key={k} className="flex items-center gap-1 rounded bg-secondary px-1.5 py-0.5 text-[10px]">
                  {k}
                  <button onClick={() => setKeywords((p) => p.filter((x) => x !== k))}>
                    <X className="h-2.5 w-2.5" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <Button size="sm" onClick={save} disabled={!name.trim() || saving} className="h-7 text-xs">
              Save
            </Button>
            <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => { setAdding(false); setName(""); setKeywords([]) }}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <button
          onClick={() => setAdding(true)}
          className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-border px-4 py-2 text-xs font-medium text-muted-foreground hover:border-border/80 hover:text-foreground"
        >
          <Tag className="h-3 w-3" /> Add interest area
        </button>
      )}
    </div>
  )
}
