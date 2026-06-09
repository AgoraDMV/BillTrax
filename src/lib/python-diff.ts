/**
 * DeltaTrack bridge — spawns scripts/diff_service.py as a child process.
 * Only runs server-side (Node.js ingest pipeline). Never called from the browser.
 */

import { spawn } from "child_process"
import path from "path"

export interface DiffSeg {
  type: "same" | "add" | "remove"
  text: string
}

export interface PythonFinancial {
  old_amounts: number[]
  new_amounts: number[]
  amounts_changed: boolean
  paired_amounts: (number | null)[][]
  has_amendment_annotations: boolean
}

export interface PythonDiffItem {
  op: "added" | "removed" | "modified" | "unchanged" | "moved"
  similarity: number | null
  matchPath: string[]
  displayPathOld: string[]
  displayPathNew: string[]
  heading: string
  sectionNumber: string
  oldText: string | null
  newText: string | null
  wordSegments: DiffSeg[] | null
  financial: PythonFinancial | null
}

const DIFF_TIMEOUT_MS = Number(process.env.DIFF_TIMEOUT_MS ?? 120_000)

// Module-local semaphore — at most MAX_PYTHON_CONCURRENCY DeltaTrack
// subprocesses in flight per Node process. Document: run only ONE worker
// container at this cap to avoid stacking heavy backfill against user load.
const MAX_PYTHON_CONCURRENCY = Math.max(1, Number(process.env.MAX_PYTHON_CONCURRENCY ?? 2))
let active = 0
const waiters: Array<() => void> = []
async function acquireSlot(): Promise<void> {
  if (active < MAX_PYTHON_CONCURRENCY) { active++; return }
  await new Promise<void>((r) => waiters.push(r))
  active++
}
function releaseSlot(): void {
  active--
  const next = waiters.shift()
  if (next) next()
}

export async function computeDiffWithDeltaTrack(
  fromXml: string,
  toXml: string,
): Promise<PythonDiffItem[]> {
  await acquireSlot()
  try {
    return await runDeltaTrack(fromXml, toXml)
  } finally {
    releaseSlot()
  }
}

function runDeltaTrack(fromXml: string, toXml: string): Promise<PythonDiffItem[]> {
  return new Promise((resolve, reject) => {
    const script = path.join(process.cwd(), "scripts", "diff_service.py")
    const proc = spawn("python3", [script])

    let out = ""
    let err = ""
    let timedOut = false
    proc.stdout.on("data", (d: Buffer) => (out += d.toString()))
    proc.stderr.on("data", (d: Buffer) => (err += d.toString()))

    const killer = setTimeout(() => {
      timedOut = true
      proc.kill("SIGKILL")
    }, DIFF_TIMEOUT_MS)

    proc.stdin.write(JSON.stringify({ from_xml: fromXml, to_xml: toXml }), "utf8")
    proc.stdin.end()

    proc.on("close", (code) => {
      clearTimeout(killer)
      if (timedOut) {
        reject(new Error(`DeltaTrack diff_service.py timed out after ${DIFF_TIMEOUT_MS}ms`))
        return
      }
      if (code !== 0) {
        reject(new Error(`DeltaTrack diff_service.py exited ${code}: ${err.slice(0, 500)}`))
      } else {
        try {
          resolve(JSON.parse(out) as PythonDiffItem[])
        } catch (e) {
          reject(new Error(`DeltaTrack output parse failed: ${e}`))
        }
      }
    })

    proc.on("error", (e) => {
      clearTimeout(killer)
      reject(new Error(`DeltaTrack spawn failed: ${e.message}`))
    })
  })
}
