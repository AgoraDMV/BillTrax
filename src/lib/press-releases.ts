import { XMLParser } from "fast-xml-parser"
import { query, execute } from "./db"

const DEFAULT_FEEDS = [
  {
    url: "https://appropriations.house.gov/news/press-releases.rss",
    name: "House Appropriations Committee",
  },
  {
    url: "https://www.appropriations.senate.gov/news/press-releases.rss",
    name: "Senate Appropriations Committee",
  },
]

export interface PressReleaseRow {
  id: string
  bill_id: string | null
  source_url: string
  feed_url: string
  source_name: string
  title: string
  excerpt: string
  published_at: number
  created_at: number
}

export type PressRelease = {
  id: string
  billId?: string
  sourceUrl: string
  feedUrl: string
  sourceName: string
  title: string
  excerpt: string
  publishedAt: string
}

function rowToRelease(r: PressReleaseRow): PressRelease {
  return {
    id: r.id,
    billId: r.bill_id ?? undefined,
    sourceUrl: r.source_url,
    feedUrl: r.feed_url,
    sourceName: r.source_name,
    title: r.title,
    excerpt: r.excerpt,
    publishedAt: new Date(r.published_at).toISOString().slice(0, 10),
  }
}

export async function getPressReleasesForBill(billId: string): Promise<PressRelease[]> {
  const rows = await query<PressReleaseRow>(
    "SELECT * FROM press_releases WHERE bill_id = ? ORDER BY published_at DESC LIMIT 20",
    [billId]
  )
  return rows.map(rowToRelease)
}

export async function upsertPressRelease(data: {
  sourceUrl: string
  feedUrl: string
  sourceName: string
  title: string
  excerpt: string
  publishedAt: number
  billId?: string
}): Promise<void> {
  const id = crypto.randomUUID()
  await execute(
    `INSERT INTO press_releases (id, bill_id, source_url, feed_url, source_name, title, excerpt, published_at, created_at)
     VALUES (?,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE title=VALUES(title), excerpt=VALUES(excerpt), bill_id=COALESCE(VALUES(bill_id), bill_id)`,
    [
      id,
      data.billId ?? null,
      data.sourceUrl,
      data.feedUrl,
      data.sourceName,
      data.title,
      data.excerpt,
      data.publishedAt,
      Date.now(),
    ]
  )
}

export async function pollFeeds(): Promise<{ ingested: number; matched: number }> {
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_" })

  const envFeeds = process.env.PRESS_RELEASE_FEEDS
  const feeds = envFeeds
    ? envFeeds.split(",").map((u) => ({ url: u.trim(), name: new URL(u.trim()).hostname }))
    : DEFAULT_FEEDS

  let ingested = 0
  for (const feed of feeds) {
    try {
      const res = await fetch(feed.url, { signal: AbortSignal.timeout(10_000) })
      if (!res.ok) continue
      const xml = await res.text()
      const parsed = parser.parse(xml)
      const items: unknown[] = parsed?.rss?.channel?.item ?? parsed?.feed?.entry ?? []
      for (const raw of items) {
        const item = raw as Record<string, unknown>
        const link = (item.link ?? item.guid ?? "") as string
        const title = (item.title ?? "") as string
        const desc = (item.description ?? item.summary ?? item.content ?? "") as string
        const pubDate = item.pubDate ?? item.published ?? item.updated ?? ""
        const publishedAt = pubDate ? new Date(String(pubDate)).getTime() : Date.now()
        if (!link || !title) continue
        const excerpt = String(desc).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 500)
        await upsertPressRelease({
          sourceUrl: String(link),
          feedUrl: feed.url,
          sourceName: feed.name,
          title: String(title).slice(0, 500),
          excerpt,
          publishedAt: isNaN(publishedAt) ? Date.now() : publishedAt,
        })
        ingested++
      }
    } catch {
      // silently skip unavailable feeds
    }
  }

  const matched = await matchReleasesToBills()
  return { ingested, matched }
}

export async function matchReleasesToBills(): Promise<number> {
  const unmatched = await query<PressReleaseRow>(
    "SELECT * FROM press_releases WHERE bill_id IS NULL LIMIT 500"
  )
  if (unmatched.length === 0) return 0

  type BillRef = { id: string; number: string; congress: number; bill_type: string }
  const bills = await query<BillRef>(
    "SELECT id, number, congress, bill_type FROM bills ORDER BY created_at DESC LIMIT 1000"
  )

  let matched = 0
  for (const release of unmatched) {
    const text = `${release.title} ${release.excerpt}`.toUpperCase()
    for (const bill of bills) {
      const pattern = new RegExp(
        `H\\.?R\\.?\\s*${bill.number.replace(/\D/g, "")}|S\\.?\\s*${bill.number.replace(/\D/g, "")}\\b|${bill.number.toUpperCase()}`,
        "i"
      )
      if (pattern.test(text)) {
        await execute(
          "UPDATE press_releases SET bill_id = ? WHERE id = ? AND bill_id IS NULL",
          [bill.id, release.id]
        )
        matched++
        break
      }
    }
  }
  return matched
}
