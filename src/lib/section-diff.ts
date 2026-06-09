/**
 * Section diff orchestration.
 *
 * Compute path:
 *   1. Both versions have XML  → DeltaTrack Python engine (superior algorithm)
 *   2. XML missing on either side → TypeScript fallback (heuristic sections, no word segs)
 *
 * Results are cached in section_diffs / section_diff_items / financial_changes.
 * word_segments_json is populated by DeltaTrack at persist time.
 */

import { query, queryOne, withTransaction } from "./db"
import { getOrExtractSections, type BillSection } from "./section-parser"
import { computeFinancialChange } from "./financial"
import { computeDiffWithDeltaTrack, type DiffSeg, type PythonDiffItem } from "./python-diff"

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const SIMILARITY_THRESHOLD = 0.4
export const MOVE_THRESHOLD = 0.6
// Cap O(N×M) similarity matrix to avoid blowing up on NDAA / H.R. 1-class
// groups. Above this threshold we fall back to body-equality pairing, which
// loses cross-rename detection but stays linear.
const GREEDY_PAIR_GROUP_CAP = 200

// T1.2 — Asymmetric pair short-circuit.
//
// Task #9 (NDAA 118-hr-2670) revealed that the Python DeltaTrack engine times
// out when one side of a diff has very few sections relative to the other
// (e.g. enrolled-bill=988 sections vs public-law=1 section).  The root cause
// is that a structurally hostile asymmetric pair results in O(N×M) section-
// similarity comparisons against a single huge blob.
//
// Guard: if either side has ≤ SECTION_COUNT_THRESHOLD sections, skip the Python
// engine and use the TypeScript fallback, which handles asymmetric pairs
// gracefully.  The TS path uses body-equality pairing at large group sizes
// (greedyPair + GREEDY_PAIR_GROUP_CAP) and is O(N) in this degenerate case.
export const SECTION_COUNT_THRESHOLD = 10

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type DiffOp = "added" | "removed" | "modified" | "unchanged" | "moved"

export interface SectionDiffItem {
  id: string
  seq: number
  op: DiffOp
  similarity: number | null
  moved: boolean
  fromSectionId: string | null
  toSectionId: string | null
  wordSegments: DiffSeg[] | null
  fromSection: BillSection | null
  toSection: BillSection | null
}

export interface SectionDiffSummary {
  added: number
  removed: number
  modified: number
  unchanged: number
  moved: number
  total: number
}

export interface SectionDiff {
  id: string
  fromVersionId: string
  toVersionId: string
  summary: SectionDiffSummary | null
  items: SectionDiffItem[]
  totalFiltered: number | null
  hasMore: boolean
}

// ---------------------------------------------------------------------------
// TypeScript fallback diff (used when XML is unavailable — PDF uploads, etc.)
// ---------------------------------------------------------------------------

function normalizeText(text: string): string {
  return text.replace(/\s+/g, " ").trim()
}

/**
 * Hyphen-tolerant token canonicalization.
 *
 * Applied symmetrically to BOTH sides of a diff (TS-fallback path only — XML↔XML
 * diffs go through DeltaTrack and don't have the PDF hyphenation problem).
 *
 * "multi-disciplinary" and "multidisciplinary" canonicalize to the same key
 * ("multidisciplinary"), so they are treated as identical during section pairing.
 * The original token form is always preserved in the output (only the comparison
 * key is normalized — this is idempotent and purely for matching purposes).
 *
 * Examples:
 *   canonicalToken("Cyber-Security")  → "cybersecurity"
 *   canonicalToken("multi-disciplinary") → "multidisciplinary"
 *   canonicalToken("foo")              → "foo"
 */
export function canonicalToken(token: string): string {
  return token.toLowerCase().replace(/-/g, "")
}

/**
 * Normalize text for diff comparison using hyphen-tolerant canonicalization.
 * Tokens are lowercased and hyphens removed, so "cyber-security" and
 * "cybersecurity" produce identical normalized forms.
 *
 * Only used in the TS-fallback diff path (PDF↔PDF or PDF↔missing-XML).
 */
function normalizeTextHyphenTolerant(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .map(canonicalToken)
    .join(" ")
}

function textSimilarity(a: string, b: string): number {
  // Use hyphen-tolerant canonicalization so "cyber-security" matches "cybersecurity".
  const aw = normalizeTextHyphenTolerant(a).split(/\s+/).filter(Boolean)
  const bw = normalizeTextHyphenTolerant(b).split(/\s+/).filter(Boolean)
  if (aw.length === 0 && bw.length === 0) return 1
  if (aw.length === 0 || bw.length === 0) return 0
  const setA = new Set(aw)
  const setB = new Set(bw)
  let common = 0
  for (const w of setA) if (setB.has(w)) common++
  return (2 * common) / (setA.size + setB.size)
}

interface Pair {
  from: BillSection | null
  to: BillSection | null
  sim: number
}

function greedyPair(froms: BillSection[], tos: BillSection[]): Pair[] {
  if (froms.length === 0) return tos.map((t) => ({ from: null, to: t, sim: 0 }))
  if (tos.length === 0) return froms.map((f) => ({ from: f, to: null, sim: 0 }))
  if (froms.length === 1 && tos.length === 1) {
    const sim = textSimilarity(normalizeText(froms[0].body), normalizeText(tos[0].body))
    return [{ from: froms[0], to: tos[0], sim }]
  }

  if (froms.length > GREEDY_PAIR_GROUP_CAP || tos.length > GREEDY_PAIR_GROUP_CAP) {
    // Linear-time fallback for huge groups: pair by exact body equality, then
    // mark leftovers as added/removed. Cross-rename detection is lost here.
    const toByBody = new Map<string, { sec: BillSection; idx: number }>()
    tos.forEach((sec, idx) => toByBody.set(normalizeText(sec.body), { sec, idx }))
    const usedTo = new Set<number>()
    const pairs: Pair[] = []
    for (const from of froms) {
      const hit = toByBody.get(normalizeText(from.body))
      if (hit && !usedTo.has(hit.idx)) {
        usedTo.add(hit.idx)
        pairs.push({ from, to: hit.sec, sim: 1 })
      } else {
        pairs.push({ from, to: null, sim: 0 })
      }
    }
    tos.forEach((to, idx) => {
      if (!usedTo.has(idx)) pairs.push({ from: null, to, sim: 0 })
    })
    return pairs
  }

  const candidates: { sim: number; fi: number; ti: number }[] = []
  for (let fi = 0; fi < froms.length; fi++) {
    const fn = normalizeText(froms[fi].body)
    for (let ti = 0; ti < tos.length; ti++) {
      candidates.push({ sim: textSimilarity(fn, normalizeText(tos[ti].body)), fi, ti })
    }
  }
  candidates.sort((a, b) => b.sim - a.sim)
  const usedFrom = new Set<number>()
  const usedTo = new Set<number>()
  const pairs: Pair[] = []
  for (const { sim, fi, ti } of candidates) {
    if (usedFrom.has(fi) || usedTo.has(ti)) continue
    usedFrom.add(fi)
    usedTo.add(ti)
    pairs.push({ from: froms[fi], to: tos[ti], sim })
  }
  for (let fi = 0; fi < froms.length; fi++) {
    if (!usedFrom.has(fi)) pairs.push({ from: froms[fi], to: null, sim: 0 })
  }
  for (let ti = 0; ti < tos.length; ti++) {
    if (!usedTo.has(ti)) pairs.push({ from: null, to: tos[ti], sim: 0 })
  }
  return pairs
}

interface RawItem {
  op: DiffOp
  sim: number | null
  moved: boolean
  wordSegments: DiffSeg[] | null
  from: BillSection | null
  to: BillSection | null
}

function reconcileMoves(items: RawItem[]): RawItem[] {
  const removed = items.map((it, i) => ({ it, i })).filter(({ it }) => it.op === "removed")
  const added = items.map((it, i) => ({ it, i })).filter(({ it }) => it.op === "added")
  if (!removed.length || !added.length) return items

  const candidates: { sim: number; ri: number; ai: number }[] = []
  for (let ri = 0; ri < removed.length; ri++) {
    const rn = normalizeText(removed[ri].it.from?.body ?? "")
    for (let ai = 0; ai < added.length; ai++) {
      const sim = textSimilarity(rn, normalizeText(added[ai].it.to?.body ?? ""))
      if (sim >= MOVE_THRESHOLD) candidates.push({ sim, ri, ai })
    }
  }
  if (!candidates.length) return items

  candidates.sort((a, b) => b.sim - a.sim)
  const usedR = new Set<number>()
  const usedA = new Set<number>()
  const movedEntries: RawItem[] = []
  const skipIdx = new Set<number>()

  for (const { sim, ri, ai } of candidates) {
    if (usedR.has(ri) || usedA.has(ai)) continue
    usedR.add(ri)
    usedA.add(ai)
    skipIdx.add(removed[ri].i)
    skipIdx.add(added[ai].i)
    movedEntries.push({ op: "moved", sim, moved: true, wordSegments: null, from: removed[ri].it.from, to: added[ai].it.to })
  }
  return [...items.filter((_, i) => !skipIdx.has(i)), ...movedEntries]
}

function computeFallbackItems(fromSections: BillSection[], toSections: BillSection[]): RawItem[] {
  const fromGroups = new Map<string, BillSection[]>()
  const toGroups = new Map<string, BillSection[]>()
  for (const s of fromSections) {
    const k = s.matchPath.join(" > ")
    if (!fromGroups.has(k)) fromGroups.set(k, [])
    fromGroups.get(k)!.push(s)
  }
  for (const s of toSections) {
    const k = s.matchPath.join(" > ")
    if (!toGroups.has(k)) toGroups.set(k, [])
    toGroups.get(k)!.push(s)
  }

  const items: RawItem[] = []
  for (const key of new Set([...fromGroups.keys(), ...toGroups.keys()])) {
    for (const { from, to, sim } of greedyPair(fromGroups.get(key) ?? [], toGroups.get(key) ?? [])) {
      if (!from) {
        items.push({ op: "added", sim: null, moved: false, wordSegments: null, from: null, to: to! })
      } else if (!to) {
        items.push({ op: "removed", sim: null, moved: false, wordSegments: null, from: from!, to: null })
      } else if (sim < SIMILARITY_THRESHOLD) {
        items.push({ op: "removed", sim: null, moved: false, wordSegments: null, from, to: null })
        items.push({ op: "added", sim: null, moved: false, wordSegments: null, from: null, to })
      } else {
        items.push({
          // Use hyphen-tolerant comparison so "multi-disciplinary" vs
          // "multidisciplinary" is treated as unchanged (TS-fallback only).
          op: normalizeTextHyphenTolerant(from.body) === normalizeTextHyphenTolerant(to.body) ? "unchanged" : "modified",
          sim, moved: false, wordSegments: null, from, to,
        })
      }
    }
  }
  return reconcileMoves(items)
}

// ---------------------------------------------------------------------------
// DB helpers
// ---------------------------------------------------------------------------

interface DbSectionRow {
  id: string
  match_path: string
  display_path: string
  heading: string
  body: string
  seq: number
}

async function getSectionsByVersionId(versionId: string): Promise<Map<string, DbSectionRow>> {
  const rows = await query<DbSectionRow>(
    "SELECT id, match_path, display_path, heading, body, seq FROM bill_sections WHERE version_id = ? ORDER BY seq ASC",
    [versionId]
  )
  const map = new Map<string, DbSectionRow>()
  for (const r of rows) map.set(r.id, r)
  return map
}

interface ItemRow {
  id: string; from_sec_id: string | null; to_sec_id: string | null
  op: string; similarity: number | null; moved: number; seq: number
  word_segments_json: string | null
  fm: string; fd: string; fh: string; fb: string | null
  tm: string; td: string; th: string; tb: string | null
}

function mapItemRow(r: ItemRow): SectionDiffItem {
  return {
    id: r.id,
    seq: r.seq,
    op: r.op as DiffOp,
    similarity: r.similarity,
    moved: Boolean(r.moved),
    fromSectionId: r.from_sec_id,
    toSectionId: r.to_sec_id,
    wordSegments: r.word_segments_json ? JSON.parse(r.word_segments_json) as DiffSeg[] : null,
    fromSection: r.fb != null ? {
      matchPath: r.fm ? r.fm.split(" > ").filter(Boolean) : [],
      displayPath: r.fd ? r.fd.split(" > ").filter(Boolean) : [],
      tag: "section", elementId: "",
      heading: r.fh, body: r.fb,
      sectionNumber: "", divisionLabel: "",
    } : null,
    toSection: r.tb != null ? {
      matchPath: r.tm ? r.tm.split(" > ").filter(Boolean) : [],
      displayPath: r.td ? r.td.split(" > ").filter(Boolean) : [],
      tag: "section", elementId: "",
      heading: r.th, body: r.tb,
      sectionNumber: "", divisionLabel: "",
    } : null,
  }
}

async function readSectionDiffPage(
  diffId: string,
  afterSeq: number | null,
  limit: number,
  filter: "changed" | "all",
  includeSummary: boolean,
  includeFullBodies: boolean,
): Promise<{ items: SectionDiffItem[]; summary: SectionDiffSummary | null; totalFiltered: number | null }> {
  let summary: SectionDiffSummary | null = null
  let totalFiltered: number | null = null
  if (includeSummary) {
    const summaryRows = await query<{ op: string; cnt: number }>(
      "SELECT op, COUNT(*) AS cnt FROM section_diff_items WHERE diff_id = ? GROUP BY op",
      [diffId]
    )
    summary = { added: 0, removed: 0, modified: 0, unchanged: 0, moved: 0, total: 0 }
    for (const r of summaryRows) {
      summary[r.op as DiffOp] = Number(r.cnt)
      summary.total += Number(r.cnt)
    }
    totalFiltered = filter === "changed" ? summary.total - summary.unchanged : summary.total
  }

  const filterCond = filter === "changed" ? "AND sdi.op != 'unchanged'" : ""
  // afterSeq/limit are pre-validated ints; interpolated directly because mysql2's
  // binary protocol sends JS numbers as DOUBLE which MySQL rejects for LIMIT.
  const cursorCond = afterSeq !== null ? `AND sdi.seq > ${afterSeq}` : ""
  // Body fields: previews capped at 500 chars by default to keep payloads small.
  // includeFullBodies=true drops the cap — needed for "load all text" / on-page
  // search workflows where unchanged sections need full bodies.
  const fbExpr = includeFullBodies ? "fs.body" : "SUBSTRING(fs.body, 1, 500)"
  const tbExpr = includeFullBodies ? "ts.body" : "SUBSTRING(ts.body, 1, 500)"
  const itemRows = await query<ItemRow>(
    `SELECT sdi.id, sdi.from_sec_id, sdi.to_sec_id, sdi.op, sdi.similarity, sdi.moved, sdi.seq,
            sdi.word_segments_json,
            fs.match_path AS fm, fs.display_path AS fd, fs.heading AS fh, ${fbExpr} AS fb,
            ts.match_path AS tm, ts.display_path AS td, ts.heading AS th, ${tbExpr} AS tb
     FROM section_diff_items sdi
     LEFT JOIN bill_sections fs ON sdi.from_sec_id = fs.id
     LEFT JOIN bill_sections ts ON sdi.to_sec_id = ts.id
     WHERE sdi.diff_id = ? ${filterCond} ${cursorCond}
     ORDER BY sdi.seq ASC LIMIT ${limit}`,
    [diffId]
  )

  return { items: itemRows.map(mapItemRow), summary, totalFiltered }
}

// ---------------------------------------------------------------------------
// DeltaTrack item → RawItem + section ID lookup
// ---------------------------------------------------------------------------

function deltaTrackToRawItems(
  pyItems: PythonDiffItem[],
  fromMap: Map<string, DbSectionRow>,
  toMap: Map<string, DbSectionRow>,
): { raw: RawItem; fromId: string | null; toId: string | null }[] {
  // Build body→id lookup for fast matching
  const fromBodyToId = new Map<string, string>()
  const toBodyToId = new Map<string, string>()
  for (const [id, r] of fromMap) fromBodyToId.set(r.body, id)
  for (const [id, r] of toMap) toBodyToId.set(r.body, id)

  return pyItems.map((item) => {
    const fromSection: BillSection | null = item.oldText ? {
      matchPath: item.matchPath,
      displayPath: item.displayPathOld,
      tag: "section",
      elementId: "",
      heading: item.heading,
      body: item.oldText,
      sectionNumber: item.sectionNumber,
      divisionLabel: item.displayPathOld[0] ?? "",
    } : null

    const toSection: BillSection | null = item.newText ? {
      matchPath: item.matchPath,
      displayPath: item.displayPathNew,
      tag: "section",
      elementId: "",
      heading: item.heading,
      body: item.newText,
      sectionNumber: item.sectionNumber,
      divisionLabel: item.displayPathNew[0] ?? "",
    } : null

    const fromId = fromSection ? (fromBodyToId.get(fromSection.body) ?? null) : null
    const toId = toSection ? (toBodyToId.get(toSection.body) ?? null) : null

    return {
      raw: {
        op: item.op as DiffOp,
        sim: item.similarity,
        moved: item.op === "moved",
        wordSegments: item.wordSegments,
        from: fromSection,
        to: toSection,
      },
      fromId,
      toId,
    }
  })
}

// ---------------------------------------------------------------------------
// Persist
// ---------------------------------------------------------------------------

async function persistDiff(
  fromVersionId: string,
  toVersionId: string,
  items: { raw: RawItem; fromId: string | null; toId: string | null }[],
): Promise<string> {
  return withTransaction(async (conn) => {
    const diffId = crypto.randomUUID()
    await conn.execute(
      "INSERT INTO section_diffs (id, from_version, to_version, created_at) VALUES (?,?,?,?)",
      [diffId, fromVersionId, toVersionId, Date.now()]
    )

    for (let seq = 0; seq < items.length; seq++) {
      const { raw: it, fromId, toId } = items[seq]
      const itemId = crypto.randomUUID()
      const wordSegsJson = it.wordSegments ? JSON.stringify(it.wordSegments) : null

      await conn.execute(
        `INSERT INTO section_diff_items
           (id, diff_id, from_sec_id, to_sec_id, op, similarity, moved, seq, word_segments_json)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        [itemId, diffId, fromId, toId, it.op, it.sim, it.moved ? 1 : 0, seq, wordSegsJson]
      )

      if (it.op === "modified" || it.op === "added" || it.op === "removed" || it.op === "moved") {
        const fromBody = it.from?.body ?? null
        const toBody = it.to?.body ?? null
        const fin = computeFinancialChange(fromBody, toBody)
        if (fin?.pairs.length) {
          for (const pair of fin.pairs) {
            await conn.execute(
              `INSERT INTO financial_changes (id, diff_item_id, label, from_amount, to_amount, delta)
               VALUES (?,?,?,?,?,?)`,
              [crypto.randomUUID(), itemId, pair.label || "", pair.from ?? null, pair.to ?? null, pair.delta ?? null]
            )
          }
        }
      }
    }

    return diffId
  })
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export async function getOrComputeSectionDiff(
  fromVersionId: string,
  toVersionId: string,
  options: {
    afterSeq?: number | null
    limit?: number
    filter?: "changed" | "all"
    includeSummary?: boolean
    includeFullBodies?: boolean
  } = {},
): Promise<SectionDiff> {
  const { afterSeq = null, limit = 25, filter = "changed" } = options
  // Summary is returned only on the first page (afterSeq null) unless explicitly forced.
  const includeSummary = options.includeSummary ?? afterSeq === null
  const includeFullBodies = options.includeFullBodies ?? false

  // Check cache
  const cached = await queryOne<{ id: string }>(
    "SELECT id FROM section_diffs WHERE from_version = ? AND to_version = ?",
    [fromVersionId, toVersionId]
  )

  const readPage = async (diffId: string) => {
    const { items, summary, totalFiltered } = await readSectionDiffPage(
      diffId, afterSeq, limit, filter, includeSummary, includeFullBodies
    )
    return {
      id: diffId,
      fromVersionId,
      toVersionId,
      summary,
      items,
      totalFiltered,
      hasMore: items.length === limit,
    }
  }

  if (cached) return readPage(cached.id)

  // Fetch XML availability for both versions
  const versionRows = await query<{ id: string; xml: string | null }>(
    "SELECT id, xml FROM bill_versions WHERE id IN (?,?)",
    [fromVersionId, toVersionId]
  )
  const xmlByVersion = new Map(versionRows.map((r) => [r.id, r.xml]))
  const fromXml = xmlByVersion.get(fromVersionId) ?? null
  const toXml = xmlByVersion.get(toVersionId) ?? null

  let enrichedItems: { raw: RawItem; fromId: string | null; toId: string | null }[]

  // Resolve sections for both versions (needed regardless of path).
  // For the DeltaTrack path, sections must be persisted so fromId/toId lookups work.
  // For the TS fallback, sections are the primary input.
  const [fromSections, toSections] = await Promise.all([
    getOrExtractSections(fromVersionId),
    getOrExtractSections(toVersionId),
  ])

  // T1.2 guard: skip Python when either side is structurally asymmetric.
  // A side with ≤ SECTION_COUNT_THRESHOLD sections causes the DeltaTrack engine
  // to run an O(N×M) similarity matrix against a single huge blob, hitting the
  // 120s SIGKILL (Task #9: NDAA enrolled-bill=988 vs public-law=1).
  const usePython = !!(fromXml && toXml &&
    fromSections.length > SECTION_COUNT_THRESHOLD &&
    toSections.length > SECTION_COUNT_THRESHOLD)

  if (usePython) {
    // --- DeltaTrack path (Python, superior algorithm) ---
    const pyItems = await computeDiffWithDeltaTrack(fromXml!, toXml!)

    const [fromMap, toMap] = await Promise.all([
      getSectionsByVersionId(fromVersionId),
      getSectionsByVersionId(toVersionId),
    ])
    enrichedItems = deltaTrackToRawItems(pyItems, fromMap, toMap)
  } else {
    // --- TypeScript fallback (PDF uploads, missing XML, or asymmetric section counts) ---
    const [fromMap, toMap] = await Promise.all([
      getSectionsByVersionId(fromVersionId),
      getSectionsByVersionId(toVersionId),
    ])
    const rawItems = computeFallbackItems(fromSections, toSections)
    const fromBodyToId = new Map<string, string>()
    const toBodyToId = new Map<string, string>()
    for (const [id, r] of fromMap) fromBodyToId.set(r.body, id)
    for (const [id, r] of toMap) toBodyToId.set(r.body, id)
    enrichedItems = rawItems.map((raw) => ({
      raw,
      fromId: raw.from ? (fromBodyToId.get(raw.from.body) ?? null) : null,
      toId: raw.to ? (toBodyToId.get(raw.to.body) ?? null) : null,
    }))
  }

  const diffId = await persistDiff(fromVersionId, toVersionId, enrichedItems)
  return readPage(diffId)
}
