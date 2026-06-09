/**
 * TypeScript port of the financial analysis functions from
 * civic_tech_appropriations_bills/diff_bill.py.
 *
 * Extracts and pairs dollar amounts across old/new bill section text,
 * then computes net financial changes.
 */

// ---------------------------------------------------------------------------
// Regexes
// ---------------------------------------------------------------------------

const DOLLAR_RE = /\$[\d,]+/g
const AMENDMENT_RE = /\((?:increased|reduced|decreased) by\s+\$[\d,]+\)/g

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface AmountPair {
  from: number | null
  to: number | null
  delta: number | null
  label: string
}

export interface FinancialSummary {
  fromAmounts: number[]
  toAmounts: number[]
  pairs: AmountPair[]
  amountsChanged: boolean
  hasAmendmentAnnotations: boolean
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function stripAmendments(text: string): string {
  return text.replace(AMENDMENT_RE, "")
}

function parseDollar(match: string): number {
  return parseInt(match.replace(/[$,]/g, ""), 10)
}

// ---------------------------------------------------------------------------
// Public functions
// ---------------------------------------------------------------------------

export function extractAmounts(text: string): number[] {
  const clean = stripAmendments(text)
  const out: number[] = []
  for (const m of clean.matchAll(DOLLAR_RE)) {
    const v = parseDollar(m[0])
    if (v !== 0) out.push(v)
  }
  return out
}

function extractWordAmounts(words: string[]): Array<{ idx: number; val: number }> {
  const out: Array<{ idx: number; val: number }> = []
  for (let i = 0; i < words.length; i++) {
    const m = words[i].match(/\$[\d,]+/)
    if (m) {
      const v = parseDollar(m[0])
      if (v !== 0) out.push({ idx: i, val: v })
    }
  }
  return out
}

// Opcode-based pairing mirroring Python's SequenceMatcher approach.
// We use a simple LCS-based alignment instead of a full SequenceMatcher to avoid a dep.
type Opcode = { op: "equal" | "delete" | "insert" | "replace"; i1: number; i2: number; j1: number; j2: number }

function getOpcodes(aWords: string[], bWords: string[]): Opcode[] {
  // Build LCS table
  const m = aWords.length
  const n = bWords.length
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0))
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++)
      dp[i][j] = aWords[i - 1] === bWords[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1])

  // Trace back to produce opcodes
  const ops: Opcode[] = []
  let i = m; let j = n
  const moves: Array<{ ai: number; bi: number; eq: boolean }> = []
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && aWords[i - 1] === bWords[j - 1]) {
      moves.push({ ai: i - 1, bi: j - 1, eq: true })
      i--; j--
    } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      moves.push({ ai: -1, bi: j - 1, eq: false })
      j--
    } else {
      moves.push({ ai: i - 1, bi: -1, eq: false })
      i--
    }
  }
  moves.reverse()

  // Convert moves to opcodes (group consecutive equal/non-equal regions)
  let ai = 0; let bi = 0
  let start_a = 0; let start_b = 0
  for (const mv of moves) {
    if (mv.eq) {
      if (ai > start_a || bi > start_b) {
        ops.push({ op: "replace", i1: start_a, i2: ai, j1: start_b, j2: bi })
      }
      start_a = mv.ai
      start_b = mv.bi
      ops.push({ op: "equal", i1: mv.ai, i2: mv.ai + 1, j1: mv.bi, j2: mv.bi + 1 })
      ai = mv.ai + 1
      bi = mv.bi + 1
      start_a = ai
      start_b = bi
    } else {
      if (mv.ai >= 0) ai++
      if (mv.bi >= 0) bi++
    }
  }
  if (ai > start_a || bi > start_b) {
    ops.push({ op: "replace", i1: start_a, i2: ai, j1: start_b, j2: bi })
  }

  return ops
}

export function pairAmounts(fromText: string | null, toText: string | null): AmountPair[] {
  const fromClean = fromText ? stripAmendments(fromText) : ""
  const toClean = toText ? stripAmendments(toText) : ""
  const fromWords = fromClean.split(/\s+/).filter(Boolean)
  const toWords = toClean.split(/\s+/).filter(Boolean)

  const fromAmts = extractWordAmounts(fromWords)
  const toAmts = extractWordAmounts(toWords)

  if (!fromAmts.length && !toAmts.length) return []

  if (!fromWords.length) {
    return toAmts.map((a) => ({ from: null, to: a.val, delta: null, label: "" }))
  }
  if (!toWords.length) {
    return fromAmts.map((a) => ({ from: a.val, to: null, delta: null, label: "" }))
  }

  const opcodes = getOpcodes(fromWords, toWords)
  const pairs: AmountPair[] = []

  for (const { op, i1, i2, j1, j2 } of opcodes) {
    const fInRange = fromAmts.filter((a) => a.idx >= i1 && a.idx < i2)
    const tInRange = toAmts.filter((a) => a.idx >= j1 && a.idx < j2)

    if (op === "equal") {
      for (let k = 0; k < Math.min(fInRange.length, tInRange.length); k++) {
        const fv = fInRange[k].val
        const tv = tInRange[k].val
        pairs.push({ from: fv, to: tv, delta: tv - fv, label: "" })
      }
    } else if (op === "delete") {
      for (const a of fInRange) pairs.push({ from: a.val, to: null, delta: null, label: "" })
    } else if (op === "insert") {
      for (const a of tInRange) pairs.push({ from: null, to: a.val, delta: null, label: "" })
    } else {
      // replace — pair positionally
      const maxLen = Math.max(fInRange.length, tInRange.length)
      for (let k = 0; k < maxLen; k++) {
        const fv = k < fInRange.length ? fInRange[k].val : null
        const tv = k < tInRange.length ? tInRange[k].val : null
        const delta = fv !== null && tv !== null ? tv - fv : null
        pairs.push({ from: fv, to: tv, delta, label: "" })
      }
    }
  }

  return pairs
}

export function computeFinancialChange(
  fromText: string | null,
  toText: string | null,
): FinancialSummary | null {
  const hasAnnotations = Boolean(
    (fromText && AMENDMENT_RE.test(fromText)) || (toText && AMENDMENT_RE.test(toText))
  )
  // Reset regex lastIndex after test()
  AMENDMENT_RE.lastIndex = 0

  const fromAmts = fromText ? extractAmounts(fromText) : []
  const toAmts = toText ? extractAmounts(toText) : []

  if (!fromAmts.length && !toAmts.length) return null

  const pairs = pairAmounts(fromText, toText)

  const fromSet = [...fromAmts].sort()
  const toSet = [...toAmts].sort()
  const amountsChanged = JSON.stringify(fromSet) !== JSON.stringify(toSet)

  return {
    fromAmounts: fromAmts,
    toAmounts: toAmts,
    pairs,
    amountsChanged,
    hasAmendmentAnnotations: hasAnnotations,
  }
}
