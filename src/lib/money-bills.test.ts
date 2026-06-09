import { describe, it, expect } from "vitest"
import { classifyMoneyBill } from "./money-bills"
import type { BillMetadata } from "./congress-api"

function fakeMetadata(overrides: Partial<BillMetadata> = {}): BillMetadata {
  return {
    title: "Untitled Bill",
    shortTitle: null,
    sponsor: null,
    introduced: null,
    congress: 119,
    chamber: "house",
    billType: "HR",
    billNumber: 1,
    displayNumber: "H.R. 1",
    status: "Introduced in House",
    ...overrides,
  }
}

describe("classifyMoneyBill", () => {
  it("classifies NDAA from title", () => {
    const r = classifyMoneyBill({
      metadata: fakeMetadata({ title: "National Defense Authorization Act for Fiscal Year 2026" }),
    })
    expect(r.kind).toBe("ndaa")
    expect(r.fiscalYear).toBe("FY2026")
  })

  it("classifies continuing resolution from title", () => {
    const r = classifyMoneyBill({
      metadata: fakeMetadata({ title: "Continuing Appropriations Act, 2026" }),
    })
    expect(r.kind).toBe("continuing_resolution")
    expect(r.fiscalYear).toBe("FY2026")
  })

  it("classifies further continuing resolution as continuing_resolution (title check)", () => {
    // "Further Continuing Appropriations" mentions "Continuing" first by regex order
    const r = classifyMoneyBill({
      metadata: fakeMetadata({ title: "Further Continuing Appropriations Act, 2026" }),
    })
    expect(r.kind).toBe("continuing_resolution")
  })

  it("classifies supplemental appropriations", () => {
    const r = classifyMoneyBill({
      metadata: fakeMetadata({ title: "Ukraine Supplemental Appropriations Act, 2026" }),
    })
    expect(r.kind).toBe("supplemental")
  })

  it("classifies rescissions act", () => {
    const r = classifyMoneyBill({
      metadata: fakeMetadata({ title: "Rescissions Act of 2026" }),
    })
    expect(r.kind).toBe("rescission")
  })

  it("classifies omnibus", () => {
    const r = classifyMoneyBill({
      metadata: fakeMetadata({ title: "Consolidated Appropriations Act, 2026" }),
    })
    expect(r.kind).toBe("omnibus")
  })

  it("classifies budget reconciliation from title", () => {
    const r = classifyMoneyBill({
      metadata: fakeMetadata({ title: "Budget Reconciliation Act of 2026" }),
    })
    expect(r.kind).toBe("reconciliation")
  })

  it("classifies reconciliation when budget committee + 'reconciliation' in generic title", () => {
    const r = classifyMoneyBill({
      metadata: fakeMetadata({ title: "Bill providing for reconciliation pursuant to S. Con. Res. 14" }),
      fromBudgetCommittee: true,
    })
    expect(r.kind).toBe("reconciliation")
  })

  it("classifies Defense regular appropriations with subcommittee", () => {
    const r = classifyMoneyBill({
      metadata: fakeMetadata({ title: "Department of Defense Appropriations Act, 2026" }),
      fromAppropriationsCommittee: true,
    })
    expect(r.kind).toBe("regular_appropriations")
    expect(r.subcommittee).toBe("Defense")
    expect(r.fiscalYear).toBe("FY2026")
  })

  it("classifies Labor-HHS-Education regular appropriations", () => {
    const r = classifyMoneyBill({
      metadata: fakeMetadata({
        title: "Departments of Labor, Health and Human Services, and Education, and Related Agencies Appropriations Act, 2026",
      }),
      fromAppropriationsCommittee: true,
    })
    expect(r.kind).toBe("regular_appropriations")
    expect(r.subcommittee).toBe("Labor, HHS, Education")
  })

  it("classifies T-HUD regular appropriations", () => {
    const r = classifyMoneyBill({
      metadata: fakeMetadata({
        title: "Transportation, Housing and Urban Development, and Related Agencies Appropriations Act, 2026",
      }),
      fromAppropriationsCommittee: true,
    })
    expect(r.kind).toBe("regular_appropriations")
    expect(r.subcommittee).toBe("Transportation, HUD")
  })

  it("classifies bills referred to appropriations with money-keyword title as regular_appropriations or other_money", () => {
    const r = classifyMoneyBill({
      metadata: fakeMetadata({ title: "To make technical corrections to certain prior appropriations" }),
      fromAppropriationsCommittee: true,
    })
    // Title contains "appropriations" so it qualifies under regular_appropriations rule
    expect(r.kind).toBe("regular_appropriations")
    expect(r.subcommittee).toBeNull()
  })

  it("classifies an appropriations-referred bill with money keyword 'fund' as other_money", () => {
    const r = classifyMoneyBill({
      metadata: fakeMetadata({ title: "To fund border security operations" }),
      fromAppropriationsCommittee: true,
    })
    expect(r.kind).toBe("other_money")
  })

  it("returns null for bills not money-related", () => {
    const r = classifyMoneyBill({
      metadata: fakeMetadata({ title: "A bill to name a post office after John Smith" }),
    })
    expect(r.kind).toBeNull()
  })

  it("returns null when title is empty and no committee signal", () => {
    const r = classifyMoneyBill({ metadata: fakeMetadata({ title: "" }) })
    expect(r.kind).toBeNull()
  })

  it("does NOT classify unrelated appropriations-committee-referred bills (no money keyword)", () => {
    const r = classifyMoneyBill({
      metadata: fakeMetadata({ title: "To rename a post office in Boise, Idaho" }),
      fromAppropriationsCommittee: true,
    })
    expect(r.kind).toBeNull()
  })

  it("ranks NDAA above appropriations even when both keywords appear", () => {
    const r = classifyMoneyBill({
      metadata: fakeMetadata({
        title: "National Defense Authorization Act of 2026 (and related appropriations)",
      }),
      fromAppropriationsCommittee: true,
    })
    expect(r.kind).toBe("ndaa")
  })

  it("detects fiscal year from 'Appropriations Act, 2026' pattern", () => {
    const r = classifyMoneyBill({
      metadata: fakeMetadata({ title: "Energy and Water Development Appropriations Act, 2026" }),
      fromAppropriationsCommittee: true,
    })
    expect(r.fiscalYear).toBe("FY2026")
    expect(r.subcommittee).toBe("Energy and Water Development")
  })
})
