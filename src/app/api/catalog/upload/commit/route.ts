/**
 * POST /api/catalog/upload/commit
 *
 * γ.0 — Phase 2 of the inspect → commit upload workflow.
 *
 * Accepts a JSON body referencing a prior /inspect upload token plus user-
 * declared metadata. Writes the bill + version to the DB and enqueues a diff
 * job if applicable.  Clears the upload-cache entry on success.
 *
 * Request body:
 * {
 *   uploadToken:    string          // from /inspect response
 *   mode:           "attach" | "standalone"
 *   // standalone-only fields:
 *   title?:         string
 *   versionLabel?:  string
 *   billType?:      string
 *   congress?:      number
 *   // attach-only fields:
 *   existingBillId?: string
 * }
 *
 * Response: { billId, bill, jobId }
 *
 * Errors:
 *   400 — missing/invalid body
 *   401 — not authenticated
 *   404 — uploadToken not found (never existed or expired)
 *   422 — invalid mode or other processing error
 */

import { NextResponse } from "next/server"
import { auth } from "@/../auth"
import { getCachedUpload, removeCachedUpload } from "@/lib/upload-cache"
import {
  ingestCatalogBill,
  addVersionToCatalogBill,
  subscribeUserToBill,
  getCatalogBillById,
} from "@/lib/bills"
import { ensureDb, query } from "@/lib/db"
import { getOrExtractSections } from "@/lib/section-parser"
import { enqueueDiffJob } from "@/lib/diff-queue"
import { fetchAndPersistGovinfoPdf } from "@/lib/govinfo-pdf-fetch"

export const runtime = "nodejs"

interface CommitBody {
  uploadToken: string
  mode: "attach" | "standalone"
  title?: string
  versionLabel?: string
  billType?: string
  congress?: number
  existingBillId?: string
}

export async function POST(request: Request) {
  await ensureDb()

  // Auth gate
  const session = await auth()
  const userId = session?.user?.id
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  // Parse JSON body
  let body: CommitBody
  try {
    body = (await request.json()) as CommitBody
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const { uploadToken, mode, existingBillId } = body
  const title = body.title?.trim()
  const versionLabel = body.versionLabel?.trim() || `Draft upload — ${new Date().toISOString().slice(0, 10)}`
  const billType = body.billType || "HR"
  const congress = Number(body.congress ?? 119)

  if (!uploadToken) {
    return NextResponse.json({ error: "uploadToken is required" }, { status: 400 })
  }
  if (mode !== "attach" && mode !== "standalone") {
    return NextResponse.json(
      { error: 'mode must be "attach" or "standalone"' },
      { status: 400 }
    )
  }

  // Retrieve cached upload
  const cached = getCachedUpload(uploadToken)
  if (!cached) {
    return NextResponse.json(
      { error: "Upload token not found or expired" },
      { status: 404 }
    )
  }

  const { text, cleanupApplied } = cached

  try {
    let billId: string

    if (mode === "standalone") {
      // Standalone: generate a slug bill number from the title (same as current route)
      if (!title) {
        return NextResponse.json({ error: "title is required for standalone mode" }, { status: 400 })
      }

      const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)
      const number = slug

      billId = await ingestCatalogBill({
        congress,
        billType,
        number,
        title,
        chamber: billType.startsWith("S") ? "senate" : "house",
      })
    } else {
      // Attach: validate the target bill exists
      if (!existingBillId) {
        return NextResponse.json(
          { error: "existingBillId is required for attach mode" },
          { status: 400 }
        )
      }

      const existingBill = await getCatalogBillById(existingBillId)
      if (!existingBill) {
        return NextResponse.json(
          { error: "existingBillId not found in catalog" },
          { status: 422 }
        )
      }

      // Attaching to a shared catalog bill is allowed for any authenticated user.
      // (Visibility filtering of the new upload version is enforced by migration 018
      // which adds uploaded_by_user_id — not yet applied as of γ.0.)
      billId = existingBillId
    }

    // γ.3: write uploaded_by_user_id on every upload version so the privacy
    // filter in bills.ts can enforce per-user visibility.
    //
    // For standalone mode: if the top candidate had confidence >= medium (0.55),
    // record it as aligned_to_congress_bill_id so late re-alignment is possible.
    // For attach mode: aligned_to_congress_bill_id is null (the bill_id IS the
    // matched bill; recording it twice would be redundant).
    const MEDIUM_CONFIDENCE = 0.55
    const topCandidate = cached.candidates[0] ?? null
    const alignedToCongressBillId =
      mode === "standalone" &&
      topCandidate !== null &&
      topCandidate.confidence >= MEDIUM_CONFIDENCE
        ? topCandidate.billId
        : null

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
      uploadedByUserId: userId,
      alignedToCongressBillId,
    })

    await subscribeUserToBill(userId, billId)
    const bill = await getCatalogBillById(billId)

    // Section extraction + diff enqueue (same logic as the original upload route)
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
      // Non-fatal: user can still browse; diff will compute on demand.
    }

    // γ.7.3: For attach mode, lazily fetch the govinfo PDF twin of the latest
    // full-text XML version so diff comparisons use PDF↔PDF when possible.
    // Wrapped in try/catch — failure must never cause the commit to fail.
    if (mode === "attach") {
      try {
        const xmlVersions = await query<{ id: string }>(
          `SELECT id FROM bill_versions
            WHERE bill_id = ?
              AND kind = 'full_text'
              AND source IN ('congress','govinfo')
              AND uploaded_by_user_id IS NULL
            ORDER BY created_at DESC
            LIMIT 1`,
          [billId]
        )
        if (xmlVersions.length > 0) {
          const pdfResult = await fetchAndPersistGovinfoPdf(xmlVersions[0].id)
          if (pdfResult.ok && !pdfResult.isExisting) {
            // Enqueue a PDF↔PDF diff: upload as from, govinfo-pdf as to
            try {
              const pdfEnq = await enqueueDiffJob({
                fromVersion: versionId,
                toVersion: pdfResult.pdfVersionId,
                source: "upload",
                accountId: userId,
              })
              if (pdfEnq.status !== "done" && !jobId) jobId = pdfEnq.jobId
            } catch {
              // Non-fatal: PDF↔PDF diff will compute on demand
            }
          } else if (!pdfResult.ok) {
            console.log(
              `[commit] govinfo PDF fetch skipped for xmlVersion=${xmlVersions[0].id}: ${pdfResult.reason}${pdfResult.detail ? ` — ${pdfResult.detail}` : ""}`
            )
          }
        }
      } catch (govinfoPdfErr) {
        console.error("[commit] govinfo PDF fetch block failed (non-fatal):", govinfoPdfErr)
      }
    }

    // Clear the upload-cache entry now that it's committed to DB
    removeCachedUpload(uploadToken)

    return NextResponse.json({ billId, bill, jobId }, { status: 201 })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Commit failed"
    return NextResponse.json({ error: message }, { status: 422 })
  }
}
