/**
 * pairTypeFor — derive the comparison strategy for a given (baseId, newId)
 * version pair.
 *
 * Exported from a standalone module (no React dependencies) so it can be:
 *  - Used in BillDetailClient for reactive banner updates
 *  - Unit-tested without importing the full client component
 *
 * Logic:
 *  - If neither side is an upload → xml-xml
 *  - If exactly one side is an upload, check whether the OTHER side (the XML
 *    version) has a govinfo-pdf twin in the versions array.  A govinfo-pdf row
 *    carries `equivalentXmlVersionId` pointing back to its XML counterpart.
 *    If a twin exists → pdf-pdf (the diff engine will use the twin).
 *    Otherwise → pdf-xml (fall-back: upload vs XML).
 */

import type { BillVersion } from "@/types"

export function pairTypeFor(
  baseId: string,
  newId: string,
  versions: BillVersion[]
): "pdf-pdf" | "pdf-xml" | "xml-xml" {
  const base = versions.find((v) => v.id === baseId)
  const newV = versions.find((v) => v.id === newId)
  if (!base || !newV) return "xml-xml"

  const baseIsUpload = base.source === "upload"
  const newIsUpload = newV.source === "upload"

  if (!baseIsUpload && !newIsUpload) return "xml-xml"

  // Exactly one side is an upload; check if the XML side has a govinfo-pdf twin.
  const xmlSide = baseIsUpload ? newV : base
  const hasPdfTwin = versions.some(
    (v) => v.source === "govinfo-pdf" && v.equivalentXmlVersionId === xmlSide.id
  )
  return hasPdfTwin ? "pdf-pdf" : "pdf-xml"
}
