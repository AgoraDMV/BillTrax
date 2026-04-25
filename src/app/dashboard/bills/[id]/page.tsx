import { notFound } from "next/navigation"
import { auth } from "@/../auth"
import { getBillByIdForUser } from "@/lib/bills"
import { getBill } from "@/lib/mock-data"
import { BillDetailClient } from "./BillDetailClient"

export default async function BillDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const session = await auth()
  const userId = session?.user?.id ?? ""

  // Try DB first, fall back to mock data for demo bills
  const bill = (userId ? getBillByIdForUser(id, userId) : null) ?? getBill(id)
  if (!bill) notFound()

  return <BillDetailClient bill={bill} />
}
