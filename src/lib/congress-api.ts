import type { BillStage } from "@/lib/stages"

const CONGRESS_API_BASE = "https://api.congress.gov/v3"

const STAGE_RULES: { stage: BillStage; matchers: string[] }[] = [
  { stage: "law",           matchers: ["public law", "public print"] },
  { stage: "presented",     matchers: ["enrolled"] },
  { stage: "passed_chamber",matchers: ["engrossed", "passed house", "passed senate"] },
  { stage: "other_chamber", matchers: ["referred", "placed on calendar", "calendar"] },
  { stage: "committee",     matchers: ["reported"] },
  { stage: "introduced",    matchers: ["introduced"] },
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

function chooseFormat(formats: CongressVersionFormat[]): CongressVersionFormat | null {
  const preferred = ["Formatted Text", "Formatted XML", "PDF"]
  for (const pref of preferred) {
    const match = formats.find((f) => f.type === pref && f.url)
    if (match) return match
  }
  return null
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
      latestAction?: { text?: string }
    }
  }

  const bill = data.bill ?? {}
  const type = billType.toUpperCase()
  const num = Number(billNumber)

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
  return stripMarkup(raw)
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
