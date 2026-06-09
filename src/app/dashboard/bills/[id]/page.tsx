import { notFound } from "next/navigation"
import { auth } from "@/../auth"
import { getBillByIdForUser, getAmendmentsForBill, getBestDiffPair } from "@/lib/bills"
import { getNotesForUser } from "@/lib/notes"
import { getTopicsForBill } from "@/lib/topics"
import { ensureDb } from "@/lib/db"
import { getMemberByName } from "@/lib/members"
import { BillDetailClient } from "./BillDetailClient"

const VALID_TABS = new Set([
  "compare", "sections", "financial", "text", "amendments",
  "agency", "opportunities", "year-over-year", "companion", "lifecycle",
])
type TabName = "compare" | "sections" | "financial" | "text" | "amendments" | "agency" | "opportunities" | "year-over-year" | "companion" | "lifecycle"

export default async function BillDetailPage({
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
  const userId = session?.user?.id ?? ""

  const bill = userId ? await getBillByIdForUser(id, userId) : null
  if (!bill) notFound()

  const [allNotes, persistedTopics, amendments, sponsorMember, bestPair] = await Promise.all([
    userId ? getNotesForUser(userId) : Promise.resolve([]),
    userId ? getTopicsForBill(id, userId) : Promise.resolve([]),
    getAmendmentsForBill(id),
    bill.sponsor ? getMemberByName(bill.sponsor).catch(() => null) : Promise.resolve(null),
    (sp.base && sp.new) ? Promise.resolve(null) : getBestDiffPair(id, userId || null),
  ])
  const billNotes = allNotes.filter((n) => n.billId === id)
  bill.amendments = amendments

  const defaultTab: TabName | undefined = sp.tab && VALID_TABS.has(sp.tab) ? (sp.tab as TabName) : undefined
  const defaultBaseId = sp.base ?? bestPair?.fromId
  const defaultNewId = sp.new ?? bestPair?.toId

  return (
    <BillDetailClient
      bill={bill}
      initialNotes={billNotes}
      initialTopics={persistedTopics}
      sponsorParty={sponsorMember?.party ?? null}
      sponsorState={sponsorMember?.state ?? null}
      defaultTab={defaultTab}
      defaultBaseId={defaultBaseId}
      defaultNewId={defaultNewId}
      currentUserId={userId || null}
      defaultPairType={bestPair?.pairType ?? "xml-xml"}
    />
  )
}
