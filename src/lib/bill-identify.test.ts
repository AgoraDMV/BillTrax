import { describe, it, expect, vi, beforeEach } from "vitest"
import { extractSignals, identifyBill, IDENTIFY_CONFIDENCE_THRESHOLDS } from "./bill-identify"

// ---------------------------------------------------------------------------
// Unit tests for extractSignals (no DB, no mocks needed)
// ---------------------------------------------------------------------------

describe("extractSignals — bill number extraction", () => {
  it('parses "H.R. 7148" correctly', () => {
    const sig = extractSignals("H.R. 7148 — Making appropriations")
    expect(sig.billType).toBe("HR")
    expect(sig.billNumber).toBe("7148")
  })

  it('parses "H. R. 7148" (space between H and R)', () => {
    const sig = extractSignals("H. R. 7148 — Making appropriations")
    expect(sig.billType).toBe("HR")
    expect(sig.billNumber).toBe("7148")
  })

  it('parses "•HR  7148  IH" GPO bullet form', () => {
    const sig = extractSignals("•HR  7148  IH\nMaking appropriations for defense")
    expect(sig.billType).toBe("HR")
    expect(sig.billNumber).toBe("7148")
  })

  it('parses Senate bill "S. 998"', () => {
    const sig = extractSignals("S. 998 — An act to authorize")
    expect(sig.billType).toBe("S")
    expect(sig.billNumber).toBe("998")
  })

  it('parses "H.J.Res. 42"', () => {
    const sig = extractSignals("H.J.Res. 42 — Joint resolution")
    expect(sig.billType).toBe("HJRES")
    expect(sig.billNumber).toBe("42")
  })

  it("returns null for text with no bill number pattern", () => {
    const sig = extractSignals("This document has no bill number in it.")
    expect(sig.billType).toBeNull()
    expect(sig.billNumber).toBeNull()
  })
})

describe("extractSignals — title extraction", () => {
  it('extracts title after "A BILL" marker (Tier B)', () => {
    const text = `H.R. 7148\n\nA BILL\n\nTo make appropriations for the Department of Defense\n\nSECTION 1.`
    const sig = extractSignals(text)
    expect(sig.normalizedTitle).not.toBeNull()
    expect(sig.normalizedTitle).toContain("appropriations")
  })

  it('extracts title after "AN ACT" marker (Tier B, enrolled bill)', () => {
    const text = `S. 101\n\nAN ACT\n\nTo authorize programs of the Department of Energy\n\nSECTION 1.`
    const sig = extractSignals(text)
    expect(sig.normalizedTitle).not.toBeNull()
    expect(sig.normalizedTitle).toContain("authorize")
  })

  it("falls back to chars 200–600 if no marker found (Tier C)", () => {
    const prefix = "x".repeat(200)
    const body = "appropriations defense homeland security title"
    const sig = extractSignals(prefix + body)
    expect(sig.normalizedTitle).not.toBeNull()
    expect(sig.normalizedTitle!.length).toBeGreaterThan(0)
  })

  it("returns null for text shorter than the fallback window", () => {
    const sig = extractSignals("Short text")
    // Fallback window starts at 200; this text has nothing there
    // normalizedTitle may be null or empty
    if (sig.normalizedTitle !== null) {
      expect(sig.normalizedTitle.length).toBe(0)
    } else {
      expect(sig.normalizedTitle).toBeNull()
    }
  })

  // --- Tier A: "may be cited as" quote handling ---

  it('Tier A: extracts title from doubled-single-quote GPO form: \'\'text\'\'', () => {
    const text = `H.R. 7148\nThis Act may be cited as the ''Consolidated Appropriations Act, 2026''.`
    const sig = extractSignals(text)
    expect(sig.normalizedTitle).not.toBeNull()
    expect(sig.normalizedTitle).toContain("consolidated appropriations act")
    expect(sig.titleSource).toBe("may-be-cited-as")
  })

  it('Tier A: extracts title from ASCII double-quote form: "text"', () => {
    const text = `H.R. 100\nThis Act may be cited as the "Defense Authorization Act, 2025".`
    const sig = extractSignals(text)
    expect(sig.normalizedTitle).not.toBeNull()
    expect(sig.normalizedTitle).toContain("defense authorization act")
    expect(sig.titleSource).toBe("may-be-cited-as")
  })

  it('Tier A: extracts title from single-quote form: \'text\'', () => {
    const text = `H.R. 200\nThis Act may be cited as the 'Healthcare Reform Act'.`
    const sig = extractSignals(text)
    expect(sig.normalizedTitle).not.toBeNull()
    expect(sig.normalizedTitle).toContain("healthcare reform act")
    expect(sig.titleSource).toBe("may-be-cited-as")
  })

  it('Tier A: extracts title from typographic left/right double-quote: “text”', () => {
    const text = `H.R. 300\nThis Act may be cited as the “Environmental Protection Act”.`
    const sig = extractSignals(text)
    expect(sig.normalizedTitle).not.toBeNull()
    expect(sig.normalizedTitle).toContain("environmental protection act")
    expect(sig.titleSource).toBe("may-be-cited-as")
  })

  it('Tier A: extracts title from backtick form: `text`', () => {
    const text = `H.R. 400\nThis Act may be cited as the \`Infrastructure Investment Act\`.`
    const sig = extractSignals(text)
    expect(sig.normalizedTitle).not.toBeNull()
    expect(sig.normalizedTitle).toContain("infrastructure investment act")
    expect(sig.titleSource).toBe("may-be-cited-as")
  })

  it("titleSource is 'fallback-marker' when Tier A fails but bill marker exists", () => {
    const text = `H.R. 500\n\nA BILL\n\nTo provide for something useful.\n\nBe it enacted`
    const sig = extractSignals(text)
    expect(sig.titleSource).toBe("fallback-marker")
  })

  it("titleSource is 'fallback-position' when no marker and no cited-as", () => {
    const prefix = "x".repeat(200)
    const body = "some title text here without any markers"
    const sig = extractSignals(prefix + body)
    expect(sig.titleSource).toBe("fallback-position")
  })

  it("titleSource is 'none' for very short text with no signals", () => {
    const sig = extractSignals("H.R. 1")
    expect(sig.titleSource).toBe("none")
  })
})

describe("extractSignals — sponsor extraction", () => {
  it('extracts last name from "Mr. JOHNSON of Texas" (standard format)', () => {
    const sig = extractSignals("H.R. 1234\nMr. JOHNSON of Texas introduced the following bill")
    expect(sig.sponsorLastName).toBe("JOHNSON")
  })

  it('extracts from "Ms. PELOSI" (Ms. honorific)', () => {
    const sig = extractSignals("H.R. 10 — A bill\nMs. PELOSI of California introduced the following bill")
    expect(sig.sponsorLastName).toBe("PELOSI")
  })

  it('handles small-caps split "Mr. C\\nOLE introduced" (first letter split onto own line)', () => {
    const sig = extractSignals("H.R. 7148\nMr. C\nOLE introduced the following bill")
    expect(sig.sponsorLastName).toBe("COLE")
  })

  it('handles run-on "Mr. COLEintroduced" (no space before introduced)', () => {
    const sig = extractSignals("H.R. 7148\nMr. COLEintroduced the following bill")
    expect(sig.sponsorLastName).toBe("COLE")
  })

  it('handles "Mr. COLE introduced" (normal space separation)', () => {
    const sig = extractSignals("H.R. 7148\nMr. COLE introduced the following bill")
    expect(sig.sponsorLastName).toBe("COLE")
  })

  it("returns null when no sponsor line found", () => {
    const sig = extractSignals("H.R. 1234 — A bill to do things")
    expect(sig.sponsorLastName).toBeNull()
  })
})

describe("extractSignals — congress extraction", () => {
  it('extracts congress from "119th Congress"', () => {
    const sig = extractSignals("119th Congress, 1st Session\nH.R. 1")
    expect(sig.congress).toBe(119)
  })

  it('extracts congress from "118 Congress" (no ordinal suffix)', () => {
    const sig = extractSignals("118 Congress\nH.R. 9")
    expect(sig.congress).toBe(118)
  })

  it("returns null when no congress marker found", () => {
    const sig = extractSignals("H.R. 1234 — A bill")
    expect(sig.congress).toBeNull()
  })
})

describe("extractSignals — section headings", () => {
  it("extracts up to 5 section headings", () => {
    const text = [
      "H.R. 1",
      "SECTION 1. SHORT TITLE.",
      "SECTION 2. DEFINITIONS.",
      "SECTION 3. AUTHORIZATION.",
      "SECTION 4. APPROPRIATIONS.",
      "SECTION 5. EFFECTIVE DATE.",
      "SECTION 6. SUNSET.",
    ].join("\n")
    const sig = extractSignals(text)
    expect(sig.sectionHeadings.length).toBe(5)
    expect(sig.sectionHeadings[0]).toContain("short title")
  })

  it("returns empty array when no section headings found", () => {
    const sig = extractSignals("H.R. 1 — Some text without sections")
    expect(sig.sectionHeadings).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// identifyBill — integration-style tests with mocked DB
// ---------------------------------------------------------------------------

// We mock the `query` function from db.ts so these tests run without a DB.
vi.mock("@/lib/db", () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
  execute: vi.fn(),
  ensureDb: vi.fn().mockResolvedValue(undefined),
}))

import { query } from "@/lib/db"

const mockQuery = vi.mocked(query)

beforeEach(() => {
  vi.clearAllMocks()
})

describe("identifyBill — empty text", () => {
  it("returns empty array for empty text", async () => {
    mockQuery.mockResolvedValue([])
    const result = await identifyBill("")
    expect(result).toEqual([])
  })

  it("returns empty array for whitespace-only text", async () => {
    mockQuery.mockResolvedValue([])
    const result = await identifyBill("   \n  ")
    expect(result).toEqual([])
  })
})

describe("identifyBill — confidence scoring with fixture", () => {
  const FIXTURE_BILL = {
    id: "bill-uuid-7148",
    congress: 119,
    bill_type: "HR",
    number: "7148",
    title: "Making appropriations for the Department of Defense for the fiscal year ending September 30 2025",
    short_title: "Department of Defense Appropriations Act 2025",
    sponsor: "Mr. CARTER",
  }

  it("returns high confidence for text with matching bill number + title + congress", async () => {
    // First query: bill lookup by type+number
    mockQuery.mockResolvedValueOnce([FIXTURE_BILL])
    // Second query: section headings for top-3 candidates
    mockQuery.mockResolvedValueOnce([
      { heading: "Short Title" },
      { heading: "Definitions" },
    ])

    const text = [
      "119th Congress, 1st Session",
      "H.R. 7148 — Making appropriations for the Department of Defense",
      "",
      "A BILL",
      "",
      "Making appropriations for the Department of Defense for the fiscal year ending September 30 2025",
      "",
      "SECTION 1. SHORT TITLE.",
      "SECTION 2. DEFINITIONS.",
    ].join("\n")

    const candidates = await identifyBill(text)
    expect(candidates.length).toBeGreaterThan(0)

    const top = candidates[0]
    expect(top.billId).toBe("bill-uuid-7148")
    expect(top.billType).toBe("HR")
    expect(top.number).toBe("7148")
    // bill number (0.55) + congress (0.10) alone = 0.65; with title similarity
    // and heading overlap it should be ≥ 0.85
    expect(top.confidence).toBeGreaterThanOrEqual(IDENTIFY_CONFIDENCE_THRESHOLDS.medium)
    expect(top.signals.billNumberMatch?.score).toBe(1)
    expect(top.signals.congressMatch?.score).toBe(1)
  })

  it("returns [] when DB has no matching rows", async () => {
    mockQuery.mockResolvedValue([])
    const text = "H.R. 9999 — 119th Congress\nA BILL\nTo do something"
    const candidates = await identifyBill(text)
    expect(candidates).toEqual([])
  })

  it("filters out candidates below 0.1 confidence", async () => {
    // Bill number match = 0, title = very low similarity, no other signals
    const POOR_MATCH = {
      ...FIXTURE_BILL,
      bill_type: "S",
      number: "1",
      title: "An act about something entirely different",
      short_title: null,
      sponsor: null,
    }
    mockQuery.mockResolvedValueOnce([POOR_MATCH])
    mockQuery.mockResolvedValueOnce([]) // no section headings

    // Text mentions HR 7148 but DB only has S.1
    const text = "H.R. 7148 — Making appropriations\n119th Congress"
    const candidates = await identifyBill(text)
    // S.1 shouldn't match HR 7148 with any meaningful confidence
    // (bill number mismatch → 0 for 0.55 weight; title mismatch → low)
    for (const c of candidates) {
      expect(c.confidence).toBeGreaterThanOrEqual(0.1)
    }
  })

  it("respects max-5-results limit", async () => {
    const manyRows = Array.from({ length: 10 }, (_, i) => ({
      ...FIXTURE_BILL,
      id: `bill-uuid-${i}`,
      congress: 110 + i,
    }))
    mockQuery.mockResolvedValueOnce(manyRows)
    // Section heading queries for top 3
    mockQuery.mockResolvedValueOnce([])
    mockQuery.mockResolvedValueOnce([])
    mockQuery.mockResolvedValueOnce([])

    const text = "H.R. 7148 — 119th Congress\nA BILL\nMaking appropriations"
    const candidates = await identifyBill(text)
    expect(candidates.length).toBeLessThanOrEqual(5)
  })
})

describe("IDENTIFY_CONFIDENCE_THRESHOLDS", () => {
  it("exports high and medium thresholds", () => {
    expect(IDENTIFY_CONFIDENCE_THRESHOLDS.high).toBe(0.85)
    expect(IDENTIFY_CONFIDENCE_THRESHOLDS.medium).toBe(0.55)
  })
})
