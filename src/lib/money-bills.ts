/**
 * Money-bill classifier.
 *
 * Identifies which congressional bills are "money bills" — i.e. legislation that
 * appropriates funds, authorizes major spending, or modifies tax/mandatory
 * spending via reconciliation. Used by `--discover-money-bills` to populate
 * the public catalog with the right universe of legislation.
 */

import type { BillMetadata } from "./congress-api"

export type MoneyBillKind =
  | "regular_appropriations"
  | "continuing_resolution"
  | "omnibus"
  | "supplemental"
  | "rescission"
  | "reconciliation"
  | "ndaa"
  | "other_money"

export const MONEY_BILL_KINDS: readonly MoneyBillKind[] = [
  "regular_appropriations",
  "continuing_resolution",
  "omnibus",
  "supplemental",
  "rescission",
  "reconciliation",
  "ndaa",
  "other_money",
] as const

export const MONEY_BILL_KIND_LABELS: Record<MoneyBillKind, string> = {
  regular_appropriations: "Regular appropriations",
  continuing_resolution:  "Continuing resolution",
  omnibus:                "Omnibus / consolidated",
  supplemental:           "Supplemental",
  rescission:             "Rescissions",
  reconciliation:         "Reconciliation",
  ndaa:                   "Defense authorization (NDAA)",
  other_money:            "Other money bill",
}

/**
 * Twelve regular appropriations subcommittees (statutory).
 * Title-pattern → subcommittee canonical name.
 */
const SUBCOMMITTEE_PATTERNS: { regex: RegExp; name: string }[] = [
  { regex: /agriculture[,\s]+rural\s+development|agriculture\s+and\s+related/i, name: "Agriculture, Rural Development, FDA" },
  { regex: /commerce[,\s]+justice[,\s]+science/i,                                name: "Commerce, Justice, Science" },
  { regex: /\bdepartment\s+of\s+defense\b|^defense\b|\bdefense\s+appropriations/i, name: "Defense" },
  { regex: /energy\s+and\s+water/i,                                              name: "Energy and Water Development" },
  { regex: /financial\s+services\s+and\s+general\s+government/i,                 name: "Financial Services and General Government" },
  { regex: /homeland\s+security/i,                                               name: "Homeland Security" },
  { regex: /interior[,\s]+environment/i,                                         name: "Interior, Environment" },
  { regex: /labor[,\s]+health\s+and\s+human\s+services|labor[,\s]+hhs/i,         name: "Labor, HHS, Education" },
  { regex: /legislative\s+branch/i,                                              name: "Legislative Branch" },
  { regex: /military\s+construction[,\s]+(veterans|and\s+veterans)/i,            name: "Military Construction, Veterans Affairs" },
  { regex: /state[,\s]+foreign\s+operations/i,                                   name: "State, Foreign Operations" },
  { regex: /transportation[,\s]+housing/i,                                       name: "Transportation, HUD" },
]

function detectSubcommittee(title: string): string | null {
  for (const p of SUBCOMMITTEE_PATTERNS) {
    if (p.regex.test(title)) return p.name
  }
  return null
}

function detectFiscalYear(title: string): string | null {
  const m = title.match(/fiscal\s+year\s+(\d{4})/i)
  if (m) return `FY${m[1]}`
  // Also catch "Appropriations Act, 2026" style
  const m2 = title.match(/appropriations\s+act,?\s+(\d{4})/i)
  if (m2) return `FY${m2[1]}`
  return null
}

export interface ClassificationResult {
  kind: MoneyBillKind | null
  subcommittee: string | null
  fiscalYear: string | null
  reasonCodes: string[]
}

/**
 * Manual overrides for bills the heuristic classifier should force-classify
 * regardless of title/committee signals. Useful for shell-and-strip vehicles
 * (a generic HR shell that gets stripped and replaced with omnibus text).
 *
 * Format: `${congress}-${type}-${number}` → kind
 */
export const MANUAL_OVERRIDES: Record<string, MoneyBillKind> = {
  // Empty on day one. Add as needed for known misses.
}

export interface ClassifyInput {
  metadata: BillMetadata
  /** Set true if the bill was discovered via the appropriations committee endpoint. */
  fromAppropriationsCommittee?: boolean
  /** Set true if the bill was discovered via the budget committee endpoint. */
  fromBudgetCommittee?: boolean
  /** Set true if the bill was discovered via the armed services committee endpoint. */
  fromArmedServicesCommittee?: boolean
}

/**
 * Classify a bill into a money-bill kind based on title and committee referral
 * signals. Returns `null` kind if the bill doesn't look like a money bill.
 *
 * Rule priority (most specific first):
 *   1. Manual override
 *   2. NDAA title
 *   3. Continuing resolution title
 *   4. Supplemental appropriations title
 *   5. Rescissions title
 *   6. Omnibus / consolidated appropriations title
 *   7. Budget reconciliation title
 *   8. Appropriations Committee + "appropriations" in title → regular_appropriations
 *   9. Appropriations Committee with no specific category → other_money
 *  10. Otherwise → null (not a money bill)
 */
export function classifyMoneyBill(input: ClassifyInput): ClassificationResult {
  const { metadata } = input
  const title = metadata.title ?? ""
  const reasons: string[] = []

  // Manual override has highest priority
  const overrideKey = `${metadata.congress}-${metadata.billType.toLowerCase()}-${metadata.billNumber}`
  if (overrideKey in MANUAL_OVERRIDES) {
    return {
      kind: MANUAL_OVERRIDES[overrideKey],
      subcommittee: detectSubcommittee(title),
      fiscalYear: detectFiscalYear(title),
      reasonCodes: ["manual_override"],
    }
  }

  const fiscalYear = detectFiscalYear(title)
  const subcommittee = detectSubcommittee(title)

  // NDAA — must come before "appropriations" check since NDAA is authorization not appropriation
  if (/national\s+defense\s+authorization/i.test(title)) {
    reasons.push("title_ndaa")
    return { kind: "ndaa", subcommittee: null, fiscalYear, reasonCodes: reasons }
  }

  if (/continuing\s+(resolution|appropriations)/i.test(title)) {
    reasons.push("title_continuing_resolution")
    return { kind: "continuing_resolution", subcommittee: null, fiscalYear, reasonCodes: reasons }
  }

  if (/supplemental\s+appropriations/i.test(title)) {
    reasons.push("title_supplemental")
    return { kind: "supplemental", subcommittee: null, fiscalYear, reasonCodes: reasons }
  }

  if (/rescissions?\s+act|^rescissions?\b/i.test(title)) {
    reasons.push("title_rescissions")
    return { kind: "rescission", subcommittee: null, fiscalYear, reasonCodes: reasons }
  }

  if (
    /(consolidated|further\s+consolidated|further\s+continuing)\s+appropriations/i.test(title) ||
    /\bomnibus\b/i.test(title)
  ) {
    reasons.push("title_omnibus")
    return { kind: "omnibus", subcommittee: null, fiscalYear, reasonCodes: reasons }
  }

  if (/budget\s+reconciliation|reconciliation\s+act/i.test(title)) {
    reasons.push("title_reconciliation")
    return { kind: "reconciliation", subcommittee: null, fiscalYear, reasonCodes: reasons }
  }
  // Reconciliation can also be detected by budget-committee referral when title is generic
  if (input.fromBudgetCommittee && /reconciliation/i.test(title)) {
    reasons.push("budget_committee_reconciliation")
    return { kind: "reconciliation", subcommittee: null, fiscalYear, reasonCodes: reasons }
  }

  // Regular appropriations: Appropriations Committee + "appropriations" in title + subcommittee match
  if (input.fromAppropriationsCommittee && /appropriations/i.test(title)) {
    reasons.push("approps_committee_plus_title")
    if (subcommittee) reasons.push("subcommittee_match")
    return { kind: "regular_appropriations", subcommittee, fiscalYear, reasonCodes: reasons }
  }

  // Appropriations committee referral *and* a money-related title keyword.
  // The bare "referred to appropriations" signal is too noisy — many bills
  // (renaming a post office, etc.) get a referral but aren't money bills.
  if (
    input.fromAppropriationsCommittee &&
    /\b(appropriat|fund|rescind|rescission|transfer|reprogram|spend|outlay|budget|fiscal)\w*/i.test(title)
  ) {
    reasons.push("approps_committee_plus_money_keyword")
    return { kind: "other_money", subcommittee: null, fiscalYear, reasonCodes: reasons }
  }

  // Not classified as a money bill
  return { kind: null, subcommittee: null, fiscalYear, reasonCodes: [] }
}
