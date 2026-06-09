/**
 * POST /api/catalog/upload/inspect
 *
 * γ.0 — Phase 1 of the inspect → commit upload workflow.
 *
 * Accepts a PDF file via FormData. Extracts text, normalizes it, runs bill
 * identification, stores the result in the in-memory upload-cache, and returns
 * a token the client can pass to /commit.  No DB writes happen here.
 *
 * Request:  FormData { file: PDF Blob }
 * Response: { uploadToken, textPreview, textLength, cleanupApplied, candidates }
 *
 * Errors:
 *   400 — missing or non-PDF file
 *   401 — not authenticated
 *   422 — PDF could not be parsed
 */

import { NextResponse } from "next/server"
import { auth } from "@/../auth"
import { cacheUpload } from "@/lib/upload-cache"

export const runtime = "nodejs"

export async function POST(request: Request) {
  // Auth gate
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  // Parse FormData
  let formData: FormData
  try {
    formData = await request.formData()
  } catch {
    return NextResponse.json({ error: "Invalid form data" }, { status: 400 })
  }

  const file = formData.get("file")
  if (!file || !(file instanceof Blob)) {
    return NextResponse.json({ error: "file is required" }, { status: 400 })
  }

  const filename = (file as File).name ?? "upload.pdf"
  const mimetype = file.type || "application/pdf"

  if (mimetype !== "application/pdf" && !filename.endsWith(".pdf")) {
    return NextResponse.json({ error: "Only PDF files are supported" }, { status: 400 })
  }

  // Extract + normalize PDF text
  let text: string
  let cleanupApplied: import("@/lib/pdf-normalize").PdfCleanupRecord | null = null
  const sizeBytes = file.size

  try {
    const buffer = Buffer.from(await file.arrayBuffer())
    const pdfParse = (await import("pdf-parse")).default
    const result = await pdfParse(buffer)
    const { normalizePdfText } = await import("@/lib/pdf-normalize")
    const normalized = normalizePdfText(result.text.trim())
    text = normalized.text
    cleanupApplied = normalized.cleanupApplied
  } catch (err) {
    const msg = err instanceof Error ? err.message : "PDF extraction failed"
    return NextResponse.json({ error: msg }, { status: 422 })
  }

  if (!text) {
    return NextResponse.json({ error: "Could not extract text from PDF" }, { status: 422 })
  }

  // Bill identification — feature-flag guarded so this isn't blocking if the
  // module has issues.  Returns [] on any failure.
  let candidates: import("@/lib/bill-identify").BillCandidate[] = []
  try {
    const { identifyBill } = await import("@/lib/bill-identify")
    candidates = await identifyBill(text)
  } catch {
    // Identification failure is non-fatal — caller sees empty candidates array
    candidates = []
  }

  // Store in upload-cache
  const uploadToken = cacheUpload({
    text,
    cleanupApplied,
    candidates,
    filename,
    mimetype,
    sizeBytes,
  })

  return NextResponse.json(
    {
      uploadToken,
      textPreview: text.slice(0, 500),
      textLength: text.length,
      cleanupApplied,
      candidates,
    },
    { status: 200 }
  )
}
