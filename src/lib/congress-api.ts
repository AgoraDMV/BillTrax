import type { BillStage } from "@/lib/stages"

const CONGRESS_API_BASE = "https://api.congress.gov/v3"

const STAGE_RULES: { stage: BillStage; matchers: string[] }[] = [
  // Must stay first — "public law" substring appears in many action texts
  {
    stage: "law",
    matchers: [
      "public law",
      "public print",
      "became public law",
      "signed by president",
      "approved by president",
    ],
  },
  // Enrolled / sent to President
  {
    stage: "presented",
    matchers: [
      "enrolled",
      "presented to president",
      "sent to the president",
      "transmitted to president",
    ],
  },
  // Conference committee phase — broad match for any conference activity
  {
    stage: "conference",
    matchers: [
      "conference report",
      "conference committee",
      "resolving differences",
      "requests a conference",
      "sent to conference",
      "appointed conferees",
      "returned to house from senate with amendment",
      "returned to senate from house with amendment",
      "house insisted on its amendment",
      "senate insisted on its amendment",
    ],
  },
  // Passed primary chamber — capture floor votes and agreement
  {
    stage: "passed_chamber",
    matchers: [
      "engrossed",
      "passed house",
      "passed senate",
      "passed/agreed to",
      "on passage",
      "agreed to in house",
      "agreed to in senate",
      "passed by recorded vote",
      "passed by voice vote",
      "failed of passage",
    ],
  },
  // In the other chamber or on a calendar awaiting floor time
  {
    stage: "other_chamber",
    matchers: [
      "received in the senate",
      "received in the house",
      "referred",
      "placed on calendar",
      "placed on the union calendar",
      "placed on senate legislative calendar",
      "calendar",
      "held at the desk",
      "motion to proceed",
      "cloture",
      "star print",
    ],
  },
  // Committee action — ordered before "introduced" because "reported" can appear
  // alongside "introduced" but represents a more advanced stage
  {
    stage: "committee",
    matchers: [
      "reported",
      "ordered to be reported",
      "markup",
    ],
  },
  {
    stage: "introduced",
    matchers: ["introduced"],
  },
]

export type CongressVersionFormat = {
  type: string
  url: string
}

export type CongressVersion = {
  type: string
  typeSlug: string
  date: string | null
  stage: BillStage
  selectedFormat: string | null
  selectedUrl: string | null
  formats: CongressVersionFormat[]
  index: number
}

export type BillMetadata = {
  title: string
  shortTitle: string | null
  sponsor: string | null
  introduced: string | null
  congress: number
  chamber: "house" | "senate"
  billType: string
  billNumber: number
  displayNumber: string
  status: string
  /** Phase O — present when the bill became law. e.g. "118-31" */
  publicLawNumber?: string
  /** Phase O — date the President signed, ISO format "YYYY-MM-DD" */
  signedDate?: string
}

function getApiKey(): string {
  const key = process.env.CONGRESS_API_KEY ?? "DEMO_KEY"
  return key
}

function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
}

function inferStage(versionType: string): BillStage {
  const lower = versionType.toLowerCase()
  for (const rule of STAGE_RULES) {
    if (rule.matchers.some((m) => lower.includes(m))) return rule.stage
  }
  return "introduced"
}

export function inferStageFromAction(actionText: string | null | undefined): BillStage {
  if (!actionText) return "introduced"
  const lower = actionText.toLowerCase()
  for (const rule of STAGE_RULES) {
    if (rule.matchers.some((m) => lower.includes(m))) return rule.stage
  }
  return "introduced"
}

function chooseFormat(formats: CongressVersionFormat[]): CongressVersionFormat | null {
  // XML-first: preserves element IDs and structure needed for section diff
  const preferred = ["Formatted XML", "Formatted Text", "PDF"]
  for (const pref of preferred) {
    const match = formats.find((f) => f.type === pref && f.url)
    if (match) return match
  }
  return null
}

function chooseXmlFormat(formats: CongressVersionFormat[]): CongressVersionFormat | null {
  return formats.find((f) => f.type === "Formatted XML" && f.url) ?? null
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

async function congressGet(path: string): Promise<unknown> {
  const url = new URL(`${CONGRESS_API_BASE}${path}`)
  url.searchParams.set("api_key", getApiKey())
  url.searchParams.set("format", "json")

  let lastErr: Error = new Error("Congress.gov request failed")
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url.toString(), { next: { revalidate: 300 } })
    if (res.status === 429) { await sleep(1000 * 2 ** attempt); continue }
    if (res.status >= 500) { await sleep(400 * 2 ** attempt); continue }
    if (!res.ok) {
      const body = await res.text().catch(() => "")
      lastErr = new Error(
        res.status === 404
          ? "Bill not found. Check the congress number, type, and bill number."
          : `Congress.gov ${res.status}: ${body.slice(0, 120)}`
      )
      throw lastErr
    }
    return res.json()
  }
  throw lastErr
}

export function formatBillNumber(billType: string, billNumber: number | string): string {
  const n = billNumber
  switch (billType.toUpperCase()) {
    case "HR":       return `H.R. ${n}`
    case "S":        return `S. ${n}`
    case "HJRES":    return `H.J.Res. ${n}`
    case "SJRES":    return `S.J.Res. ${n}`
    case "HCONRES":  return `H.Con.Res. ${n}`
    case "SCONRES":  return `S.Con.Res. ${n}`
    case "HRES":     return `H.Res. ${n}`
    case "SRES":     return `S.Res. ${n}`
    default:         return `${billType.toUpperCase()} ${n}`
  }
}

export function inferChamber(billType: string): "house" | "senate" {
  return billType.toUpperCase().startsWith("S") ? "senate" : "house"
}

export async function fetchBillMetadata(
  congress: number | string,
  billType: string,
  billNumber: number | string
): Promise<BillMetadata> {
  const data = await congressGet(
    `/bill/${congress}/${billType.toLowerCase()}/${billNumber}`
  ) as {
    bill?: {
      title?: string
      shortTitle?: string
      introducedDate?: string
      type?: string
      number?: number
      sponsors?: Array<{ fullName?: string }>
      latestAction?: { actionDate?: string; text?: string }
      /** Phase O — populated when the bill became law */
      laws?: Array<{ type?: string; number?: string }>
      actions?: {
        count?: number
        url?: string
      }
    }
  }

  const bill = data.bill ?? {}
  const type = billType.toUpperCase()
  const num = Number(billNumber)

  // Phase O — extract public law number from `bill.laws[]` when present.
  // Congress.gov returns laws as [{ type: "Public Law", number: "118-31" }].
  const lawEntry = bill.laws?.find((l) => l.type?.toLowerCase().includes("public"))
  const publicLawNumber = lawEntry?.number ?? undefined
  // Signing date: use latestAction.actionDate when the action is a signing/law action.
  const latestActionText = (bill.latestAction?.text ?? "").toLowerCase()
  const isSigningAction = latestActionText.includes("signed") ||
    latestActionText.includes("became public law") ||
    latestActionText.includes("public law")
  const signedDate = (publicLawNumber && isSigningAction && bill.latestAction?.actionDate)
    ? bill.latestAction.actionDate
    : undefined

  return {
    title: bill.title ?? formatBillNumber(type, num),
    shortTitle: bill.shortTitle ?? null,
    sponsor: bill.sponsors?.[0]?.fullName ?? null,
    introduced: bill.introducedDate ?? null,
    congress: Number(congress),
    chamber: inferChamber(type),
    billType: type,
    billNumber: num,
    displayNumber: formatBillNumber(type, num),
    status: bill.latestAction?.text ?? "Introduced",
    publicLawNumber,
    signedDate,
  }
}

export async function fetchBillVersions(
  congress: number | string,
  billType: string,
  billNumber: number | string
): Promise<CongressVersion[]> {
  const data = await congressGet(
    `/bill/${congress}/${billType.toLowerCase()}/${billNumber}/text`
  ) as {
    textVersions?: Array<{
      type?: string
      date?: string
      formats?: CongressVersionFormat[]
    }>
  }

  const raw = (data.textVersions ?? []).map((v) => {
    const type = v.type ?? "Unknown"
    const formats = (v.formats ?? []).filter((f) => f.url)
    const chosen = chooseFormat(formats)
    return {
      type,
      typeSlug: slugify(type),
      date: v.date ?? null,
      stage: inferStage(type),
      selectedFormat: chosen?.type ?? null,
      selectedUrl: chosen?.url ?? null,
      formats,
      index: 0,
    }
  })

  const maxDate = raw.map((v) => v.date).filter(Boolean).sort().at(-1) ?? ""
  raw.sort((a, b) => {
    const da = a.date ?? maxDate
    const db2 = b.date ?? maxDate
    return da !== db2 ? da.localeCompare(db2) : a.type.localeCompare(b.type)
  })

  return raw.map((v, i) => ({ ...v, index: i + 1 }))
}

export async function downloadVersionText(version: CongressVersion): Promise<string> {
  if (!version.selectedUrl) return ""

  const res = await fetch(version.selectedUrl, {
    signal: AbortSignal.timeout(30_000),
  })
  if (!res.ok) return ""

  const raw = await res.text()
  // If the primary format is XML, strip markup for the plain-text column
  return stripMarkup(raw)
}

export type CongressAmendment = {
  number: string
  congress: number
  type: string
  sponsor: string | null
  party: "D" | "R" | "I" | null
  date: string | null
  latestAction: string | null
  congressId: string
}

export async function fetchAmendments(
  congress: number | string,
  billType: string,
  billNumber: number | string
): Promise<CongressAmendment[]> {
  let data: unknown
  try {
    data = await congressGet(
      `/bill/${congress}/${billType.toLowerCase()}/${billNumber}/amendments`
    )
  } catch {
    return []
  }

  const raw = (data as { amendments?: unknown[] }).amendments ?? []
  return raw.map((a) => {
    const am = a as {
      number?: string
      congress?: number
      type?: string
      amendmentNumber?: string
      sponsors?: Array<{ fullName?: string; party?: string }>
      latestAction?: { actionDate?: string; text?: string }
    }
    const sponsor = am.sponsors?.[0]
    const rawParty = sponsor?.party?.toUpperCase() ?? ""
    const party = rawParty === "D" ? "D" : rawParty === "R" ? "R" : rawParty ? "I" : null
    const num = am.amendmentNumber ?? am.number ?? ""
    return {
      number: num,
      congress: am.congress ?? Number(congress),
      type: am.type ?? billType.toUpperCase(),
      sponsor: sponsor?.fullName ?? null,
      party: party as "D" | "R" | "I" | null,
      date: am.latestAction?.actionDate ?? null,
      latestAction: am.latestAction?.text ?? null,
      congressId: `${congress}-${billType.toUpperCase()}-${billNumber}-${num}`,
    }
  })
}

export type CommitteeBillRef = {
  congress: number
  billType: string
  billNumber: string
}

/**
 * Fetch bills referred to a committee.
 * Paginates through Congress.gov's `/committee/{chamber}/{committeeCode}/bills` endpoint.
 * Returns deduplicated refs (a bill can have multiple committee relationships).
 */
export async function fetchCommitteeBills(
  chamber: "house" | "senate",
  committeeCode: string,
  congress: number,
  maxPages = 20,
): Promise<CommitteeBillRef[]> {
  const seen = new Set<string>()
  const out: CommitteeBillRef[] = []
  let offset = 0
  const limit = 250

  for (let page = 0; page < maxPages; page++) {
    const data = (await congressGet(
      `/committee/${chamber}/${committeeCode}/bills?congress=${congress}&offset=${offset}&limit=${limit}`,
    )) as {
      "committee-bills"?: {
        bills?: Array<{
          congress?: number
          type?: string
          number?: string | number
        }>
      }
      pagination?: { count?: number; next?: string }
    }

    const bills = data["committee-bills"]?.bills ?? []
    if (bills.length === 0) break

    for (const b of bills) {
      const c = b.congress
      const t = (b.type ?? "").toLowerCase()
      const n = String(b.number ?? "")
      if (!c || !t || !n) continue
      // Only include bills from the requested congress (committee endpoint
      // sometimes returns bills from prior congresses referred for reference)
      if (c !== congress) continue
      const key = `${c}-${t}-${n}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ congress: c, billType: t, billNumber: n })
    }

    if (!data.pagination?.next) break
    offset += limit
  }

  return out
}

export async function downloadVersionXml(version: CongressVersion): Promise<string | null> {
  const xmlFormat = chooseXmlFormat(version.formats)
  if (!xmlFormat?.url) return null

  const res = await fetch(xmlFormat.url, {
    signal: AbortSignal.timeout(30_000),
  })
  if (!res.ok) return null

  return res.text()
}

function stripMarkup(raw: string): string {
  return raw
    .replace(/<\?xml[\s\S]*?\?>/g, " ")
    .replace(/<!DOCTYPE[\s\S]*?>/g, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#\d+;/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}
