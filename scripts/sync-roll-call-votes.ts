#!/usr/bin/env tsx
/**
 * Roll call vote sync.
 *
 * Pulls vote data from Congress.gov bill actions. For full member-level vote
 * breakdowns, the House Clerk XML (https://clerk.house.gov/evs/{year}/roll{N}.xml)
 * and Senate XML (https://www.senate.gov/legislative/LIS/roll_call_lists/...)
 * are the authoritative sources — wire those in when needed.
 *
 * Usage:
 *   docker compose run --rm web npm run sync:roll-call -- --congress 119 --chamber both
 *   docker compose run --rm web npm run sync:roll-call -- --congress 119 --chamber house
 */

import { ensureDb, pool, query } from "@/lib/db"
import { upsertRollCall, matchVotesToBills } from "@/lib/roll-call-votes"

const API_KEY = process.env.CONGRESS_API_KEY ?? "DEMO_KEY"
const BASE = "https://api.congress.gov/v3"

function parseArgs(argv: string[]): { congress: number | null; chamber: "house" | "senate" | "both" } {
  const args = argv.slice(2)
  let congress: number | null = null
  let chamber: "house" | "senate" | "both" = "both"
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--congress" && args[i + 1]) congress = parseInt(args[++i])
    if (args[i] === "--chamber" && args[i + 1]) chamber = args[++i] as "house" | "senate" | "both"
  }
  return { congress, chamber }
}

async function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms))
}

async function apiGet(path: string): Promise<unknown> {
  const url = `${BASE}${path}${path.includes("?") ? "&" : "?"}api_key=${API_KEY}&format=json`
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) })
  if (res.status === 429) {
    console.warn("Rate limited — sleeping 30s")
    await sleep(30_000)
    return apiGet(path)
  }
  if (!res.ok) throw new Error(`Congress.gov API error: ${res.status} ${url}`)
  return res.json()
}

async function syncVotesForChamber(congress: number, chamber: "house" | "senate"): Promise<number> {
  // Pull vote actions for all bills in catalog for this chamber
  type BillRef = { id: string; congress: number; bill_type: string; number: string }
  const bills = await query<BillRef>(
    "SELECT id, congress, bill_type, number FROM bills WHERE congress = ? AND chamber = ? ORDER BY created_at ASC",
    [congress, chamber]
  )

  let total = 0
  for (const bill of bills) {
    try {
      const data = await apiGet(`/bill/${congress}/${bill.bill_type}/${bill.number}/actions?limit=50`) as {
        actions?: Array<{
          actionCode?: string
          actionDate?: string
          text?: string
          recordedVotes?: Array<{
            chamber: string
            congress: number
            date?: string
            fullActionName?: string
            rollNumber: number
            sessionNumber: number
            url?: string
          }>
        }>
      }

      const actions = data.actions ?? []
      for (const action of actions) {
        if (!action.recordedVotes?.length) continue
        for (const rv of action.recordedVotes) {
          // Parse yea/nay from action text if available, e.g. "Passed by (224-201)"
          let yea = 0, nay = 0
          const voteMatch = action.text?.match(/\((\d+)[–\-](\d+)\)/)
          if (voteMatch) { yea = parseInt(voteMatch[1]); nay = parseInt(voteMatch[2]) }

          await upsertRollCall({
            congress: rv.congress ?? congress,
            chamber: rv.chamber?.toLowerCase().includes("senate") ? "senate" : "house",
            rollNumber: rv.rollNumber,
            session: rv.sessionNumber ?? 1,
            question: action.text ?? null,
            result: yea > nay ? "Passed" : yea < nay ? "Failed" : null,
            yea,
            nay,
            voteDate: rv.date ?? action.actionDate ?? null,
            sourceUrl: rv.url ?? null,
          })
          total++
        }
      }
      await sleep(500) // respect rate limits
    } catch (err) {
      console.warn(`  vote sync failed bill=${bill.bill_type}-${bill.number}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  return total
}

async function main() {
  const { congress, chamber } = parseArgs(process.argv)

  if (!congress) {
    console.error("Error: --congress <number> is required")
    process.exit(1)
  }

  await ensureDb()

  let total = 0
  if (chamber === "both" || chamber === "house") {
    const n = await syncVotesForChamber(congress, "house")
    console.log(`House: ${n} vote records processed`)
    total += n
  }
  if (chamber === "both" || chamber === "senate") {
    const n = await syncVotesForChamber(congress, "senate")
    console.log(`Senate: ${n} vote records processed`)
    total += n
  }

  const matched = await matchVotesToBills()
  console.log(`Total: ${total} records, ${matched} newly matched to bills`)

  await pool.end()
}

main().catch((err) => {
  console.error("Fatal:", err instanceof Error ? err.message : err)
  process.exit(1)
})
