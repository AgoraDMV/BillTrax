import { notFound } from "next/navigation"
import { getCatalogBillById } from "@/lib/bills"
import { ensureDb } from "@/lib/db"
import { BillDetailClient } from "@/app/dashboard/bills/[id]/BillDetailClient"

export default async function PublicComparePage({
  params,
}: {
  params: Promise<{ id: string; fromCode: string; toCode: string }>
}) {
  await ensureDb()
  const { id, fromCode, toCode } = await params
  const bill = await getCatalogBillById(id)
  if (!bill) notFound()

  // Set version selection based on URL codes (isBase / isNew derived from URL)
  // BillDetailClient picks the base/new from the versions array —
  // we mark them here so the compare tab pre-selects them.
  const versions = bill.versions.map((v) => ({
    ...v,
    isBase: v.id === fromCode || v.label.toLowerCase().replace(/\s+/g, "-") === fromCode,
    isNew: v.id === toCode || v.label.toLowerCase().replace(/\s+/g, "-") === toCode,
  }))

  return (
    <BillDetailClient
      bill={{ ...bill, versions }}
      isSubscribed={false}
      backHref={`/bills/${id}`}
      backLabel="Back to bill"
    />
  )
}
