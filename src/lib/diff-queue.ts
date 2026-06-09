/**
 * MySQL-backed diff-job queue.
 *
 * - `is_active` is a generated column that is NULL when status is terminal,
 *   so the (from_version, to_version, is_active) unique key only blocks new
 *   inserts while a queued/running job exists. Terminal rows accumulate
 *   without colliding.
 * - claimNextJob uses NULL-safe equality (`<=>`) so all account_id=NULL
 *   system jobs share one fairness bucket.
 * - reapStaleJobs resets running jobs older than `STALE_RUNNING_MS` to
 *   queued. Called at worker startup; safe to call any time.
 */

import { query, queryOne, execute } from "./db"

export type DiffJobStatus = "queued" | "running" | "done" | "error"
export type DiffJobSource = "upload" | "compare" | "poll" | "backfill"

export interface DiffJobRow {
  id: string
  from_version: string
  to_version: string
  status: DiffJobStatus
  priority: number
  account_id: string | null
  source: DiffJobSource
  attempts: number
  error: string | null
  worker_id: string | null
  enqueued_at: number
  claimed_at: number | null
  finished_at: number | null
  diff_id: string | null
}

export type EnqueueResult =
  | { status: "done"; diffId: string }
  | { status: "queued" | "running"; jobId: string }

const STALE_RUNNING_MS = 10 * 60 * 1000 // 10 minutes
const PER_ACCOUNT_CAP = Number(process.env.DIFF_PER_ACCOUNT_CAP ?? 1)

export async function enqueueDiffJob(opts: {
  fromVersion: string
  toVersion: string
  source: DiffJobSource
  accountId?: string | null
  priority?: number
}): Promise<EnqueueResult> {
  const { fromVersion, toVersion, source } = opts
  const accountId = opts.accountId ?? null
  const priority = opts.priority ?? 100

  // 1. Cache check — if the diff already exists, return done immediately.
  const cached = await queryOne<{ id: string }>(
    "SELECT id FROM section_diffs WHERE from_version = ? AND to_version = ?",
    [fromVersion, toVersion]
  )
  if (cached) return { status: "done", diffId: cached.id }

  // 2. Active job check — return existing job if queued or running.
  const existing = await queryOne<{ id: string; status: DiffJobStatus }>(
    `SELECT id, status FROM diff_jobs
     WHERE from_version = ? AND to_version = ? AND is_active = 1
     LIMIT 1`,
    [fromVersion, toVersion]
  )
  if (existing) return { status: existing.status as "queued" | "running", jobId: existing.id }

  // 3. Insert. If a concurrent enqueue won the race, recover by re-reading.
  const jobId = crypto.randomUUID()
  try {
    await execute(
      `INSERT INTO diff_jobs
         (id, from_version, to_version, status, priority, account_id, source, attempts, enqueued_at)
       VALUES (?, ?, ?, 'queued', ?, ?, ?, 0, ?)`,
      [jobId, fromVersion, toVersion, priority, accountId, source, Date.now()]
    )
    return { status: "queued", jobId }
  } catch (err) {
    // ER_DUP_ENTRY: another writer enqueued at the same time. Read it back.
    if (isDuplicateKeyError(err)) {
      const winner = await queryOne<{ id: string; status: DiffJobStatus }>(
        `SELECT id, status FROM diff_jobs
         WHERE from_version = ? AND to_version = ? AND is_active = 1
         LIMIT 1`,
        [fromVersion, toVersion]
      )
      if (winner) return { status: winner.status as "queued" | "running", jobId: winner.id }
    }
    throw err
  }
}

export async function claimNextJob(workerId: string): Promise<DiffJobRow | null> {
  // Per-account fairness: don't claim a job whose account already has
  // PER_ACCOUNT_CAP jobs running. NULL-safe `<=>` lets system jobs share one bucket.
  const candidate = await queryOne<DiffJobRow>(
    `SELECT j.* FROM diff_jobs j
     WHERE j.status = 'queued'
       AND (
         SELECT COUNT(*) FROM diff_jobs j2
         WHERE j2.status = 'running' AND j2.account_id <=> j.account_id
       ) < ?
     ORDER BY j.priority ASC, j.enqueued_at ASC
     LIMIT 1`,
    [PER_ACCOUNT_CAP]
  )
  if (!candidate) return null

  // Atomic claim: only succeed if the row is still queued.
  const claimed = await execute(
    `UPDATE diff_jobs
        SET status = 'running', worker_id = ?, claimed_at = ?, attempts = attempts + 1
      WHERE id = ? AND status = 'queued'`,
    [workerId, Date.now(), candidate.id]
  )
  if (claimed.affectedRows === 0) return null // lost the race
  return { ...candidate, status: "running", worker_id: workerId, claimed_at: Date.now(), attempts: candidate.attempts + 1 }
}

export async function finishJob(
  jobId: string,
  result: { diffId: string } | { error: string }
): Promise<void> {
  if ("diffId" in result) {
    await execute(
      `UPDATE diff_jobs
          SET status = 'done', diff_id = ?, finished_at = ?, error = NULL
        WHERE id = ?`,
      [result.diffId, Date.now(), jobId]
    )
  } else {
    await execute(
      `UPDATE diff_jobs
          SET status = 'error', error = ?, finished_at = ?
        WHERE id = ?`,
      [result.error.slice(0, 4000), Date.now(), jobId]
    )
  }
}

export async function reapStaleJobs(): Promise<number> {
  const cutoff = Date.now() - STALE_RUNNING_MS
  const result = await execute(
    `UPDATE diff_jobs
        SET status = 'queued', worker_id = NULL, claimed_at = NULL
      WHERE status = 'running' AND claimed_at < ?`,
    [cutoff]
  )
  return result.affectedRows
}

export async function getDiffJob(jobId: string): Promise<DiffJobRow | null> {
  return await queryOne<DiffJobRow>("SELECT * FROM diff_jobs WHERE id = ?", [jobId])
}

export async function queuedAhead(jobId: string): Promise<number> {
  const row = await queryOne<{ ahead: number }>(
    `SELECT COUNT(*) AS ahead FROM diff_jobs j
     WHERE j.status = 'queued'
       AND (j.priority, j.enqueued_at) <
           (SELECT priority, enqueued_at FROM diff_jobs WHERE id = ?)`,
    [jobId]
  )
  return Number(row?.ahead ?? 0)
}

function isDuplicateKeyError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false
  const e = err as { code?: string; errno?: number }
  return e.code === "ER_DUP_ENTRY" || e.errno === 1062
}
