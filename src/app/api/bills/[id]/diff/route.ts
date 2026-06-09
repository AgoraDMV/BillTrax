import { NextResponse } from "next/server"
import { getOrComputeSectionDiff } from "@/lib/section-diff"
import { enqueueDiffJob } from "@/lib/diff-queue"
import { ensureDb, queryOne, query } from "@/lib/db"
import { auth } from "@/../auth"

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  await ensureDb()
  await params
  const { searchParams } = new URL(request.url)
  const fromVersionId = searchParams.get("from")
  const toVersionId = searchParams.get("to")

  if (!fromVersionId || !toVersionId) {
    return NextResponse.json({ error: "from and to version IDs are required" }, { status: 400 })
  }

  const session = await auth()
  const userId = session?.user?.id ?? null

  // Privacy guard: ensure both requested versions are visible to the current viewer.
  // A version is visible if uploaded_by_user_id IS NULL (public) or equals the viewer.
  const visSql = userId
    ? "(uploaded_by_user_id IS NULL OR uploaded_by_user_id = ?)"
    : "uploaded_by_user_id IS NULL"
  const visibleVersions = await query<{ id: string }>(
    `SELECT id FROM bill_versions WHERE id IN (?, ?) AND ${visSql}`,
    userId ? [fromVersionId, toVersionId, userId] : [fromVersionId, toVersionId]
  )
  if (visibleVersions.length < 2) {
    return NextResponse.json({ error: "One or both versions not found or not accessible" }, { status: 404 })
  }

  const afterSeqParam = searchParams.get("after_seq")
  const afterSeq = afterSeqParam !== null
    ? (Number.isFinite(parseInt(afterSeqParam)) ? parseInt(afterSeqParam) : null)
    : null
  const limit = Math.min(200, Math.max(1, parseInt(searchParams.get("limit") ?? "25") || 25))
  const filter = searchParams.get("filter") === "all" ? "all" : "changed"
  const mode = searchParams.get("mode")
  const includeFullBodies = searchParams.get("full") === "1"

  // mode=async: if the diff is cached, return it inline. Otherwise enqueue a
  // background job and return 202 with the jobId so the client can poll.
  // Without mode=async, behavior is unchanged: compute inline (may be slow).
  if (mode === "async") {
    const cached = await queryOne<{ id: string }>(
      "SELECT id FROM section_diffs WHERE from_version = ? AND to_version = ?",
      [fromVersionId, toVersionId]
    )
    if (!cached) {
      const accountId = userId
      const enq = await enqueueDiffJob({
        fromVersion: fromVersionId,
        toVersion: toVersionId,
        source: "compare",
        accountId,
      })
      if (enq.status !== "done") {
        return NextResponse.json({ status: enq.status, jobId: enq.jobId }, { status: 202 })
      }
      // race: another worker computed it between the queryOne and the enqueue;
      // fall through to the inline read below.
    }
  }

  try {
    const diff = await getOrComputeSectionDiff(fromVersionId, toVersionId, { afterSeq, limit, filter, includeFullBodies })
    return NextResponse.json({ diff })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Diff computation failed"
    return NextResponse.json({ error: message }, { status: 422 })
  }
}
