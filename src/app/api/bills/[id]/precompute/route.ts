import { NextResponse } from "next/server"
import { ensureDb, query } from "@/lib/db"
import { getOrExtractSections } from "@/lib/section-parser"
import { getOrComputeSectionDiff } from "@/lib/section-diff"

// Pre-computes all expensive derived data for a bill so tabs load instantly.
// Safe to call repeatedly — all functions are idempotent (getOrCompute*).
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  await ensureDb()
  const { id } = await params

  const versions = await query<{ id: string }>(
    "SELECT id FROM bill_versions WHERE bill_id = ? ORDER BY created_at ASC",
    [id]
  )

  if (versions.length === 0) {
    return NextResponse.json({ error: "Bill not found or has no versions" }, { status: 404 })
  }

  const results: { versionId: string; sections: number; diffs: number; errors: string[] } = {
    versionId: versions[versions.length - 1].id,
    sections: 0,
    diffs: 0,
    errors: [],
  }

  // 1. Extract sections for all versions
  for (const v of versions) {
    try {
      const secs = await getOrExtractSections(v.id)
      results.sections += secs.length
    } catch (err) {
      results.errors.push(`sections ${v.id.slice(0, 8)}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  // 2. Compute section diffs between every consecutive version pair
  for (let i = 1; i < versions.length; i++) {
    try {
      await getOrComputeSectionDiff(versions[i - 1].id, versions[i].id)
      results.diffs++
    } catch (err) {
      results.errors.push(`diff ${versions[i - 1].id.slice(0, 8)}→${versions[i].id.slice(0, 8)}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  return NextResponse.json(results)
}
