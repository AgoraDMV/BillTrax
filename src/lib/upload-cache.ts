/**
 * In-memory upload cache for the inspect → commit workflow.
 *
 * γ.0: Stores extracted + normalized PDF content keyed by a random token
 * so that the commit endpoint can retrieve it without re-parsing the PDF.
 *
 * TTL is 15 minutes. A sweeper interval runs every 60s to evict stale entries.
 * The sweeper is guarded against double-init across Next.js HMR cycles via a
 * global singleton flag.
 */

import type { PdfCleanupRecord } from "@/lib/pdf-normalize"
import type { BillCandidate } from "@/lib/bill-identify"

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface CachedUpload {
  text: string
  cleanupApplied: PdfCleanupRecord | null
  candidates: BillCandidate[]
  filename: string
  mimetype: string
  sizeBytes: number
  createdAt: number  // Date.now()
}

// ---------------------------------------------------------------------------
// Singleton cache — survives HMR via globalThis
// ---------------------------------------------------------------------------

const TTL_MS = 15 * 60 * 1000     // 15 minutes
const SWEEP_INTERVAL_MS = 60_000   // 60 seconds

const globalForCache = globalThis as typeof globalThis & {
  _uploadCache?: Map<string, CachedUpload>
  _uploadCacheSweeperStarted?: boolean
}

if (!globalForCache._uploadCache) {
  globalForCache._uploadCache = new Map<string, CachedUpload>()
}

const cache = globalForCache._uploadCache!

// Start sweeper only once (guard against HMR double-init)
if (!globalForCache._uploadCacheSweeperStarted) {
  globalForCache._uploadCacheSweeperStarted = true
  const sweepInterval = setInterval(() => {
    clearExpired()
  }, SWEEP_INTERVAL_MS)

  // Don't hold the Node.js process open on account of this timer
  if (sweepInterval.unref) sweepInterval.unref()
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Store a parsed upload and return a random opaque token for later retrieval.
 */
export function cacheUpload(data: Omit<CachedUpload, "createdAt">): string {
  const token = crypto.randomUUID()
  cache.set(token, { ...data, createdAt: Date.now() })
  return token
}

/**
 * Retrieve a cached upload by token.
 * Returns null if the token is unknown or the entry has expired.
 * Does NOT remove the entry — commit removes it explicitly after writing to DB.
 */
export function getCachedUpload(token: string): CachedUpload | null {
  const entry = cache.get(token)
  if (!entry) return null
  if (Date.now() - entry.createdAt > TTL_MS) {
    cache.delete(token)
    return null
  }
  return entry
}

/**
 * Remove a cached upload by token (called by the commit endpoint on success).
 */
export function removeCachedUpload(token: string): void {
  cache.delete(token)
}

/**
 * Evict all entries whose TTL has elapsed. Called automatically by the sweeper.
 * Also exported so tests can call it directly.
 */
export function clearExpired(): void {
  const now = Date.now()
  for (const [token, entry] of cache.entries()) {
    if (now - entry.createdAt > TTL_MS) {
      cache.delete(token)
    }
  }
}

/** Exposed for testing — direct access to the cache size */
export function cacheSize(): number {
  return cache.size
}

/** Exposed for testing — clear ALL entries (use in test teardown only) */
export function clearAll(): void {
  cache.clear()
}
