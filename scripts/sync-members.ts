#!/usr/bin/env tsx
/**
 * Member bio sync — fetches current legislators from the
 * unitedstates/congress-legislators GitHub dataset (~1MB YAML).
 *
 * Usage:
 *   docker compose run --rm web npm run sync:members
 */

import yaml from "js-yaml"
import { ensureDb, pool } from "@/lib/db"
import { upsertMember } from "@/lib/members"

const YAML_URL = "https://unitedstates.github.io/congress-legislators/legislators-current.yaml"
const PHOTO_BASE = "https://theunitedstates.io/images/congress/225x275"

interface LegislatorTerm {
  type: "rep" | "sen"
  start: string
  end?: string
  state: string
  district?: number
  party: string
}

interface Legislator {
  id: { bioguide: string }
  name: { official_full?: string; last?: string; first?: string }
  terms: LegislatorTerm[]
}

async function main() {
  await ensureDb()

  console.log(`Fetching ${YAML_URL}`)
  const res = await fetch(YAML_URL, { signal: AbortSignal.timeout(30_000) })
  if (!res.ok) throw new Error(`Fetch failed: ${res.status}`)
  const text = await res.text()

  const legislators = yaml.load(text) as Legislator[]
  console.log(`Loaded ${legislators.length} current legislators`)

  let upserted = 0
  for (const leg of legislators) {
    const bioguide = leg.id?.bioguide
    if (!bioguide) continue

    const fullName =
      leg.name.official_full ??
      [leg.name.first, leg.name.last].filter(Boolean).join(" ") ??
      bioguide

    // Use the most recent term for current info
    const term = leg.terms[leg.terms.length - 1]
    const chamber = term.type === "rep" ? "house" : "senate"
    const party =
      term.party === "Democrat" ? "D"
      : term.party === "Republican" ? "R"
      : "I"

    await upsertMember({
      bioguideId: bioguide,
      name: fullName,
      party,
      state: term.state ?? null,
      district: term.district != null ? String(term.district) : null,
      chamber,
      photoUrl: `${PHOTO_BASE}/${bioguide}.jpg`,
      startDate: term.start ?? null,
      endDate: term.end ?? null,
    })
    upserted++
  }

  console.log(`Upserted ${upserted} members`)
  await pool.end()
}

main().catch((err) => {
  console.error("Fatal:", err instanceof Error ? err.message : err)
  process.exit(1)
})
