// Classifies Congress.gov bill version types into document kinds.
//
// version_code values in the DB are slugs of the human-readable type name from
// Congress.gov / govinfo — e.g. "Engrossed Amendment Senate" → "engrossed-amendment-senate".
// The key distinction: EAS/EAH and similar types are edit-instruction documents,
// NOT full bill text. Comparing full text against these produces misleading diffs.

export type VersionKind =
  | "full_text"              // Complete bill text at this procedural milestone
  | "procedural_amendments"  // Edit instructions (engrossed-amendment-senate, etc.)
  | "procedural_summary"     // Statement of Substance, Held at Desk
  | "kind_uncertain"         // Code maps to full_text but size is suspiciously small
  | "unknown"                // Code not in table; size heuristic applied

// Slugs of types that are edit-instruction documents — NOT full bill text.
// These are the version types that cause the "+0 added / −N removed" trap.
const PROCEDURAL_AMENDMENTS_SLUGS = new Set([
  "engrossed-amendment-senate",   // EAS — canonical trap case
  "engrossed-amendment-house",    // EAH
  "amendment-senate",             // AS
  "amendment-house",              // AH
  "amendment-engrossed-senate",   // AES
  "amendment-engrossed-house",    // AEH
  "amendment-senate-house",
  "additional-sponsors-house",    // ASH
  "failed-amendment-senate",      // FAS
  "failed-amendment-house",       // FAH
])

// Slugs of types that are brief procedural documents, not full bill text.
const PROCEDURAL_SUMMARY_SLUGS = new Set([
  "statement-of-substance",       // STS
  "held-at-desk-senate",          // HDS
  "held-at-desk-house",           // HDH
  "previously-passed-senate",
])

// Slugs of types that contain complete bill text.
const FULL_TEXT_SLUGS = new Set([
  "introduced-in-house",
  "introduced-in-senate",
  "engrossed-in-house",
  "engrossed-in-senate",
  "engrossed-in-house-substitute",
  "enrolled-bill",
  "public-law",
  // Committee referral / reporting versions (full text accompanies the action)
  "referred-in-house",
  "referred-in-senate",
  "referred-to-committee",
  "reported-in-house",
  "reported-to-senate",
  "reported-by-committee",
  // Calendar placement
  "placed-on-calendar-senate",
  "placed-on-calendar-house",
  // Passage variants
  "passed-as-proposed",
  "passed-as-voted",
  "considered-and-passed-house",
  "considered-and-passed-senate",
  // Committee discharge
  "committee-discharge-house",
  "committee-discharge-senate",
  // Failed — full text but failed passage
  "failed-in-house",
  "failed-in-senate",
  // Reference / administrative
  "reference-change-senate",
  "reference-change-house",
  "returned-to-the-house-by-unanimous-consent",
  "returned-to-the-senate-by-unanimous-consent",
  // Other known full-text milestones
  "original-in-senate",
  "original-in-house",
  "agreed-to-senate",
  "agreed-to-house",
])

export const VERSION_KIND_LABELS: Record<VersionKind, string> = {
  full_text:             "Full bill text",
  procedural_amendments: "Amendment document — not full bill text",
  procedural_summary:    "Procedural summary — not full bill text",
  kind_uncertain:        "Full bill text (short — verify)",
  unknown:               "Unknown format",
}

// Inline hint shown in the version picker for non-full-text kinds
export const VERSION_KIND_WARNINGS: Partial<Record<VersionKind, string>> = {
  procedural_amendments: "amendment instructions, not bill text",
  procedural_summary:    "procedural summary, not bill text",
  kind_uncertain:        "unusually short — may be incomplete",
}

export interface VersionKindInput {
  version_code: string | null
  section_count?: number | null  // number of extracted sections, if known
  body_bytes?: number | null     // approximate text length in bytes
}

export function classifyVersionKind(v: VersionKindInput): VersionKind {
  // version_code is already a slug; normalize for safety
  const slug = (v.version_code ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")

  if (PROCEDURAL_AMENDMENTS_SLUGS.has(slug)) return "procedural_amendments"
  if (PROCEDURAL_SUMMARY_SLUGS.has(slug)) return "procedural_summary"

  if (FULL_TEXT_SLUGS.has(slug)) {
    // Size heuristic: a "full text" code with < 20 sections OR < 10 KB of body
    // text is flagged uncertain — version code is right but content is thin.
    const tooFewSections = v.section_count != null && v.section_count < 20
    const tooShort = v.body_bytes != null && v.body_bytes < 10_000
    if (tooFewSections || tooShort) return "kind_uncertain"
    return "full_text"
  }

  // Heuristic for slugs not in the table: if the slug contains "amendment"
  // it's almost certainly procedural (catches future variant names).
  if (slug.includes("amendment")) return "procedural_amendments"

  // Unknown slug — infer from size if available
  if (v.body_bytes != null && v.body_bytes >= 10_000) return "full_text"
  return "unknown"
}
