import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import {
  cacheUpload,
  getCachedUpload,
  removeCachedUpload,
  clearExpired,
  cacheSize,
  clearAll,
} from "./upload-cache"

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeUpload(overrides: Partial<Parameters<typeof cacheUpload>[0]> = {}) {
  return {
    text: "Be it enacted by the Senate and House of Representatives...",
    cleanupApplied: null,
    candidates: [],
    filename: "test.pdf",
    mimetype: "application/pdf",
    sizeBytes: 1024,
    ...overrides,
  }
}

beforeEach(() => {
  clearAll()
})

afterEach(() => {
  vi.useRealTimers()
  clearAll()
})

// ---------------------------------------------------------------------------
// Token uniqueness
// ---------------------------------------------------------------------------

describe("cacheUpload", () => {
  it("returns a non-empty string token", () => {
    const token = cacheUpload(makeUpload())
    expect(typeof token).toBe("string")
    expect(token.length).toBeGreaterThan(0)
  })

  it("returns different tokens for successive uploads", () => {
    const a = cacheUpload(makeUpload())
    const b = cacheUpload(makeUpload())
    const c = cacheUpload(makeUpload())
    expect(a).not.toBe(b)
    expect(b).not.toBe(c)
    expect(a).not.toBe(c)
  })
})

// ---------------------------------------------------------------------------
// Basic retrieval
// ---------------------------------------------------------------------------

describe("getCachedUpload", () => {
  it("returns the stored upload for a valid token", () => {
    const data = makeUpload({ text: "hello world pdf" })
    const token = cacheUpload(data)
    const result = getCachedUpload(token)
    expect(result).not.toBeNull()
    expect(result!.text).toBe("hello world pdf")
    expect(result!.filename).toBe("test.pdf")
  })

  it("returns null for an unknown token", () => {
    expect(getCachedUpload("does-not-exist")).toBeNull()
  })

  it("does NOT remove entry on read (commit clears explicitly)", () => {
    const token = cacheUpload(makeUpload())
    const first = getCachedUpload(token)
    const second = getCachedUpload(token)
    expect(first).not.toBeNull()
    expect(second).not.toBeNull()
  })
})

// ---------------------------------------------------------------------------
// Explicit removal
// ---------------------------------------------------------------------------

describe("removeCachedUpload", () => {
  it("removes the entry so subsequent reads return null", () => {
    const token = cacheUpload(makeUpload())
    expect(getCachedUpload(token)).not.toBeNull()
    removeCachedUpload(token)
    expect(getCachedUpload(token)).toBeNull()
  })

  it("is a no-op for an unknown token", () => {
    expect(() => removeCachedUpload("nope")).not.toThrow()
  })
})

// ---------------------------------------------------------------------------
// TTL / expiry
// ---------------------------------------------------------------------------

describe("TTL", () => {
  it("returns null for an entry past the 15-minute TTL", () => {
    vi.useFakeTimers()

    const token = cacheUpload(makeUpload())
    // Advance time past 15 minutes
    vi.advanceTimersByTime(15 * 60 * 1000 + 1)

    // getCachedUpload checks TTL inline and evicts on read
    const result = getCachedUpload(token)
    expect(result).toBeNull()
  })

  it("still returns entry just before TTL expires", () => {
    vi.useFakeTimers()

    const token = cacheUpload(makeUpload())
    // Advance to 1 ms before TTL
    vi.advanceTimersByTime(15 * 60 * 1000 - 1)

    const result = getCachedUpload(token)
    expect(result).not.toBeNull()
  })
})

// ---------------------------------------------------------------------------
// clearExpired
// ---------------------------------------------------------------------------

describe("clearExpired", () => {
  it("evicts only entries that have passed TTL", () => {
    vi.useFakeTimers()

    const tokenA = cacheUpload(makeUpload({ filename: "a.pdf" }))
    vi.advanceTimersByTime(5 * 60 * 1000)  // +5 min
    const tokenB = cacheUpload(makeUpload({ filename: "b.pdf" }))

    // Advance time so A is past TTL but B is not
    vi.advanceTimersByTime(11 * 60 * 1000)  // total 16 min for A, 11 min for B

    clearExpired()

    // A should be gone; B should remain
    expect(cacheSize()).toBe(1)
    expect(getCachedUpload(tokenA)).toBeNull()
    expect(getCachedUpload(tokenB)).not.toBeNull()
  })
})
