/**
 * POST /api/catalog/upload
 *
 * Backward-compatible single-shot upload endpoint.
 *
 * This is a thin wrapper that internally calls the γ.0 inspect + commit flow
 * in sequence so the existing upload UI in /dashboard/upload/page.tsx continues
 * to work without modification.
 *
 * γ.2 will update the UI to call /inspect + /commit directly with the
 * Attach/Standalone radio + candidates display.  Until then, this wrapper
 * maintains full backward compatibility.
 */

import { NextResponse } from "next/server"
import { auth } from "@/../auth"
import { cacheUpload, removeCachedUpload } from "@/lib/upload-cache"
import { ensureDb, query } from "@/lib/db"
import {
  ingestCatalogBill,
  addVersionToCatalogBill,
  subscribeUserToBill,
  getCatalogBillById,
} from "@/lib/bills"
import { getOrExtractSections } from "@/lib/section-parser"
import { enqueueDiffJob } from "@/lib/diff-queue"

export const runtime = "nodejs"

export async function POST(request: Request) {
  await ensureDb()
  const session = await auth()
  const userId = session?.user?.id
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  let formData: FormData
  try {
    formData = await request.formData()
  } catch {
    return NextResponse.json({ error: "Invalid form data" }, { status: 400 })
  }

  const file = formData.get("file")
  const title = formData.get("title")?.toString().trim()
  const versionLabel = formData.get("versionLabel")?.toString().trim() || "Uploaded"
  const billType = formData.get("billType")?.toString() || "HR"
  const congress = Number(formData.get("congress") ?? 119)

  if (!file || !(file instanceof Blob)) {
    return NextResponse.json({ error: "file is required" }, { status: 400 })
  }
  if (!title) {
    return NextResponse.json({ error: "title is required" }, { status: 400 })
  }
  if (file.type !== "application/pdf" && !(file as File).name?.endsWith(".pdf")) {
    return NextResponse.json({ error: "Only PDF files are supported" }, { status: 400 })
  }

  // --- Extract + normalize (same as inspect) ---
  let text: string
  let cleanupApplied: import("@/lib/pdf-normalize").PdfCleanupRecord | null = null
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

  // Run identification (non-blocking; ignore failures)
  let candidates: import("@/lib/bill-identify").BillCandidate[] = []
  try {
    const { identifyBill } = await import("@/lib/bill-identify")
    candidates = await identifyBill(text)
  } catch {
    candidates = []
  }

  // Store in cache so the flow mirrors inspect→commit (token is discarded below)
  const uploadToken = cacheUpload({
    text,
    cleanupApplied,
    candidates,
    filename: (file as File).name ?? "upload.pdf",
    mimetype: file.type || "application/pdf",
    sizeBytes: file.size,
  })

  // --- Standalone commit (mode="standalone") ---
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)
  const number = slug

  try {
    const billId = await ingestCatalogBill({
      congress,
      billType,
      number,
      title,
      chamber: billType.startsWith("S") ? "senate" : "house",
    })

    const versionId = await addVersionToCatalogBill({
      billId,
      versionCode: `upload-${Date.now()}`,
      label: versionLabel,
      date: new Date().toISOString().slice(0, 10),
      text,
      xml: null,
      source: "upload",
      congressUrl: null,
      cleanupApplied,
    })

    await subscribeUserToBill(userId, billId)
    const bill = await getCatalogBillById(billId)

    let jobId: string | null = null
    try {
      await getOrExtractSections(versionId)
      const prevVersions = await query<{ id: string }>(
        `SELECT id FROM bill_versions WHERE bill_id = ? AND id != ?
         ORDER BY IFNULL(NULLIF(date, ''), '0') DESC, version_code DESC
         LIMIT 1`,
        [billId, versionId]
      )
      if (prevVersions.length > 0) {
        const enq = await enqueueDiffJob({
          fromVersion: prevVersions[0].id,
          toVersion: versionId,
          source: "upload",
          accountId: userId,
        })
        if (enq.status !== "done") jobId = enq.jobId
      }
    } catch {
      // Non-fatal.
    }

    // Clean up cache entry (data now persisted to DB)
    removeCachedUpload(uploadToken)

    return NextResponse.json({ billId, bill, jobId }, { status: 201 })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Upload failed"
    return NextResponse.json({ error: message }, { status: 422 })
  }
}
