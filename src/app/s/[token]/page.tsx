import { notFound } from "next/navigation"
import { queryOne } from "@/lib/db"
import { ensureDb } from "@/lib/db"
import { getCatalogBillById } from "@/lib/bills"
import { BillDetailClient } from "@/app/dashboard/bills/[id]/BillDetailClient"

interface ShareRow {
  token: string
  bill_id: string
  from_version: string | null
  to_version: string | null
  view_type: string
}

export default async function SharePage({
  params,
}: {
  params: Promise<{ token: string }>
}) {
  await ensureDb()
  const { token } = await params

  const link = await queryOne<ShareRow>(
    "SELECT * FROM shareable_links WHERE token = ?",
    [token]
  )
  if (!link) notFound()

  // Shareable links are public-only: viewer = null means only public versions
  // are returned. Private upload versions are never surfaced via share tokens.
  // This is the conservative choice: share tokens cannot be used to access or
  // expose another user's private uploads.
  const bill = await getCatalogBillById(link.bill_id, null)
  if (!bill) notFound()

  return (
    <BillDetailClient
      bill={bill}
      isSubscribed={false}
      backHref="/bills"
      backLabel="Browse bills"
      defaultTab={link.view_type as "compare" | "sections" | "financial" | "text" | "amendments"}
      defaultBaseId={link.from_version ?? undefined}
      defaultNewId={link.to_version ?? undefined}
    />
  )
}
