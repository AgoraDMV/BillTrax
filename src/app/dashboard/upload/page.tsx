"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  ArrowLeft, ArrowRight, CheckCircle2, Loader2, Search, TriangleAlert,
} from "lucide-react"
import { toast } from "sonner"
import { SiteHeader } from "@/components/site-header"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Checkbox } from "@/components/ui/checkbox"
import { Badge } from "@/components/ui/badge"
import type { CongressVersion, BillMetadata } from "@/lib/congress-api"
import type { Bill } from "@/types"

type LookupStatus = "idle" | "loading" | "found" | "error"
type SubmitStatus = "idle" | "loading" | "error"

const BILL_TYPES = [
  { value: "HR",      label: "HR — House Bill" },
  { value: "S",       label: "S — Senate Bill" },
  { value: "HJRES",   label: "H.J.Res. — House Joint Resolution" },
  { value: "SJRES",   label: "S.J.Res. — Senate Joint Resolution" },
  { value: "HCONRES", label: "H.Con.Res. — House Concurrent Res." },
  { value: "SCONRES", label: "S.Con.Res. — Senate Concurrent Res." },
  { value: "HRES",    label: "H.Res. — House Simple Resolution" },
  { value: "SRES",    label: "S.Res. — Senate Simple Resolution" },
]

export default function UploadPage() {
  const router = useRouter()

  // Mode
  const [isNewVersion, setIsNewVersion] = useState(false)
  const [existingBills, setExistingBills] = useState<Bill[]>([])
  const [existingBillId, setExistingBillId] = useState("")

  // Lookup inputs
  const [congress, setCongress] = useState("119")
  const [billType, setBillType] = useState("HR")
  const [billNumber, setBillNumber] = useState("")

  // Lookup results
  const [lookupStatus, setLookupStatus] = useState<LookupStatus>("idle")
  const [lookupError, setLookupError] = useState<string | null>(null)
  const [foundVersions, setFoundVersions] = useState<CongressVersion[]>([])
  const [foundMetadata, setFoundMetadata] = useState<BillMetadata | null>(null)

  // Multi-version selection
  const [selectedIndexes, setSelectedIndexes] = useState<Set<number>>(new Set())

  // Optional links
  const [relatedBillId, setRelatedBillId] = useState("")
  const [prevYearBillId, setPrevYearBillId] = useState("")

  // Submit
  const [submitStatus, setSubmitStatus] = useState<SubmitStatus>("idle")
  const [submitError, setSubmitError] = useState<string | null>(null)

  useEffect(() => {
    if (isNewVersion) {
      fetch("/api/bills")
        .then((r) => r.json())
        .then((data) => setExistingBills(data.bills ?? []))
        .catch(() => {})
    }
  }, [isNewVersion])

  // Reset lookup when key inputs change
  useEffect(() => {
    setLookupStatus("idle")
    setLookupError(null)
    setFoundVersions([])
    setFoundMetadata(null)
    setSelectedIndexes(new Set())
  }, [congress, billType, billNumber])

  function toggleVersion(index: number) {
    setSelectedIndexes((prev) => {
      const next = new Set(prev)
      if (next.has(index)) next.delete(index)
      else next.add(index)
      return next
    })
  }

  function toggleAll() {
    if (selectedIndexes.size === foundVersions.length) {
      setSelectedIndexes(new Set())
    } else {
      setSelectedIndexes(new Set(foundVersions.map((v) => v.index)))
    }
  }

  async function handleLookup() {
    if (!congress || !billType || !billNumber) return
    setLookupStatus("loading")
    setLookupError(null)
    setFoundVersions([])
    setFoundMetadata(null)
    setSelectedIndexes(new Set())

    try {
      const res = await fetch(
        `/api/congress/versions?congress=${encodeURIComponent(congress)}&type=${encodeURIComponent(billType)}&number=${encodeURIComponent(billNumber)}`
      )
      const data = await res.json()
      if (!res.ok) {
        setLookupError(data.error ?? "Lookup failed")
        setLookupStatus("error")
        return
      }
      const versions: CongressVersion[] = data.versions ?? []
      setFoundVersions(versions)
      setFoundMetadata(data.metadata ?? null)
      setLookupStatus("found")
      // Default: select all available versions
      setSelectedIndexes(new Set(versions.map((v) => v.index)))
    } catch {
      setLookupError("Network error. Check your connection and try again.")
      setLookupStatus("error")
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (selectedIndexes.size === 0 || !billNumber) return
    setSubmitStatus("loading")
    setSubmitError(null)

    try {
      const versionIndexes = Array.from(selectedIndexes).sort((a, b) => a - b)
      const body: Record<string, unknown> = {
        congress: Number(congress),
        billType,
        billNumber: Number(billNumber),
        versionIndexes,
        relatedBillId: relatedBillId || undefined,
        prevYearBillId: prevYearBillId || undefined,
      }
      if (isNewVersion && existingBillId) {
        body.existingBillId = existingBillId
      }

      const res = await fetch("/api/bills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      const data = await res.json()

      if (!res.ok) {
        setSubmitError(data.error ?? "Import failed")
        setSubmitStatus("error")
        return
      }

      toast.success("Bill imported", {
        description: `${foundMetadata?.displayNumber ?? ""} · ${versionIndexes.length} version${versionIndexes.length !== 1 ? "s" : ""}`,
      })
      router.push(`/dashboard/bills/${data.billId}`)
    } catch {
      setSubmitError("Network error. Check your connection and try again.")
      setSubmitStatus("error")
    }
  }

  const canLookup = congress.trim() && billType && billNumber.trim() && lookupStatus !== "loading"
  const canSubmit = lookupStatus === "found" && selectedIndexes.size > 0 && submitStatus !== "loading"

  const selectedWithNoText = foundVersions.filter(
    (v) => selectedIndexes.has(v.index) && !v.selectedFormat
  )

  const allChecked = foundVersions.length > 0 && selectedIndexes.size === foundVersions.length
  const someChecked = selectedIndexes.size > 0 && selectedIndexes.size < foundVersions.length

  return (
    <div className="min-h-screen bg-background">
      <SiteHeader />
      <main className="mx-auto max-w-3xl px-6 py-12">
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Back to dashboard
        </Link>
        <h1 className="mt-4 font-serif text-4xl font-semibold tracking-tight">Upload a bill</h1>
        <p className="mt-2 text-muted-foreground">
          Look up a bill on Congress.gov and import versions for tracking, diff, and topic tagging.
        </p>

        <form onSubmit={handleSubmit} className="mt-10 space-y-6">
          {/* New version toggle */}
          <div className="rounded-xl border border-border bg-card p-5 shadow-soft">
            <div className="flex items-start gap-3">
              <Checkbox
                id="newv"
                checked={isNewVersion}
                onCheckedChange={(v) => {
                  setIsNewVersion(Boolean(v))
                  setExistingBillId("")
                }}
              />
              <div>
                <Label htmlFor="newv" className="cursor-pointer font-medium">
                  Add versions to a bill I already track
                </Label>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Attach the selected versions to an existing bill in your workspace.
                </p>
              </div>
            </div>

            {isNewVersion && (
              <div className="mt-4 border-t border-border pt-4">
                <Field label="Existing bill">
                  {existingBills.length === 0 ? (
                    <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
                      No bills tracked yet. Add a new bill first.
                    </p>
                  ) : (
                    <Select value={existingBillId} onValueChange={setExistingBillId}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select a tracked bill" />
                      </SelectTrigger>
                      <SelectContent>
                        {existingBills.map((b) => (
                          <SelectItem key={b.id} value={b.id}>
                            {b.number} — {b.shortTitle}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </Field>
              </div>
            )}
          </div>

          {/* Congress.gov lookup */}
          <div className="rounded-xl border border-border bg-card p-6 shadow-soft">
            <h2 className="mb-4 text-sm font-semibold uppercase tracking-[0.15em] text-muted-foreground">
              Find on Congress.gov
            </h2>
            <div className="grid grid-cols-[80px_1fr_1fr] gap-3 md:grid-cols-[100px_200px_1fr]">
              <Field label="Congress">
                <Input
                  value={congress}
                  onChange={(e) => setCongress(e.target.value)}
                  placeholder="119"
                  inputMode="numeric"
                />
              </Field>
              <Field label="Bill type">
                <Select value={billType} onValueChange={setBillType}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {BILL_TYPES.map((t) => (
                      <SelectItem key={t.value} value={t.value}>
                        {t.value}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Bill number">
                <Input
                  value={billNumber}
                  onChange={(e) => setBillNumber(e.target.value)}
                  placeholder="e.g. 4366"
                  inputMode="numeric"
                />
              </Field>
            </div>

            <div className="mt-4 flex items-center gap-3">
              <Button
                type="button"
                variant="outline"
                disabled={!canLookup}
                onClick={handleLookup}
                className="min-w-[130px]"
              >
                {lookupStatus === "loading" ? (
                  <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Looking up…</>
                ) : (
                  <><Search className="mr-2 h-4 w-4" />Look up bill</>
                )}
              </Button>
              {lookupStatus === "found" && (
                <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  <CheckCircle2 className="h-4 w-4 text-green-500" />
                  Found {foundVersions.length} version{foundVersions.length !== 1 ? "s" : ""}
                </span>
              )}
            </div>

            {lookupStatus === "error" && (
              <div className="mt-3 flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                {lookupError}
              </div>
            )}
          </div>

          {/* Lookup results */}
          {lookupStatus === "found" && foundMetadata && (
            <div className="rounded-xl border border-border bg-card p-6 shadow-soft">
              {/* Bill info */}
              <div className="mb-5 flex items-start gap-3 border-b border-border pb-5">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-secondary font-mono text-xs font-semibold text-primary">
                  {foundMetadata.chamber === "house" ? "H" : "S"}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-medium text-muted-foreground">
                      {foundMetadata.displayNumber}
                    </span>
                    <Badge variant="outline" className="text-[10px] uppercase tracking-wider">
                      {foundMetadata.congress}th Congress
                    </Badge>
                    <Badge variant="outline" className="text-[10px] uppercase tracking-wider">
                      {foundMetadata.chamber === "house" ? "House" : "Senate"}
                    </Badge>
                  </div>
                  <h3 className="mt-1 font-serif text-lg font-semibold leading-snug">
                    {foundMetadata.title}
                  </h3>
                  {foundMetadata.sponsor && (
                    <p className="mt-1 text-sm text-muted-foreground">{foundMetadata.sponsor}</p>
                  )}
                </div>
              </div>

              {/* Version picker */}
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-semibold">
                  Select versions to import
                  {selectedIndexes.size > 0 && (
                    <span className="ml-2 font-normal text-muted-foreground">
                      ({selectedIndexes.size} of {foundVersions.length} selected)
                    </span>
                  )}
                </h3>
                <button
                  type="button"
                  onClick={toggleAll}
                  className="text-xs text-primary underline-offset-4 hover:underline"
                >
                  {allChecked ? "Deselect all" : someChecked ? "Select all" : "Select all"}
                </button>
              </div>

              <div className="space-y-2">
                {foundVersions.map((v) => {
                  const checked = selectedIndexes.has(v.index)
                  return (
                    <label
                      key={v.index}
                      className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3.5 transition-colors ${
                        checked
                          ? "border-primary/50 bg-primary/5"
                          : "border-border bg-background hover:bg-secondary/40"
                      }`}
                    >
                      <Checkbox
                        checked={checked}
                        onCheckedChange={() => toggleVersion(v.index)}
                      />
                      <div className="min-w-0 flex-1">
                        <span className="font-medium">{v.type}</span>
                        {v.date && (
                          <span className="ml-2 text-sm text-muted-foreground">
                            {new Date(v.date).toLocaleDateString("en-US", {
                              month: "short", day: "numeric", year: "numeric",
                            })}
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <Badge variant="outline" className="text-[10px] uppercase tracking-wider">
                          {v.stage}
                        </Badge>
                        {v.selectedFormat ? (
                          <span className="text-xs text-muted-foreground">{v.selectedFormat}</span>
                        ) : (
                          <span className="text-xs text-amber-600">No text</span>
                        )}
                      </div>
                    </label>
                  )
                })}
              </div>

              {selectedWithNoText.length > 0 && (
                <div className="mt-3 flex items-start gap-2 rounded-md border border-amber-300/40 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-400">
                  <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  {selectedWithNoText.length === 1
                    ? `"${selectedWithNoText[0].type}" has no downloadable text — diff and topic tagging won't be available for that version.`
                    : `${selectedWithNoText.length} selected versions have no downloadable text.`}
                </div>
              )}
            </div>
          )}

          {/* Optional linking */}
          {lookupStatus === "found" && !isNewVersion && (
            <div className="grid gap-5 md:grid-cols-2">
              <Field label="Companion bill ID (optional)">
                <Input
                  value={relatedBillId}
                  onChange={(e) => setRelatedBillId(e.target.value)}
                  placeholder="e.g. s-998"
                />
              </Field>
              <Field label="Previous-year bill ID (optional)">
                <Input
                  value={prevYearBillId}
                  onChange={(e) => setPrevYearBillId(e.target.value)}
                  placeholder="e.g. hr-1834"
                />
              </Field>
            </div>
          )}

          {/* Submit error */}
          {submitStatus === "error" && submitError && (
            <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
              {submitError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button asChild type="button" variant="ghost">
              <Link href="/dashboard">Cancel</Link>
            </Button>
            <Button
              type="submit"
              disabled={!canSubmit}
              className="bg-primary text-primary-foreground min-w-[180px]"
            >
              {submitStatus === "loading" ? (
                <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Importing…</>
              ) : (
                <>
                  Import {selectedIndexes.size > 0 ? `${selectedIndexes.size} ` : ""}version{selectedIndexes.size !== 1 ? "s" : ""}
                  <ArrowRight className="ml-1.5 h-4 w-4" />
                </>
              )}
            </Button>
          </div>
        </form>
      </main>
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-sm">{label}</Label>
      {children}
    </div>
  )
}
