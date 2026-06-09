/**
 * diff-worker — long-running consumer of the diff_jobs queue.
 *
 * - Polls every WORKER_TICK_MS (default 1500ms).
 * - Processes up to DIFF_WORKER_CONCURRENCY jobs in parallel.
 * - SIGTERM: stop claiming new jobs, await in-flight, exit cleanly.
 * - On startup, runs reapStaleJobs() to reset any 'running' rows stuck > 10min.
 *
 * Run inside the docker-compose `diff-worker` service. Only ONE worker
 * container should run at a time per environment — Python concurrency is
 * also semaphored module-locally in `python-diff.ts`, and the two caps
 * don't stack across processes.
 */

import { claimNextJob, finishJob, reapStaleJobs, type DiffJobRow } from "@/lib/diff-queue"
import { getOrComputeSectionDiff } from "@/lib/section-diff"
import { ensureDb, queryOne, execute } from "@/lib/db"

const WORKER_ID = process.env.HOSTNAME ?? `diff-worker-${process.pid}`
const TICK_MS = Number(process.env.WORKER_TICK_MS ?? 1500)
const CONCURRENCY = Math.max(1, Number(process.env.DIFF_WORKER_CONCURRENCY ?? 2))

let shuttingDown = false
const inFlight = new Set<Promise<void>>()

/**
 * Check whether either version in the job is a public-law version.
 *
 * §1b posture: PL versions are never diff anchors. ENR is the canonical
 * content of what became law; PL has a Statutes-at-Large layout that
 * yields 1 parsed section from 2.8 MB of text, producing a structurally
 * hostile asymmetric pair (Task #9: NDAA 118-hr-2670 enrolled 988 sections
 * vs public-law 1 section → Python DeltaTrack SIGKILL at 120 s).
 *
 * Simplest path with no schema change: delete the job and log the reason.
 * Existing PL diff rows in section_diffs are left untouched (low surface
 * area; future cleanup migration if they cause weirdness).
 */
async function isPublicLawJob(job: DiffJobRow): Promise<boolean> {
  const row = await queryOne<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM bill_versions
     WHERE id IN (?, ?) AND version_code = 'public-law'`,
    [job.from_version, job.to_version]
  )
  return (row?.cnt ?? 0) > 0
}

async function runJob(job: DiffJobRow): Promise<void> {
  const t0 = Date.now()

  // §1b: skip any job that involves a PL version on either side.
  if (await isPublicLawJob(job)) {
    console.log(`[worker ${WORKER_ID}] skip-pl job=${job.id.slice(0, 8)} — PL versions are not diff anchors (§1b posture)`)
    await execute("DELETE FROM diff_jobs WHERE id = ?", [job.id])
    return
  }

  try {
    const diff = await getOrComputeSectionDiff(job.from_version, job.to_version, {
      afterSeq: null,
      limit: 1,
      filter: "all",
      includeSummary: false,
    })
    await finishJob(job.id, { diffId: diff.id })
    console.log(`[worker ${WORKER_ID}] done job=${job.id.slice(0, 8)} diff=${diff.id.slice(0, 8)} ms=${Date.now() - t0} src=${job.source}`)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    await finishJob(job.id, { error: msg })
    console.warn(`[worker ${WORKER_ID}] error job=${job.id.slice(0, 8)} ms=${Date.now() - t0}: ${msg}`)
  }
}

async function tick(): Promise<void> {
  if (shuttingDown) return
  while (inFlight.size < CONCURRENCY) {
    const job = await claimNextJob(WORKER_ID)
    if (!job) break
    const p = runJob(job).finally(() => inFlight.delete(p))
    inFlight.add(p)
  }
}

async function main(): Promise<void> {
  await ensureDb()
  const reaped = await reapStaleJobs()
  if (reaped > 0) console.log(`[worker ${WORKER_ID}] reaped ${reaped} stale running job(s)`)
  console.log(`[worker ${WORKER_ID}] online concurrency=${CONCURRENCY} tick=${TICK_MS}ms`)

  while (!shuttingDown) {
    try {
      await tick()
    } catch (err) {
      console.error(`[worker ${WORKER_ID}] tick error:`, err)
    }
    await new Promise((r) => setTimeout(r, TICK_MS))
  }

  console.log(`[worker ${WORKER_ID}] draining ${inFlight.size} in-flight job(s)…`)
  await Promise.allSettled(Array.from(inFlight))
  console.log(`[worker ${WORKER_ID}] exit`)
  process.exit(0)
}

for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.on(sig, () => {
    if (shuttingDown) return
    console.log(`[worker ${WORKER_ID}] ${sig} received; shutting down`)
    shuttingDown = true
  })
}

main().catch((err) => {
  console.error(`[worker ${WORKER_ID}] fatal:`, err)
  process.exit(1)
})
