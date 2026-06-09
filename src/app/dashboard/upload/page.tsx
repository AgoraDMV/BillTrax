"use client"

import { useState, useEffect, useRef } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  ArrowLeft, ArrowRight, CheckCircle2, FileUp, Loader2, Search, TriangleAlert, X,
} from "lucide-react"
import { toast } from "sonner"
import { SiteHeader } from "@/components/site-header"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Checkbox } from "@/components/ui/checkbox"
import { Badge } from "@/components/ui/badge"
import { CandidateCard } from "./CandidateCard"
import type { BillCandidate } from "@/lib/bill-identify"

// Inline thresholds to avoid importing the server-side DB module in a client component
const IDENTIFY_CONFIDENCE_THRESHOLDS = { high: 0.85, medium: 0.55 } as const
import type { CongressVersion, BillMetadata } from "@/lib/congress-api"
import type { Bill } from "@/types"

type UploadMode = "congress" | "pdf"

type LookupStatus = "idle" | "loading" | "found" | "error"
type SubmitStatus = "idle" | "loading" | "error"

// PDF sub-steps
type PdfStep = "form" | "review" | "submitting"
type CommitMode = "attach" | "standalone" | null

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

// ---------------------------------------------------------------------------
// InspectResponse shape
// ---------------------------------------------------------------------------

interface InspectResponse {
  uploadToken: string
  textPreview: string
  textLength: number
  cleanupApplied: Record<string, unknown> | null
  candidates: BillCandidate[]
}

// ---------------------------------------------------------------------------
// Mismatch warning helpers
// ---------------------------------------------------------------------------

function billTypeDisplayName(bt: string): string {
  const found = BILL_TYPES.find((t) => t.value === bt)
  return found ? found.value : bt
}

function extractedBillTypeLabel(bt: string): string {
  switch (bt.toUpperCase()) {
    case "HR":      return "H.R."
    case "S":       return "S."
    case "HJRES":   return "H.J.Res."
    case "SJRES":   return "S.J.Res."
    case "HCONRES": return "H.Con.Res."
    case "SCONRES": return "S.Con.Res."
    case "HRES":    return "H.Res."
    case "SRES":    return "S.Res."
    default:        return bt
  }
}

// ---------------------------------------------------------------------------
// Today string for default label
// ---------------------------------------------------------------------------

function todayLabel(): string {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `Draft upload — ${y}-${m}-${day}`
}

// ---------------------------------------------------------------------------
// Page component
// ---------------------------------------------------------------------------

export default function UploadPage() {
  const router = useRouter()

  // Top-level mode: congress import vs PDF upload
  const [uploadMode, setUploadMode] = useState<UploadMode>("congress")

  // ---- PDF form state (Step A — collect metadata) ----
  const [pdfFile, setPdfFile] = useState<File | null>(null)
  const [pdfTitle, setPdfTitle] = useState("")
  const [pdfLabel, setPdfLabel] = useState(todayLabel())
  const [pdfBillType, setPdfBillType] = useState("HR")
  const [pdfCongress, setPdfCongress] = useState("119")
  const fileInputRef = useRef<HTMLInputElement>(null)

  // ---- PDF inspect step state (Step B — review and confirm) ----
  const [pdfStep, setPdfStep] = useState<PdfStep>("form")
  const [inspecting, setInspecting] = useState(false)
  const [inspectError, setInspectError] = useState<string | null>(null)
  const [inspectResult, setInspectResult] = useState<InspectResponse | null>(null)

  // Commit mode + candidate selection
  const [commitMode, setCommitMode] = useState<CommitMode>(null)
  const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(null)

  // Mutable label and title during confirm step
  const [confirmLabel, setConfirmLabel] = useState(todayLabel())
  const [confirmTitle, setConfirmTitle] = useState("")

  // Submitting spinner state (separate from pdfStep to avoid TS narrowing issues)
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Commit
  const [commitError, setCommitError] = useState<string | null>(null)

  // ---- Congress.gov tab state (untouched) ----
  const [isNewVersion, setIsNewVersion] = useState(false)
  const [existingBills, setExistingBills] = useState<Bill[]>([])
  const [existingBillId, setExistingBillId] = useState("")

  const [congress, setCongress] = useState("119")
  const [billType, setBillType] = useState("HR")
  const [billNumber, setBillNumber] = useState("")

  const [lookupStatus, setLookupStatus] = useState<LookupStatus>("idle")
  const [lookupError, setLookupError] = useState<string | null>(null)
  const [foundVersions, setFoundVersions] = useState<CongressVersion[]>([])
  const [foundMetadata, setFoundMetadata] = useState<BillMetadata | null>(null)

  const [selectedIndexes, setSelectedIndexes] = useState<Set<number>>(new Set())

  const [relatedBillId, setRelatedBillId] = useState("")
  const [prevYearBillId, setPrevYearBillId] = useState("")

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

      const res = await fetch("/api/catalog/import", {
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

  // ---- Step A: Analyze PDF → calls /inspect ----
  async function handleAnalyzePdf(e: React.FormEvent) {
    e.preventDefault()
    if (!pdfFile) return
    setInspecting(true)
    setInspectError(null)

    try {
      const fd = new FormData()
      fd.append("file", pdfFile)

      const res = await fetch("/api/catalog/upload/inspect", { method: "POST", body: fd })
      const data = await res.json()

      if (!res.ok) {
        setInspectError(data.error ?? "PDF analysis failed")
        return
      }

      const result = data as InspectResponse
      setInspectResult(result)
      setConfirmTitle(pdfTitle.trim())
      setConfirmLabel(pdfLabel.trim() || todayLabel())
      setCommitMode(null)
      setSelectedCandidateId(null)
      setPdfStep("review")
    } catch {
      setInspectError("Network error. Check your connection and try again.")
    } finally {
      setInspecting(false)
    }
  }

  // ---- Step B: Cancel → back to form ----
  function handleCancelReview() {
    setPdfStep("form")
    setInspectResult(null)
    setCommitMode(null)
    setSelectedCandidateId(null)
    setCommitError(null)
  }

  // ---- Step C: Commit ----
  async function handleCommit(e: React.FormEvent) {
    e.preventDefault()
    if (!inspectResult || !commitMode) return
    setPdfStep("submitting")
    setIsSubmitting(true)
    setCommitError(null)

    // Determine which candidate to attach to (only relevant for attach mode)
    const candidate = inspectResult.candidates.find(
      (c) => c.billId === selectedCandidateId
    ) ?? null

    try {
      const body: Record<string, unknown> = {
        uploadToken: inspectResult.uploadToken,
        mode: commitMode,
        title: confirmTitle || pdfTitle.trim(),
        versionLabel: confirmLabel || todayLabel(),
        billType: pdfBillType,
        congress: Number(pdfCongress),
      }
      if (commitMode === "attach" && candidate) {
        body.existingBillId = candidate.billId
      }

      const res = await fetch("/api/catalog/upload/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      const data = await res.json()

      if (!res.ok) {
        setCommitError(data.error ?? "Upload failed")
        setPdfStep("review")
        setIsSubmitting(false)
        return
      }

      toast.success("PDF uploaded", { description: confirmTitle || pdfTitle.trim() })
      router.push(`/dashboard/bills/${data.billId}`)
    } catch {
      setCommitError("Network error. Check your connection and try again.")
      setPdfStep("review")
      setIsSubmitting(false)
    }
  }

  // ---- Derived state ----
  const canLookup = congress.trim() && billType && billNumber.trim() && lookupStatus !== "loading"
  const canSubmit = lookupStatus === "found" && selectedIndexes.size > 0 && submitStatus !== "loading"

  const selectedWithNoText = foundVersions.filter(
    (v) => selectedIndexes.has(v.index) && !v.selectedFormat
  )

  const allChecked = foundVersions.length > 0 && selectedIndexes.size === foundVersions.length
  const someChecked = selectedIndexes.size > 0 && selectedIndexes.size < foundVersions.length

  // Candidate tier checks
  const topCandidate = inspectResult?.candidates[0] ?? null
  const topIsHigh = topCandidate !== null && topCandidate.confidence >= IDENTIFY_CONFIDENCE_THRESHOLDS.high
  const topIsMedium = topCandidate !== null && topCandidate.confidence >= IDENTIFY_CONFIDENCE_THRESHOLDS.medium && !topIsHigh
  const showCandidateUI = topCandidate !== null && topCandidate.confidence >= IDENTIFY_CONFIDENCE_THRESHOLDS.medium

  // Mismatch detection: compare user-declared billType/congress vs extracted signals
  // We read from the candidate's signals to check extracted values
  const extractedBillType = topCandidate?.signals?.billNumberMatch?.found
    ? topCandidate.signals.billNumberMatch.found.split(" ")[0]
    : null
  const extractedCongress = topCandidate?.congress ?? null

  const billTypeMismatch =
    extractedBillType !== null &&
    extractedBillType.toUpperCase() !== pdfBillType.toUpperCase()

  const congressMismatch =
    extractedCongress !== null &&
    extractedCongress !== Number(pdfCongress)

  // Submit gating for commit step
  const isReviewing = pdfStep === "review"
  const canCommit = commitMode !== null && isReviewing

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
          Import from Congress.gov or upload a PDF for tracking, diff, and topic tagging.
        </p>

        {/* Mode toggle */}
        <div className="mt-8 flex gap-2">
          <Button
            type="button"
            variant={uploadMode === "congress" ? "default" : "outline"}
            className={uploadMode === "congress" ? "bg-primary text-primary-foreground" : ""}
            onClick={() => setUploadMode("congress")}
          >
            <Search className="mr-1.5 h-4 w-4" /> Congress.gov
          </Button>
          <Button
            type="button"
            variant={uploadMode === "pdf" ? "default" : "outline"}
            className={uploadMode === "pdf" ? "bg-primary text-primary-foreground" : ""}
            onClick={() => setUploadMode("pdf")}
          >
            <FileUp className="mr-1.5 h-4 w-4" /> Upload PDF
          </Button>
        </div>

        {/* ------------------------------------------------------------------ */}
        {/* PDF upload — Step A: form                                           */}
        {/* ------------------------------------------------------------------ */}
        {uploadMode === "pdf" && pdfStep === "form" && (
          <form onSubmit={handleAnalyzePdf} className="mt-6 space-y-5">
            <div className="rounded-xl border border-border bg-card p-6 shadow-soft space-y-4">
              <h2 className="text-sm font-semibold uppercase tracking-[0.15em] text-muted-foreground">
                PDF bill upload
              </h2>
              <p className="text-sm text-amber-700 dark:text-amber-400">
                Uploaded PDFs are not official legislative text. Versions will be marked accordingly.
              </p>
              <Field label="Bill title">
                <Input
                  value={pdfTitle}
                  onChange={(e) => setPdfTitle(e.target.value)}
                  placeholder="e.g. Draft Defense Authorization Amendment"
                  required
                />
              </Field>
              <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
                <Field label="Congress">
                  <Input
                    value={pdfCongress}
                    onChange={(e) => setPdfCongress(e.target.value)}
                    placeholder="119"
                    inputMode="numeric"
                  />
                </Field>
                <Field label="Bill type">
                  <Select value={pdfBillType} onValueChange={setPdfBillType}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {BILL_TYPES.map((t) => (
                        <SelectItem key={t.value} value={t.value}>{t.value}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Version label">
                  <Input
                    value={pdfLabel}
                    onChange={(e) => setPdfLabel(e.target.value)}
                    placeholder={todayLabel()}
                  />
                </Field>
              </div>
              <Field label="PDF file">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  className="block w-full text-sm text-muted-foreground file:mr-3 file:rounded-md file:border file:border-border file:bg-secondary file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-foreground"
                  onChange={(e) => setPdfFile(e.target.files?.[0] ?? null)}
                  required
                />
              </Field>
              {inspectError && (
                <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  {inspectError}
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <Button asChild type="button" variant="ghost">
                <Link href="/dashboard">Cancel</Link>
              </Button>
              <Button
                type="submit"
                disabled={inspecting || !pdfFile || !pdfTitle.trim()}
                className="bg-primary text-primary-foreground min-w-[160px]"
              >
                {inspecting ? (
                  <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Analyzing…</>
                ) : (
                  <><Search className="mr-1.5 h-4 w-4" />Analyze PDF</>
                )}
              </Button>
            </div>
          </form>
        )}

        {/* ------------------------------------------------------------------ */}
        {/* PDF upload — Step B: review and confirm                             */}
        {/* ------------------------------------------------------------------ */}
        {uploadMode === "pdf" && (pdfStep === "review" || pdfStep === "submitting") && inspectResult && (
          <form onSubmit={handleCommit} className="mt-6 space-y-5">

            {/* Extracted preview */}
            <div className="rounded-xl border border-border bg-card p-6 shadow-soft space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold uppercase tracking-[0.15em] text-muted-foreground">
                  Step 2 — Review and confirm
                </h2>
                <button
                  type="button"
                  onClick={handleCancelReview}
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" /> Start over
                </button>
              </div>

              {/* Text preview */}
              <div>
                <p className="mb-1 text-xs font-medium text-muted-foreground uppercase tracking-wide">
                  Extracted text preview
                  <span className="ml-2 font-normal normal-case">
                    ({inspectResult.textLength.toLocaleString()} chars total)
                  </span>
                </p>
                <pre className="overflow-x-auto rounded-md border border-border bg-muted/30 px-3 py-2 font-mono text-xs text-foreground/80 whitespace-pre-wrap break-words max-h-28 overflow-y-auto">
                  {inspectResult.textPreview.slice(0, 200)}
                  {inspectResult.textPreview.length > 200 ? "…" : ""}
                </pre>
              </div>

              {/* Mismatch warnings */}
              {billTypeMismatch && extractedBillType && (
                <div className="flex items-start gap-2 rounded-md border border-amber-300/50 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-sm text-amber-800 dark:text-amber-400">
                  <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  PDF appears to be{" "}
                  <strong>{extractedBillTypeLabel(extractedBillType)}</strong> but you selected{" "}
                  <strong>{billTypeDisplayName(pdfBillType)}</strong>. Continue anyway?
                </div>
              )}

              {congressMismatch && extractedCongress !== null && (
                <div className="flex items-start gap-2 rounded-md border border-amber-300/50 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-sm text-amber-800 dark:text-amber-400">
                  <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  PDF appears to reference the{" "}
                  <strong>{extractedCongress}th Congress</strong> but you entered{" "}
                  <strong>{pdfCongress}</strong>. Continue anyway?
                </div>
              )}

              {/* Editable version label */}
              <Field label="Version label">
                <Input
                  value={confirmLabel}
                  onChange={(e) => setConfirmLabel(e.target.value)}
                  placeholder={todayLabel()}
                />
              </Field>
            </div>

            {/* ---- Candidate card (only shown when confidence >= medium) ---- */}
            {showCandidateUI && topCandidate && (
              <div className="rounded-xl border border-border bg-card p-6 shadow-soft space-y-3">
                <div>
                  <h2 className="text-sm font-semibold uppercase tracking-[0.15em] text-muted-foreground">
                    Possible catalog match
                  </h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    BillTrax found a bill in the catalog that may match this PDF. Select how to upload.
                  </p>
                </div>

                {/* Attach option — the candidate */}
                <CandidateCard
                  candidate={topCandidate}
                  isHigh={topIsHigh}
                  isMedium={topIsMedium}
                  selected={commitMode === "attach" && selectedCandidateId === topCandidate.billId}
                  onSelect={() => {
                    setCommitMode("attach")
                    setSelectedCandidateId(topCandidate.billId)
                  }}
                />

                {/* Standalone option */}
                <div
                  role="radio"
                  aria-checked={commitMode === "standalone"}
                  tabIndex={0}
                  onClick={() => { setCommitMode("standalone"); setSelectedCandidateId(null) }}
                  onKeyDown={(e) => {
                    if (e.key === " " || e.key === "Enter") {
                      setCommitMode("standalone"); setSelectedCandidateId(null)
                    }
                  }}
                  className={`cursor-pointer rounded-xl border p-4 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    commitMode === "standalone"
                      ? "border-primary bg-primary/5"
                      : "border-border bg-background hover:bg-secondary/40"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <div
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
                        commitMode === "standalone"
                          ? "border-primary bg-primary"
                          : "border-muted-foreground/40 bg-background"
                      }`}
                    >
                      {commitMode === "standalone" && (
                        <div className="h-1.5 w-1.5 rounded-full bg-primary-foreground" />
                      )}
                    </div>
                    <div>
                      <p className="text-sm font-medium">Upload as standalone bill</p>
                      <p className="text-xs text-muted-foreground">
                        This is a different bill or you are not sure — create a new entry.
                      </p>
                    </div>
                  </div>
                </div>

                {commitMode === null && (
                  <p className="text-xs text-muted-foreground text-center">
                    Select an option above to continue.
                  </p>
                )}
              </div>
            )}

            {/* ---- No candidate — standalone only ---- */}
            {!showCandidateUI && (
              <div className="rounded-xl border border-border bg-card p-6 shadow-soft space-y-3">
                <div>
                  <h2 className="text-sm font-semibold uppercase tracking-[0.15em] text-muted-foreground">
                    Upload mode
                  </h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    No matching bill was found in the catalog. This will be uploaded as a standalone bill.
                  </p>
                </div>

                <div
                  role="radio"
                  aria-checked={commitMode === "standalone"}
                  tabIndex={0}
                  onClick={() => setCommitMode("standalone")}
                  onKeyDown={(e) => {
                    if (e.key === " " || e.key === "Enter") setCommitMode("standalone")
                  }}
                  className={`cursor-pointer rounded-xl border p-4 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    commitMode === "standalone"
                      ? "border-primary bg-primary/5"
                      : "border-border bg-background hover:bg-secondary/40"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <div
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
                        commitMode === "standalone"
                          ? "border-primary bg-primary"
                          : "border-muted-foreground/40 bg-background"
                      }`}
                    >
                      {commitMode === "standalone" && (
                        <div className="h-1.5 w-1.5 rounded-full bg-primary-foreground" />
                      )}
                    </div>
                    <div>
                      <p className="text-sm font-medium">Upload as standalone bill</p>
                      <p className="text-xs text-muted-foreground">
                        Title: <span className="text-foreground">{confirmTitle || pdfTitle}</span>
                      </p>
                    </div>
                  </div>
                </div>

                {commitMode === null && (
                  <p className="text-xs text-muted-foreground text-center">
                    Select an option above to continue.
                  </p>
                )}
              </div>
            )}

            {/* Commit error */}
            {commitError && (
              <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                {commitError}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={handleCancelReview}>
                Back
              </Button>
              <Button
                type="submit"
                disabled={!canCommit || isSubmitting}
                className="bg-primary text-primary-foreground min-w-[140px]"
              >
                {isSubmitting ? (
                  <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Uploading…</>
                ) : (
                  <>Upload <ArrowRight className="ml-1.5 h-4 w-4" /></>
                )}
              </Button>
            </div>
          </form>
        )}

        {/* ------------------------------------------------------------------ */}
        {/* Congress.gov tab (untouched)                                        */}
        {/* ------------------------------------------------------------------ */}
        {uploadMode === "congress" && <form onSubmit={handleSubmit} className="mt-6 space-y-6">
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
                              month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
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
        </form>}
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
