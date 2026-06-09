/**
 * Unit tests for BILLSTATUS XML parsing helpers in sync-govinfo.ts.
 *
 * Tests cover Phase O: extractPublicLawNumber and extractSignedDate,
 * using a realistic BILLSTATUS XML fixture for 119th HR 7148
 * (Consolidated Appropriations Act, 2026 — Public Law 119-86).
 */
import { describe, it, expect } from "vitest"
import { XMLParser } from "fast-xml-parser"
import { extractPublicLawNumber, extractSignedDate } from "../../scripts/sync-govinfo"

// ---------------------------------------------------------------------------
// Helpers (mirror of sync-govinfo.ts internal helpers)
// ---------------------------------------------------------------------------
function safeArr<T>(x: T[] | T | null | undefined): T[] {
  if (!x) return []
  return Array.isArray(x) ? x : [x]
}

function parseBillstatusXml(xmlText: string): unknown {
  const parser = new XMLParser({
    isArray: (name) => name === "item",
    ignoreDeclaration: true,
    parseTagValue: false,
  })
  const root = parser.parse(xmlText)
  return root?.billStatus?.bill ?? null
}

// ---------------------------------------------------------------------------
// Minimal BILLSTATUS XML fixture for HR 7148 119th (PL 119-86)
// ---------------------------------------------------------------------------
const BILLSTATUS_HR7148_ENACTED = `<?xml version="1.0" encoding="UTF-8"?>
<billStatus>
  <version>3.0.0</version>
  <bill>
    <number>7148</number>
    <type>HR</type>
    <congress>119</congress>
    <introducedDate>2025-11-14</introducedDate>
    <title>Consolidated Appropriations Act, 2026</title>
    <originChamber>House</originChamber>
    <sponsors>
      <item>
        <fullName>Rep. Cole, Tom [R-OK-4]</fullName>
      </item>
    </sponsors>
    <laws>
      <item>
        <type>Public Law</type>
        <number>119-86</number>
      </item>
    </laws>
    <actions>
      <item>
        <type>BecameLaw</type>
        <actionDate>2026-03-15</actionDate>
        <text>Became Public Law No: 119-86.</text>
      </item>
      <item>
        <type>Floor</type>
        <actionDate>2026-03-14</actionDate>
        <text>Passed Senate without amendment by Yea-Nay Vote. 68-29.</text>
      </item>
    </actions>
    <latestAction>
      <text>Became Public Law No: 119-86.</text>
      <actionDate>2026-03-15</actionDate>
    </latestAction>
    <textVersions>
      <item>
        <type>Introduced in House</type>
        <date>2025-11-14T05:00:00Z</date>
        <formats>
          <item>
            <url>https://www.congress.gov/119/bills/hr7148/BILLS-119hr7148ih.xml</url>
            <type>Formatted XML</type>
          </item>
        </formats>
      </item>
      <item>
        <type>Enrolled Bill</type>
        <date>2026-03-14T05:00:00Z</date>
        <formats>
          <item>
            <url>https://www.congress.gov/119/bills/hr7148/BILLS-119hr7148enr.xml</url>
            <type>Formatted XML</type>
          </item>
        </formats>
      </item>
      <item>
        <type>Public Law</type>
        <date>2026-03-15T05:00:00Z</date>
        <formats>
          <item>
            <url>https://www.congress.gov/119/plaws/publ86/PLAW-119publ86.htm</url>
            <type>Formatted Text</type>
          </item>
        </formats>
      </item>
    </textVersions>
  </bill>
</billStatus>`

// ---------------------------------------------------------------------------
// Fixture for a bill that has NOT become law (no <laws>, no BecameLaw action)
// ---------------------------------------------------------------------------
const BILLSTATUS_HR4016_INTRODUCED = `<?xml version="1.0" encoding="UTF-8"?>
<billStatus>
  <version>3.0.0</version>
  <bill>
    <number>4016</number>
    <type>HR</type>
    <congress>119</congress>
    <introducedDate>2025-06-01</introducedDate>
    <title>Department of Defense Appropriations Act, 2026</title>
    <originChamber>House</originChamber>
    <latestAction>
      <text>Passed/agreed to in House: On passage agreed to by recorded vote: 217 - 212.</text>
      <actionDate>2025-07-15</actionDate>
    </latestAction>
    <textVersions>
      <item>
        <type>Introduced in House</type>
        <date>2025-06-01T05:00:00Z</date>
        <formats>
          <item>
            <url>https://www.congress.gov/119/bills/hr4016/BILLS-119hr4016ih.xml</url>
            <type>Formatted XML</type>
          </item>
        </formats>
      </item>
    </textVersions>
  </bill>
</billStatus>`

// ---------------------------------------------------------------------------
// Tests: extractPublicLawNumber
// ---------------------------------------------------------------------------

describe("extractPublicLawNumber", () => {
  it("returns '119-86' for HR 7148 enacted fixture", () => {
    const bill = parseBillstatusXml(BILLSTATUS_HR7148_ENACTED)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = extractPublicLawNumber(bill as any)
    expect(result).toBe("119-86")
  })

  it("returns null for a bill with no <laws> element", () => {
    const bill = parseBillstatusXml(BILLSTATUS_HR4016_INTRODUCED)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = extractPublicLawNumber(bill as any)
    expect(result).toBeNull()
  })

  it("returns null for null/undefined input", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(extractPublicLawNumber(null as any)).toBeNull()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(extractPublicLawNumber({} as any)).toBeNull()
  })

  it("ignores Private Law entries (type does not contain 'public')", () => {
    const bill = {
      laws: {
        item: [{ type: "Private Law", number: "119-5" }],
      },
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(extractPublicLawNumber(bill as any)).toBeNull()
  })

  it("handles case-insensitive type matching ('PUBLIC LAW')", () => {
    const bill = {
      laws: {
        item: [{ type: "PUBLIC LAW", number: "118-31" }],
      },
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(extractPublicLawNumber(bill as any)).toBe("118-31")
  })
})

// ---------------------------------------------------------------------------
// Tests: extractSignedDate
// ---------------------------------------------------------------------------

describe("extractSignedDate", () => {
  it("returns '2026-03-15' for HR 7148 enacted fixture", () => {
    const bill = parseBillstatusXml(BILLSTATUS_HR7148_ENACTED)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = extractSignedDate(bill as any)
    expect(result).toBe("2026-03-15")
  })

  it("returns null for a bill with no BecameLaw action", () => {
    const bill = parseBillstatusXml(BILLSTATUS_HR4016_INTRODUCED)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = extractSignedDate(bill as any)
    expect(result).toBeNull()
  })

  it("returns null for null/undefined input", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(extractSignedDate(null as any)).toBeNull()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(extractSignedDate({} as any)).toBeNull()
  })

  it("matches 'Became Public Law' case-insensitively", () => {
    const bill = {
      actions: {
        item: [
          {
            type: "BecameLaw",
            actionDate: "2023-12-22",
            text: "BECAME PUBLIC LAW No: 118-31.",
          },
        ],
      },
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(extractSignedDate(bill as any)).toBe("2023-12-22")
  })

  it("does not match a non-law action", () => {
    const bill = {
      actions: {
        item: [
          {
            type: "Floor",
            actionDate: "2025-07-15",
            text: "Passed/agreed to in House: On passage agreed to by recorded vote.",
          },
        ],
      },
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(extractSignedDate(bill as any)).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// Integration: both fields together on the same fixture
// ---------------------------------------------------------------------------

describe("PL metadata together — HR 7148 119th", () => {
  it("publicLawNumber = '119-86' and signedDate = '2026-03-15'", () => {
    const bill = parseBillstatusXml(BILLSTATUS_HR7148_ENACTED)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(extractPublicLawNumber(bill as any)).toBe("119-86")
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(extractSignedDate(bill as any)).toBe("2026-03-15")
  })

  it("publicLawNumber = null and signedDate = null for un-enacted bill", () => {
    const bill = parseBillstatusXml(BILLSTATUS_HR4016_INTRODUCED)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(extractPublicLawNumber(bill as any)).toBeNull()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(extractSignedDate(bill as any)).toBeNull()
  })
})
