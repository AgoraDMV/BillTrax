/**
 * Unit tests for pairTypeFor — γ.7.cleanup.A
 *
 * pairTypeFor is a pure function: no DB access, no network, no React.
 * Tests cover all branching cases for the banner label that updates
 * whenever the user picks a different version in the Compare-tab dropdowns.
 */
import { describe, it, expect } from "vitest"
import type { BillVersion } from "@/types"
import { pairTypeFor } from "@/lib/pair-type"

// ---------------------------------------------------------------------------
// Helpers — minimal BillVersion stubs
// ---------------------------------------------------------------------------

function xmlVersion(id: string, extraXmlVersionId?: string): BillVersion {
  return {
    id,
    label: `XML ${id}`,
    date: "2025-01-01",
    text: "",
    source: "congress",
    equivalentXmlVersionId: extraXmlVersionId ?? null,
  }
}

function uploadVersion(id: string): BillVersion {
  return {
    id,
    label: `Upload ${id}`,
    date: "2025-01-01",
    text: "",
    source: "upload",
  }
}

function govinfoPdfVersion(id: string, xmlVersionId: string): BillVersion {
  return {
    id,
    label: `govinfo-pdf ${id}`,
    date: "2025-01-01",
    text: "",
    source: "govinfo-pdf",
    equivalentXmlVersionId: xmlVersionId,
  }
}

// ---------------------------------------------------------------------------
// Test suite
// ---------------------------------------------------------------------------

describe("pairTypeFor", () => {
  const xmlA = xmlVersion("xml-a")
  const xmlB = xmlVersion("xml-b")
  const uploadU = uploadVersion("upload-u")
  const pdfTwinForA = govinfoPdfVersion("pdf-a", "xml-a")

  it("xml-xml when both sides are XML versions", () => {
    const versions = [xmlA, xmlB]
    expect(pairTypeFor("xml-a", "xml-b", versions)).toBe("xml-xml")
  })

  it("xml-xml when versions array is empty (safe default)", () => {
    expect(pairTypeFor("xml-a", "xml-b", [])).toBe("xml-xml")
  })

  it("xml-xml when baseId not found in versions", () => {
    const versions = [xmlB, uploadU]
    expect(pairTypeFor("missing", "xml-b", versions)).toBe("xml-xml")
  })

  it("xml-xml when newId not found in versions", () => {
    const versions = [xmlA, uploadU]
    expect(pairTypeFor("xml-a", "missing", versions)).toBe("xml-xml")
  })

  it("pdf-pdf when upload vs xml and a govinfo-pdf twin exists for xml side", () => {
    const versions = [uploadU, xmlA, pdfTwinForA]
    expect(pairTypeFor("upload-u", "xml-a", versions)).toBe("pdf-pdf")
  })

  it("pdf-pdf when xml vs upload and a govinfo-pdf twin exists for xml side", () => {
    // Swap sides: xml is base, upload is new
    const versions = [xmlA, uploadU, pdfTwinForA]
    expect(pairTypeFor("xml-a", "upload-u", versions)).toBe("pdf-pdf")
  })

  it("pdf-xml when upload vs xml but no govinfo-pdf twin exists", () => {
    // pdfTwinForA only covers xml-a; xml-b has no twin
    const versions = [uploadU, xmlB, pdfTwinForA]
    expect(pairTypeFor("upload-u", "xml-b", versions)).toBe("pdf-xml")
  })

  it("pdf-xml when upload vs xml and govinfo-pdf twin is for a different xml version", () => {
    const pdfTwinForB = govinfoPdfVersion("pdf-b", "xml-b")
    // twin is for xml-b but we're comparing against xml-a
    const versions = [uploadU, xmlA, pdfTwinForB]
    expect(pairTypeFor("upload-u", "xml-a", versions)).toBe("pdf-xml")
  })

  it("xml-xml when both sides are the same xml version (no upload)", () => {
    const versions = [xmlA]
    expect(pairTypeFor("xml-a", "xml-a", versions)).toBe("xml-xml")
  })

  it("pdf-pdf when govinfo version (not 'congress') on XML side", () => {
    const govinfoV: BillVersion = {
      id: "govinfo-v",
      label: "Govinfo",
      date: "2025-01-01",
      text: "",
      source: "govinfo",
    }
    const pdfTwinForGovinfo = govinfoPdfVersion("pdf-govinfo", "govinfo-v")
    const versions = [uploadU, govinfoV, pdfTwinForGovinfo]
    expect(pairTypeFor("upload-u", "govinfo-v", versions)).toBe("pdf-pdf")
  })
})
