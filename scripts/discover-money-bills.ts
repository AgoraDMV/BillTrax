/**
 * Money-bill discovery via committee referrals.
 *
 * Crawls bills referred to Appropriations, Budget, and Armed Services
 * committees in both chambers for a given congress, classifies each via
 * `classifyMoneyBill`, and ingests classified bills using the existing
 * `ingestBill` pipeline.
 *
 * Triggered by `ingest.ts` when `--discover-money-bills` is set.
 */

import { fetchCommitteeBills, fetchBillMetadata } from "@/lib/congress-api"
import {
  classifyMoneyBill,
  MANUAL_OVERRIDES,
  type MoneyBillKind,
} from "@/lib/money-bills"

type DiscoverySource = "appropriations" | "budget" | "armed_services"

interface DiscoveredBill {
  congress: number
  billType: string
  billNumber: string
  sources: Set<DiscoverySource>
}

const COMMITTEES: { chamber: "house" | "senate"; code: string; source: DiscoverySource }[] = [
  { chamber: "house",  code: "hsap00", source: "appropriations" },
  { chamber: "senate", code: "ssap00", source: "appropriations" },
  { chamber: "house",  code: "hsbu00", source: "budget" },
  { chamber: "senate", code: "ssbu00", source: "budget" },
  { chamber: "house",  code: "hsas00", source: "armed_services" },
  { chamber: "senate", code: "ssas00", source: "armed_services" },
]

async function discoverBills(congress: number): Promise<DiscoveredBill[]> {
  const map = new Map<string, DiscoveredBill>()

  for (const c of COMMITTEES) {
    try {
      const refs = await fetchCommitteeBills(c.chamber, c.code, congress)
      console.log(`  discovered ${refs.length} bills from ${c.chamber}/${c.code} (${c.source})`)
      for (const r of refs) {
        const key = `${r.congress}-${r.billType}-${r.billNumber}`
        const existing = map.get(key)
        if (existing) {
          existing.sources.add(c.source)
        } else {
          map.set(key, {
            congress: r.congress,
            billType: r.billType,
            billNumber: r.billNumber,
            sources: new Set([c.source]),
          })
        }
      }
    } catch (err) {
      console.warn(
        `  discovery failed ${c.chamber}/${c.code}: ${err instanceof Error ? err.message : String(err)}`
      )
    }
  }

  return Array.from(map.values())
}

interface ClassifiedDiscovery {
  congress: number
  billType: string
  billNumber: string
  sources: Set<DiscoverySource>
  kind: MoneyBillKind | null
  subcommittee: string | null
  fiscalYear: string | null
  reasonCodes: string[]
  title: string
}

async function classifyDiscovered(
  bills: DiscoveredBill[],
): Promise<ClassifiedDiscovery[]> {
  const out: ClassifiedDiscovery[] = []
  for (const b of bills) {
    try {
      const metadata = await fetchBillMetadata(b.congress, b.billType, b.billNumber)
      const c = classifyMoneyBill({
        metadata,
        fromAppropriationsCommittee: b.sources.has("appropriations"),
        fromBudgetCommittee: b.sources.has("budget"),
        fromArmedServicesCommittee: b.sources.has("armed_services"),
      })
      out.push({
        congress: b.congress,
        billType: b.billType,
        billNumber: b.billNumber,
        sources: b.sources,
        kind: c.kind,
        subcommittee: c.subcommittee,
        fiscalYear: c.fiscalYear,
        reasonCodes: c.reasonCodes,
        title: metadata.title,
      })
    } catch (err) {
      console.warn(
        `  metadata fetch failed ${b.billType}-${b.billNumber}: ${err instanceof Error ? err.message : String(err)}`
      )
    }
  }
  return out
}

export interface DiscoveryOptions {
  dryRun: boolean
  yes: boolean
  noSummaries: boolean
  onlyKinds: string[] | null
  /** ingestBill function injected to avoid circular import */
  ingestBill: (
    congress: number,
    billType: string,
    billNumber: string,
    opts?: {
      fromAppropriationsCommittee?: boolean
      fromBudgetCommittee?: boolean
      fromArmedServicesCommittee?: boolean
      skipSummary?: boolean
    }
  ) => Promise<void>
}

export async function discoverAndIngestMoneyBills(
  congress: number,
  options: DiscoveryOptions,
): Promise<void> {
  console.log(`Discovering money bills for congress ${congress}...`)
  const discovered = await discoverBills(congress)
  console.log(`Total unique bills discovered across committees: ${discovered.length}`)

  // Apply manual overrides — include any override bills not already discovered
  for (const key of Object.keys(MANUAL_OVERRIDES)) {
    const [c, t, n] = key.split("-")
    const congressNum = parseInt(c)
    if (congressNum !== congress) continue
    if (!discovered.find((d) => d.congress === congressNum && d.billType === t && d.billNumber === n)) {
      discovered.push({
        congress: congressNum,
        billType: t,
        billNumber: n,
        sources: new Set<DiscoverySource>(),
      })
      console.log(`  + manual override ${t}-${n}`)
    }
  }

  console.log("\nClassifying...")
  const classified = await classifyDiscovered(discovered)

  let moneyBills = classified.filter((c) => c.kind !== null)
  const skipped = classified.filter((c) => c.kind === null)

  // --only filter: restrict to specific kinds (comma-separated, e.g. "regular_appropriations,continuing_resolution")
  if (options.onlyKinds && options.onlyKinds.length > 0) {
    const before = moneyBills.length
    moneyBills = moneyBills.filter((c) => options.onlyKinds!.includes(c.kind as string))
    console.log(`\n--only filter: ${moneyBills.length} kept / ${before - moneyBills.length} excluded`)
  }

  console.log(`\nClassification results: ${moneyBills.length} money bills / ${skipped.length} skipped`)

  // Group by kind for the summary
  const byKind: Record<string, ClassifiedDiscovery[]> = {}
  for (const b of moneyBills) {
    const k = b.kind ?? "null"
    if (!byKind[k]) byKind[k] = []
    byKind[k].push(b)
  }

  console.log("\nMoney bills by kind:")
  for (const [kind, bills] of Object.entries(byKind)) {
    console.log(`  ${kind}: ${bills.length}`)
    for (const b of bills.slice(0, 10)) {
      const sub = b.subcommittee ? ` (${b.subcommittee})` : ""
      console.log(`    ${b.billType}-${b.billNumber}${sub} — ${b.title.slice(0, 80)}`)
    }
    if (bills.length > 10) console.log(`    … and ${bills.length - 10} more`)
  }

  if (options.dryRun) {
    console.log("\nDry run — no ingest performed.")
    return
  }

  if (!options.yes) {
    console.log(
      `\nReady to ingest ${moneyBills.length} bills. This will hit Congress.gov${
        options.noSummaries ? " (AI summaries disabled by --no-summaries)" : " + the AI provider"
      }.`
    )
    if (!options.noSummaries) {
      console.log(`Estimated AI cost: ~$${(moneyBills.length * 0.4).toFixed(2)} at Sonnet 4.6 rates.`)
    } else {
      console.log("Estimated AI cost: $0 (no summaries)")
    }
    console.log("Re-run with --yes to proceed.")
    return
  }

  console.log(`\nIngesting ${moneyBills.length} bills${options.noSummaries ? " (no summaries)" : ""}...`)
  let ok = 0
  let failed = 0
  for (const b of moneyBills) {
    try {
      await options.ingestBill(b.congress, b.billType, b.billNumber, {
        fromAppropriationsCommittee: b.sources.has("appropriations"),
        fromBudgetCommittee: b.sources.has("budget"),
        fromArmedServicesCommittee: b.sources.has("armed_services"),
        skipSummary: options.noSummaries,
      })
      console.log(`[ok] ${b.billType}-${b.billNumber} → ${b.kind}${b.subcommittee ? ` / ${b.subcommittee}` : ""}`)
      ok++
    } catch (err) {
      console.error(`[fail] ${b.billType}-${b.billNumber}: ${err instanceof Error ? err.message : String(err)}`)
      failed++
    }
  }

  console.log(`\nDone. ok=${ok} failed=${failed}`)
}
