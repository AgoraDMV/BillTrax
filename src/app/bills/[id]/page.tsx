import { Suspense } from "react"
import { notFound } from "next/navigation"
import { auth } from "@/../auth"
import { getCatalogBillById, getSubscriptionForUser, getAmendmentsForBill, getBestDiffPair } from "@/lib/bills"
import { ensureDb } from "@/lib/db"
import { BillDetailClient } from "@/app/dashboard/bills/[id]/BillDetailClient"
import { getBillSummary } from "@/lib/bill-summaries"
import { BillSummaryCard } from "@/components/bill-summary-card"

const VALID_TABS = new Set([
  "compare", "sections", "financial", "text", "amendments",
  "agency", "opportunities", "year-over-year", "companion", "lifecycle",
])
type TabName = "compare" | "sections" | "financial" | "text" | "amendments" | "agency" | "opportunities" | "year-over-year" | "companion" | "lifecycle"

async function BillSummaryCardAsync({ billId }: { billId: string }) {
  const summary = await getBillSummary(billId)
  return <BillSummaryCard summary={summary} />
}

function BillSummarySkeleton() {
  return (
    <div className="mb-6 animate-pulse rounded-xl border border-border/60 bg-card/40 p-6">
      <div className="mb-3 h-5 w-40 rounded bg-muted" />
      <div className="space-y-2">
        <div className="h-3 w-full rounded bg-muted" />
        <div className="h-3 w-11/12 rounded bg-muted" />
        <div className="h-3 w-3/4 rounded bg-muted" />
      </div>
    </div>
  )
}

export default async function PublicBillDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ tab?: string; base?: string; new?: string }>
}) {
  await ensureDb()
  const { id } = await params
  const sp = await searchParams
  const session = await auth()
  const userId = session?.user?.id ?? null
  // Pass viewerUserId so the bill's own uploads are visible to the owner
  // while staying hidden from other visitors (privacy boundary).
  // includeRenderingVariants=true so govinfo-pdf version IDs returned by
  // getBestDiffPair are findable in bill.versions for source/kind lookups.
  const bill = await getCatalogBillById(id, userId, true)
  if (!bill) notFound()

  const [subscription, amendments, bestPair] = await Promise.all([
    userId ? getSubscriptionForUser(userId, id) : Promise.resolve(null),
    getAmendmentsForBill(id),
    (sp.base && sp.new) ? Promise.resolve(null) : getBestDiffPair(id, userId),
  ])
  bill.amendments = amendments
  const isSubscribed = !!subscription

  const defaultTab: TabName | undefined = sp.tab && VALID_TABS.has(sp.tab) ? (sp.tab as TabName) : undefined
  const defaultBaseId = sp.base ?? bestPair?.fromId
  const defaultNewId = sp.new ?? bestPair?.toId

  return (
    <>
      <Suspense fallback={<BillSummarySkeleton />}>
        <BillSummaryCardAsync billId={id} />
      </Suspense>
      <BillDetailClient
        bill={bill}
        isSubscribed={isSubscribed}
        backHref="/bills"
        backLabel="Browse bills"
        defaultTab={defaultTab}
        defaultBaseId={defaultBaseId}
        defaultNewId={defaultNewId}
        defaultPairType={bestPair?.pairType ?? "xml-xml"}
      />
    </>
  )
}
