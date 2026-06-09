"use client"

import { useState } from "react"
import { Sparkles, Tag } from "lucide-react"
import { toast } from "sonner"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

interface Match {
  sectionId: string
  heading: string | null
  excerpt: string
  relevance: number
  reason: string
}

export function TopicDialog({
  open,
  onOpenChange,
  versionId,
  billId,
  onAdd,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  versionId?: string
  billId?: string
  onAdd: (topic: { id: string; name: string; matches: number }) => void
}) {
  const [name, setName] = useState("")
  const [running, setRunning] = useState(false)
  const [saving, setSaving] = useState(false)
  const [matches, setMatches] = useState<Match[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const _hasAi = !!process.env.NEXT_PUBLIC_AI_ENABLED

  async function runMatch() {
    if (!name.trim() || !versionId) return
    setRunning(true)
    setMatches(null)
    setError(null)
    try {
      const res = await fetch("/api/topics/match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ versionId, topicName: name.trim() }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error ?? "Match failed")
      } else {
        setMatches(data.matches ?? [])
      }
    } catch {
      setError("Network error")
    } finally {
      setRunning(false)
    }
  }

  async function add() {
    if (!name.trim()) return
    setSaving(true)
    // TODO B++.4: Make topic-tag truly optimistic — call onAdd immediately with
    // the local ID, then replace with server ID on API success (requires
    // BillDetailClient to support an onUpdate(localId, realId) callback).
    // Currently waits for API before updating the topic list.
    try {
      let id = `local-${Date.now()}`
      const matchCount = matches?.length ?? 0
      if (billId) {
        const res = await fetch("/api/topics", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ billId, name: name.trim(), matches: matchCount }),
        })
        if (res.ok) {
          const data = await res.json()
          id = data.topic?.id ?? id
        }
      }
      onAdd({ id, name: name.trim(), matches: matchCount })
      toast.success("Topic added", {
        description: matchCount > 0 ? `${matchCount} matching passages found.` : "Topic saved.",
      })
      setName("")
      setMatches(null)
      setError(null)
      onOpenChange(false)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-serif text-2xl">Tag a new topic</DialogTitle>
          <DialogDescription>
            Name the topic — Bill Trax will surface every matching passage using AI.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="topic">Topic name</Label>
            <div className="flex gap-2">
              <Input
                id="topic"
                placeholder="e.g. defense spending for Maryland"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && runMatch()}
              />
              <Button
                type="button"
                onClick={runMatch}
                disabled={running || !name.trim() || !versionId}
                title={!versionId ? "No version loaded" : undefined}
              >
                <Sparkles className="mr-1.5 h-4 w-4" />
                {running ? "Scanning…" : "Find matches"}
              </Button>
            </div>
            {!versionId && (
              <p className="text-xs text-muted-foreground">
                AI matching requires a bill version to be loaded.
              </p>
            )}
          </div>

          {error && (
            <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              {error}
            </div>
          )}

          {matches !== null && (
            <div className="rounded-lg border border-border bg-muted/40 p-4">
              <div className="mb-3 flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                <Tag className="h-3.5 w-3.5" />
                {matches.length === 0 ? "No matches found" : `${matches.length} matching passage${matches.length !== 1 ? "s" : ""}`}
              </div>
              {matches.length > 0 && (
                <ul className="space-y-2">
                  {matches.slice(0, 5).map((m, i) => (
                    <li key={i} className="rounded-md bg-background p-3 text-sm leading-relaxed">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-medium">{m.heading ?? `Match ${i + 1}`}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {Math.round(m.relevance * 100)}% relevant
                        </span>
                      </div>
                      <p className="mt-1 text-muted-foreground">{m.excerpt}</p>
                      <p className="mt-1 text-xs italic text-muted-foreground">{m.reason}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            onClick={add}
            disabled={saving || !name.trim()}
            className="bg-primary text-primary-foreground"
          >
            {saving ? "Saving…" : matches === null ? "Save without matching" : "Add topic"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
