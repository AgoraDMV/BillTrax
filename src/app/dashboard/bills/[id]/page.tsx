import { notFound } from "next/navigation"
import { getBill } from "@/lib/mock-data"
import { BillDetailClient } from "./BillDetailClient"

export default async function BillDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const bill = getBill(id)
  if (!bill) notFound()
  return <BillDetailClient bill={bill} />
}
