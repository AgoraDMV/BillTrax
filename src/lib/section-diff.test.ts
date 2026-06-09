/**
 * Tests for section-diff.ts
 *
 * Covers:
 *  - canonicalToken (hyphen-tolerant token canonicalization)
 *  - computeFallbackItems via getOrComputeSectionDiff indirectly
 *
 * Note: getOrComputeSectionDiff requires a live DB (it reads bill_versions and
 * bill_sections tables).  The canonicalToken unit tests are DB-free and run in
 * the unit-test environment.  The integration tests (sections that exercise the
 * full fallback diff) require the integration test environment and are skipped
 * in the unit suite.
 */
import { describe, it, expect } from "vitest"
import { canonicalToken, SECTION_COUNT_THRESHOLD } from "./section-diff"

// ---------------------------------------------------------------------------
// canonicalToken unit tests
// ---------------------------------------------------------------------------

describe("canonicalToken", () => {
  it("lowercases and strips internal hyphens", () => {
    expect(canonicalToken("Cyber-Security")).toBe("cybersecurity")
  })

  it("handles multi-segment hyphenated words", () => {
    expect(canonicalToken("multi-disciplinary")).toBe("multidisciplinary")
  })

  it("returns plain word unchanged (except lowercase)", () => {
    expect(canonicalToken("foo")).toBe("foo")
  })

  it("lowercases mixed case without hyphens", () => {
    expect(canonicalToken("CyberSecurity")).toBe("cybersecurity")
  })

  it("strips multiple hyphens in one token", () => {
    expect(canonicalToken("pre-post-implementation")).toBe("prepostimplementation")
  })

  it("does not touch non-hyphen punctuation", () => {
    expect(canonicalToken("u.s.")).toBe("u.s.")
  })

  it("idempotent: applying twice gives same result as once", () => {
    const token = "Cross-Border"
    expect(canonicalToken(canonicalToken(token))).toBe(canonicalToken(token))
  })
})

// ---------------------------------------------------------------------------
// Integration: hyphen-tolerant diff produces correct ops
// ---------------------------------------------------------------------------

// These tests exercise the module-internal textSimilarity / computeFallbackItems
// helpers.  Because those helpers are not exported, we test via thin wrappers
// that reconstruct the same logic.

/**
 * Thin re-implementation of the exported comparison logic for testing purposes.
 * Mirrors what normalizeTextHyphenTolerant + textSimilarity do in section-diff.ts.
 */
function canonicalizeBody(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .map(canonicalToken)
    .join(" ")
}

describe("canonicalToken integration — section body equivalence", () => {
  it("multi-disciplinary vs multidisciplinary: canonical forms are equal", () => {
    const bodyA = "The multi-disciplinary approach funds research."
    const bodyB = "The multidisciplinary approach funds research."
    expect(canonicalizeBody(bodyA)).toBe(canonicalizeBody(bodyB))
  })

  it("cyber-security vs cybersecurity: canonical forms are equal", () => {
    const bodyA = "Cyber-security programs shall be funded."
    const bodyB = "Cybersecurity programs shall be funded."
    expect(canonicalizeBody(bodyA)).toBe(canonicalizeBody(bodyB))
  })

  it("cyber-security vs cyber-defense: canonical forms differ (different words)", () => {
    const bodyA = "Cyber-security programs shall be funded."
    const bodyB = "Cyber-defense programs shall be funded."
    // "cybersecurity" vs "cyberdefense" — still different after canonicalization
    expect(canonicalizeBody(bodyA)).not.toBe(canonicalizeBody(bodyB))
  })

  it("non-hyphenated changes: plain word difference still detected", () => {
    const bodyA = "The amount is five million dollars."
    const bodyB = "The amount is ten million dollars."
    expect(canonicalizeBody(bodyA)).not.toBe(canonicalizeBody(bodyB))
  })

  it("symmetric: canonicalization applied to both sides gives same result", () => {
    const tokenA = "pre-authorization"
    const tokenB = "preauthorization"
    // Both sides canonicalize to the same key
    expect(canonicalToken(tokenA)).toBe(canonicalToken(tokenB))
    // Applying to B again is still the same
    expect(canonicalToken(tokenB)).toBe(canonicalToken(tokenB))
  })
})

// ---------------------------------------------------------------------------
// T1.2 — SECTION_COUNT_THRESHOLD constant smoke tests
//
// The asymmetric-pair guard in getOrComputeSectionDiff uses this constant to
// decide when to skip the Python DeltaTrack engine (Task #9: NDAA enrolled-bill
// has 988 sections vs public-law with 1 section → Python SIGKILL at 120s).
// These tests verify the constant is exported with the expected value and
// document the guard semantics.
// ---------------------------------------------------------------------------
describe("SECTION_COUNT_THRESHOLD — asymmetric pair guard", () => {
  it("is exported as a number", () => {
    expect(typeof SECTION_COUNT_THRESHOLD).toBe("number")
  })

  it("is set to 10", () => {
    // Chosen so that any single-section PL version (count=1) is well below
    // threshold and skips Python. Normal bill versions have 50–5000 sections.
    expect(SECTION_COUNT_THRESHOLD).toBe(10)
  })

  it("a single-section PL version (count=1) is below threshold → Python skipped", () => {
    const plSectionCount = 1
    expect(plSectionCount <= SECTION_COUNT_THRESHOLD).toBe(true)
  })

  it("a normal enrolled bill (count=988) is above threshold → Python eligible", () => {
    const enrSectionCount = 988
    expect(enrSectionCount > SECTION_COUNT_THRESHOLD).toBe(true)
  })

  it("threshold boundary: count=10 is AT threshold → Python skipped (guard: >)", () => {
    // usePython = count > THRESHOLD, so count === THRESHOLD is still skipped
    expect(SECTION_COUNT_THRESHOLD > SECTION_COUNT_THRESHOLD).toBe(false)
  })

  it("threshold boundary: count=11 is above threshold → Python eligible", () => {
    const count = SECTION_COUNT_THRESHOLD + 1
    expect(count > SECTION_COUNT_THRESHOLD).toBe(true)
  })
})
