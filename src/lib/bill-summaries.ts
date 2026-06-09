/**
 * Plain-language bill summaries.
 *
 * Generates a single-paragraph, citizen-friendly summary of a bill version with
 * AI provenance fields (model, prompt version, content hash, token counts).
 * Tailored per money-bill kind so summaries lead with the right framing —
 * "this is a continuing resolution that funds…", "this authorizes (but does
 * not appropriate)…", etc.
 */

import { createHash } from "node:crypto"
import { z } from "zod"
import { query, queryOne, execute } from "./db"
import { getModel, generateObject } from "./ai"
import type { MoneyBillKind } from "./money-bills"

export const PROMPT_VERSION = "v1"

export interface BillSummaryRow {
  id: string
  bill_id: string
  version_id: string
  summary: string
  model: string
  prompt_version: string
  content_hash: string
  input_tokens: number | null
  output_tokens: number | null
  created_at: number
}

export interface BillSummary {
  billId: string
  versionId: string
  summary: string
  model: string
  promptVersion: string
  createdAt: number
}

const SummarySchema = z.object({
  summary: z.string().min(60).max(1200),
  audience: z.string().describe("Short phrase: who would care most about this bill"),
  topThreeProvisions: z.array(z.string()).max(3).describe("Up to three notable provisions in plain English"),
})

function frameForKind(kind: MoneyBillKind | null | undefined): string {
  switch (kind) {
    case "regular_appropriations":
      return "This is a regular annual appropriations bill. Lead with the agencies funded and the fiscal year."
    case "continuing_resolution":
      return "This is a continuing resolution (CR). Lead with the fact that it keeps agencies funded at prior-year levels through a specific date, and mention any anomalies."
    case "omnibus":
      return "This is a consolidated / omnibus appropriations package — a single bill bundling multiple annual appropriations bills."
    case "supplemental":
      return "This is a supplemental appropriations bill — emergency or one-time funding outside the regular annual cycle. Lead with what it's responding to (disaster, conflict, pandemic, etc.)."
    case "rescission":
      return "This is a rescissions bill that claws back previously appropriated funds. Lead with the dollar amount and the programs affected."
    case "reconciliation":
      return "This is a budget reconciliation bill. These typically modify tax law and mandatory spending. They are NOT regular appropriations."
    case "ndaa":
      return "This is the National Defense Authorization Act (NDAA). Important: this AUTHORIZES defense spending levels — it does NOT appropriate the money. Actual money flows from a separate Defense Appropriations bill. Make this distinction clear."
    case "other_money":
      return "This bill is money-related (referred to an appropriations committee or similar) but doesn't fit the major categories."
    default:
      return "This is a general bill."
  }
}

function buildPrompt(opts: {
  title: string
  displayNumber: string
  kind: MoneyBillKind | null
  status: string
  versionLabel: string
  text: string
}): string {
  const frame = frameForKind(opts.kind)
  // Cap text passed to the LLM to control cost; ~25K chars ≈ 6K tokens of body.
  const body = opts.text.slice(0, 25_000)
  return `You are summarizing a U.S. congressional bill for an ordinary citizen — someone who does not work in government and does not have a policy background.

Bill: ${opts.displayNumber} — ${opts.title}
Version: ${opts.versionLabel}
Current legislative status: ${opts.status}

Framing: ${frame}

Write:
1. A single paragraph (4–6 sentences) explaining what this bill does, in plain English. Avoid jargon. Lead with what is funded, by whom, for what period. End with the current legislative status.
2. A short phrase describing the most-affected audience.
3. Up to three notable provisions in plain language.

Bill text (may be truncated):
${body}`
}

function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex")
}

/**
 * Generate a plain-language summary for a single bill version and store it.
 * Idempotent: if a summary already exists with the same content_hash + prompt_version,
 * returns the cached row without re-generating.
 */
export async function generateBillSummary(versionId: string): Promise<BillSummary | null> {
  type VRow = {
    id: string
    bill_id: string
    label: string
    text: string
    money_bill_kind: MoneyBillKind | null
    title: string
    display_number: string
    status: string
    bill_number: string
    bill_type: string
  }
  const versions = await query<VRow>(
    `SELECT bv.id, bv.bill_id, bv.label, bv.text,
            b.money_bill_kind, b.title, b.number AS bill_number, b.bill_type, b.status
     FROM bill_versions bv
     JOIN bills b ON b.id = bv.bill_id
     WHERE bv.id = ?
     LIMIT 1`,
    [versionId]
  )
  const v = versions[0]
  if (!v) return null
  if (!v.text || v.text.trim().length < 200) {
    // Too short to meaningfully summarize
    return null
  }

  const contentHash = sha256(v.text)

  // Skip regeneration if cached version matches
  // TODO (γ.7.5c): When a govinfo-pdf version is paired with its XML twin
  // (source='congress'/'govinfo'), they share essentially the same textual
  // content.  Future optimization: detect (upload, govinfo-pdf) pairs and
  // reuse the XML version's summary rather than re-generating.
  const cached = await queryOne<BillSummaryRow>(
    "SELECT * FROM bill_summaries WHERE version_id = ?",
    [versionId]
  )
  if (cached && cached.content_hash === contentHash && cached.prompt_version === PROMPT_VERSION) {
    return rowToSummary(cached)
  }

  const model = getModel()
  const modelId = process.env.AI_MODEL ?? "claude-sonnet-4-6"

  const prompt = buildPrompt({
    title: v.title,
    displayNumber: `${v.bill_type.toUpperCase()} ${v.bill_number}`,
    kind: v.money_bill_kind,
    status: v.status,
    versionLabel: v.label,
    text: v.text,
  })

  const result = await generateObject({
    model,
    schema: SummarySchema,
    prompt,
  })

  const usage = (result as unknown as { usage?: { inputTokens?: number; outputTokens?: number } }).usage ?? {}
  const id = cached?.id ?? crypto.randomUUID()
  const now = Date.now()

  await execute(
    `INSERT INTO bill_summaries
       (id, bill_id, version_id, summary, model, prompt_version, content_hash,
        input_tokens, output_tokens, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE
       summary        = VALUES(summary),
       model          = VALUES(model),
       prompt_version = VALUES(prompt_version),
       content_hash   = VALUES(content_hash),
       input_tokens   = VALUES(input_tokens),
       output_tokens  = VALUES(output_tokens),
       created_at     = VALUES(created_at)`,
    [
      id,
      v.bill_id,
      versionId,
      result.object.summary,
      modelId,
      PROMPT_VERSION,
      contentHash,
      usage.inputTokens ?? null,
      usage.outputTokens ?? null,
      now,
    ]
  )

  return {
    billId: v.bill_id,
    versionId,
    summary: result.object.summary,
    model: modelId,
    promptVersion: PROMPT_VERSION,
    createdAt: now,
  }
}

/**
 * Return the summary for the latest version of a bill (most recently created).
 */
export async function getBillSummary(billId: string): Promise<BillSummary | null> {
  const row = await queryOne<BillSummaryRow>(
    `SELECT bs.* FROM bill_summaries bs
     JOIN bill_versions bv ON bv.id = bs.version_id
     WHERE bs.bill_id = ?
     ORDER BY bv.created_at DESC
     LIMIT 1`,
    [billId]
  )
  if (!row) return null
  return rowToSummary(row)
}

function rowToSummary(row: BillSummaryRow): BillSummary {
  return {
    billId: row.bill_id,
    versionId: row.version_id,
    summary: row.summary,
    model: row.model,
    promptVersion: row.prompt_version,
    createdAt: row.created_at,
  }
}
