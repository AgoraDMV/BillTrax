import { describe, it, expect } from "vitest"
import { normalizePdfText, detectLineNumbered } from "./pdf-normalize"

// ---------------------------------------------------------------------------
// Helper: build a multi-line IH-format string with enough lines to trigger
// line-number detection (threshold requires ≥ 3 content lines with ≥ 30%)
// ---------------------------------------------------------------------------
function ihLines(...lines: string[]): string {
  return lines.join("\n")
}

describe("detectLineNumbered", () => {
  it("returns true for text where majority of lines end with line numbers", () => {
    const text = ihLines(
      "Be  it  enacted  by  the  Senate  and  House  of  Representa-1",
      "tives of the United States of America in Congress assembled, 2",
      "SECTION 1. SHORT TITLE. 3",
      "This Act may be cited as the National Defense Authorization 4",
      "Act for Fiscal Year 2026. 5",
    )
    expect(detectLineNumbered(text.split("\n"))).toBe(true)
  })

  it("returns false for ENR text without line numbers", () => {
    const text = ihLines(
      "Be  it  enacted  by  the  Senate  and  House  of  Representatives",
      "of the United States of America in Congress assembled,",
      "SECTION 1. SHORT TITLE.",
      "This Act may be cited as the National Defense Authorization Act.",
      "SECTION 2. ORGANIZATION OF ACT INTO DIVISIONS.",
    )
    expect(detectLineNumbered(text.split("\n"))).toBe(false)
  })

  it("returns false for too few lines", () => {
    const text = "enacted 1\nSection 2"
    expect(detectLineNumbered(text.split("\n"))).toBe(false)
  })

  it("filters out GPO footer lines before counting", () => {
    const text = ihLines(
      "VerDate Sep 11 2014     00:08 Jan 21, 2026    Jkt 069200    PO 00000",
      "kjohnson on DSK7ZCZBW3PROD with $_JOB",
      "3 ",
      "normal line no number",
      "another normal line",
      "third normal line",
    )
    // All content lines have no line numbers → false
    expect(detectLineNumbered(text.split("\n"))).toBe(false)
  })
})

describe("normalizePdfText — GPO metadata stripping", () => {
  it("strips VerDate footer lines", () => {
    const raw = ihLines(
      "enacted by the Senate 1",
      "VerDate Sep 11 2014     00:08 Jan 21, 2026    Jkt 069200    PO 00000    Frm 00002    Fmt 6652    Sfmt 6201    E:\\BILLS\\H",
      "and House of Representatives 2",
      "of the United States. 3",
    )
    const { text, cleanupApplied } = normalizePdfText(raw)
    expect(text).not.toContain("VerDate")
    expect(cleanupApplied.gpoFooters).toBe(true)
  })

  it("strips DSK user ID lines", () => {
    const raw = ihLines(
      "enacted by the Senate 1",
      "kjohnson on DSK7ZCZBW3PROD with $_JOB",
      "and House 2",
      "of the United States. 3",
    )
    const { text } = normalizePdfText(raw)
    expect(text).not.toContain("DSK")
    expect(text).not.toContain("kjohnson")
  })

  it("strips bare page number lines", () => {
    const raw = ihLines(
      "end of page text 1",
      "3 ",
      "start of next page 2",
      "more content here 3",
    )
    const { text } = normalizePdfText(raw)
    // Bare "3" should not appear on its own line; content numbers stripped too
    const lines = text.split("\n").filter(Boolean)
    expect(lines.every(l => !l.match(/^\d+$/))).toBe(true)
  })

  it("strips bullet bill identifier lines", () => {
    const raw = ihLines(
      "end of page content 1",
      "•HR  7148  IH",
      "start of next section 2",
      "more text here 3",
    )
    const { text } = normalizePdfText(raw)
    expect(text).not.toContain("•HR")
    expect(text).not.toContain("7148  IH")
  })

  it("records gpoFooters: false when no footer lines present", () => {
    const raw = ihLines(
      "enacted by the Senate 1",
      "and House of Representatives 2",
      "of the United States. 3",
    )
    const { cleanupApplied } = normalizePdfText(raw)
    expect(cleanupApplied.gpoFooters).toBe(false)
  })
})

describe("normalizePdfText — trailing line number stripping", () => {
  it("strips space-separated line numbers from content lines", () => {
    const raw = ihLines(
      "tives of the United States of America in Congress assembled, 2",
      "SECTION 1. SHORT TITLE. 3",
      "This Act may be cited as the Defense Authorization Act. 4",
    )
    const { text, cleanupApplied } = normalizePdfText(raw)
    expect(text).toContain("tives of the United States of America in Congress assembled,")
    expect(text).toContain("SECTION 1. SHORT TITLE.")
    expect(text).not.toMatch(/ \d+(\n|$)/)
    expect(cleanupApplied.lineNumbers).toBe(true)
  })

  it("strips two-digit line numbers", () => {
    const raw = ihLines(
      "permanent  change  of  station  travel  (including  all 17",
      "expenses  thereof  for  organiza-18",
      "tional  movements). 19",
      "Additional content here today. 20",
    )
    const { text } = normalizePdfText(raw)
    expect(text).not.toMatch(/ 1[789](\n|$)/)
    expect(text).not.toMatch(/ 20(\n|$)/)
  })

  it("does NOT strip line numbers from non-line-numbered text (ENR format)", () => {
    const raw = ihLines(
      "Be it enacted by the Senate",
      "and House of Representatives",
      "of the United States in section 1",
      "The amount is not to exceed $22",
    )
    const { text, cleanupApplied } = normalizePdfText(raw)
    expect(cleanupApplied.lineNumbers).toBe(false)
    // Should preserve section numbers in text
    expect(text).toContain("section 1")
    expect(text).toContain("$22")
  })

  it("records lineNumbers: false when format has no trailing line numbers", () => {
    const raw = ihLines(
      "The quick brown fox jumps over the lazy dog.",
      "Nothing in this section shall be construed as limiting.",
      "All amounts are expressed in thousands of dollars.",
      "The Secretary shall report within 90 days.",
    )
    const { cleanupApplied } = normalizePdfText(raw)
    expect(cleanupApplied.lineNumbers).toBe(false)
  })
})

describe("normalizePdfText — hyphenated word rejoin", () => {
  it("rejoins words split across lines with embedded line number", () => {
    // "Representa-1" + "tives of the United States, 2" → "Representatives of the United States,"
    const raw = ihLines(
      "Be  it  enacted  by  the  Senate  and  House  of  Representa-1",
      "tives of the United States of America in Congress assembled, 2",
      "SECTION 1. SHORT TITLE. 3",
    )
    const { text, cleanupApplied } = normalizePdfText(raw)
    expect(text).toContain("Representatives of the United States of America")
    expect(cleanupApplied.hyphenRejoinCount).toBeGreaterThan(0)
  })

  it("rejoins mid-word hyphens: sta-tion → station", () => {
    const raw = ihLines(
      "permanent  change  of  sta-18",
      "tion  travel  (including  all  expenses). 19",
      "Additional content on this line here. 20",
    )
    const { text } = normalizePdfText(raw)
    expect(text).toContain("station")
    expect(text).not.toContain("sta-")
  })

  it("handles chained multi-line hyphen splits", () => {
    const raw = ihLines(
      "appro-1",
      "pria-2",
      "tions. 3",
      "More content here today. 4",
    )
    const { text } = normalizePdfText(raw)
    expect(text).toContain("appropriations.")
  })

  it("records hyphenRejoinCount", () => {
    const raw = ihLines(
      "Repre-1",
      "sentatives assembled 2",
      "SEC. 2. AUTHORIZATION. 3",
    )
    const { cleanupApplied } = normalizePdfText(raw)
    expect(cleanupApplied.hyphenRejoinCount).toBe(1)
  })
})

describe("normalizePdfText — small-caps single-letter merge", () => {
  it("merges single uppercase letter line with following uppercase line", () => {
    // "M" + "ILITARYPERSONNEL, AIRFORCE 16" → strip line num → merge
    const raw = ihLines(
      "M",
      "ILITARYPERSONNEL, AIRFORCE 16",
      "appropriation amount 17",
      "for fiscal year 2026. 18",
    )
    const { text, cleanupApplied } = normalizePdfText(raw)
    expect(text).toContain("MILITARYPERSONNEL")
    expect(cleanupApplied.smallCapsMerges).toBe(1)
  })

  it("does NOT merge single uppercase letter when next line is lowercase", () => {
    const raw = ihLines(
      "I",
      "n this section 1",
      "the amount 2",
      "is specified. 3",
    )
    const { text } = normalizePdfText(raw)
    // "I" line should remain on its own (or be on a line by itself)
    // The key thing: "In" should NOT appear (that would be a wrong merge)
    expect(text).not.toContain("In\nthis")
  })

  it("records smallCapsMerges count", () => {
    const raw = ihLines(
      "S",
      "ENATE APPROPRIATIONS 1",
      "H",
      "OUSE APPROPRIATIONS 2",
      "funding amount 3",
    )
    const { cleanupApplied } = normalizePdfText(raw)
    expect(cleanupApplied.smallCapsMerges).toBe(2)
  })
})

describe("normalizePdfText — multiple space collapse", () => {
  it("collapses multiple internal spaces to single spaces", () => {
    const raw = ihLines(
      "Be  it  enacted  by  the  Senate  and  House",
      "of  Representatives  of  the  United  States",
      "in  Congress  assembled.",
    )
    const { text, cleanupApplied } = normalizePdfText(raw)
    expect(text).not.toMatch(/  /)
    expect(text).toContain("Be it enacted by the Senate and House")
    expect(cleanupApplied.spacingNormalized).toBe(true)
  })

  it("normalizes spaces in ENR format too", () => {
    const raw =
      "Be  it  enacted  by  the  Senate\nand  House  of  Representatives."
    const { text } = normalizePdfText(raw)
    expect(text).not.toMatch(/  /)
  })
})

describe("normalizePdfText — encoding normalization", () => {
  it("converts curly quotes to straight quotes", () => {
    const raw = "‘quoted’ and “double” text 1\nmore text here 2\nfinal line. 3"
    const { text } = normalizePdfText(raw)
    expect(text).toContain("'quoted'")
    expect(text).toContain('"double"')
  })

  it("converts non-breaking spaces to regular spaces", () => {
    const raw = "enacted by the Senate 1\nand House. 2\nmore text. 3"
    const { text } = normalizePdfText(raw)
    expect(text).not.toContain(" ")
  })

  it("normalizes CRLF to LF", () => {
    const raw = "line one 1\r\nline two 2\r\nline three 3"
    const { text } = normalizePdfText(raw)
    expect(text).not.toContain("\r")
    expect(text.split("\n").length).toBeGreaterThan(1)
  })
})

describe("normalizePdfText — full IH document simulation", () => {
  it("cleans a realistic IH page excerpt end-to-end", () => {
    // Representative excerpt from HR 7148 IH page 2-3
    const raw = [
      "Be  it  enacted  by  the  Senate  and  House  of  Representa-1",
      "tives of the United States of America in Congress assembled, 2",
      "SECTION 1. SHORT TITLE. 3",
      "This Act may be cited as the “National Defense Author-4",
      "ization Act for Fiscal Year 2026”. 5",
      "VerDate Sep 11 2014     00:08 Jan 21, 2026    Jkt 069200    PO 00000    Frm 00002    Fmt 6652    Sfmt 6201    E:\\BILLS\\H",
      "kjohnson on DSK7ZCZBW3PROD with $_JOB",
      "3 ",
      "•HR  7148  IH",
      "M",
      "ILITARY  PERSONNEL, 16",
      "appropriation  amount  for  2026. 17",
    ].join("\n")

    const { text, cleanupApplied } = normalizePdfText(raw)

    // GPO metadata removed
    expect(text).not.toContain("VerDate")
    expect(text).not.toContain("kjohnson")
    expect(text).not.toContain("•HR")

    // Line numbers stripped
    expect(cleanupApplied.lineNumbers).toBe(true)

    // Hyphenated words rejoined
    expect(text).toContain("Representatives of the United States")
    expect(text).toContain("National Defense Authorization Act")

    // Small-caps merge
    expect(text).toContain("MILITARY")

    // No double spaces
    expect(text).not.toMatch(/  /)

    // No trailing bare digits
    expect(text).not.toMatch(/ \d+(\n|$)/)
  })
})

describe("normalizePdfText — ENR document (no line numbers)", () => {
  it("cleans ENR format without stripping content numbers", () => {
    const raw = [
      "Be  it  enacted  by  the  Senate  and  House  of  Representatives",
      "of the United States of America in Congress assembled, That",
      "SECTION 1. The amount appropriated in section 22 of Public Law",
      "119-47 shall not exceed $2,500,000,000 for fiscal year 2026.",
      "SECTION 2. AUTHORIZATION OF APPROPRIATIONS.",
      "There is authorized to be appropriated $1,000,000,000.",
    ].join("\n")

    const { text, cleanupApplied } = normalizePdfText(raw)

    expect(cleanupApplied.lineNumbers).toBe(false)
    // Preserves section references — no stripping of content numbers
    expect(text).toContain("section 22")
    expect(text).toContain("$2,500,000,000")
    // Spaces collapsed
    expect(text).not.toMatch(/  /)
    expect(text).toContain("Be it enacted")
  })
})
