import { NextResponse } from "next/server"
import { ensureDb } from "@/lib/db"
import { getDiffJob, queuedAhead } from "@/lib/diff-queue"

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  await ensureDb()
  const { id } = await params
  const job = await getDiffJob(id)
  if (!job) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }
  const ahead = job.status === "queued" ? await queuedAhead(id) : 0
  return NextResponse.json({
    status: job.status,
    diffId: job.diff_id,
    error: job.error,
    queuedAhead: ahead,
    enqueuedAt: job.enqueued_at,
    finishedAt: job.finished_at,
  })
}
