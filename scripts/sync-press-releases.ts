#!/usr/bin/env tsx
/**
 * Press release RSS sync.
 *
 * Usage:
 *   docker compose run --rm web npm run sync:press-releases
 *   docker compose run --rm web npm run sync:press-releases -- --feed https://...
 *
 * Without --feed, syncs all feeds in PRESS_RELEASE_FEEDS env var (comma-separated)
 * or a small built-in demo set of committee feeds.
 */

import { ensureDb, pool } from "@/lib/db"
import { upsertPressRelease, matchReleasesToBills } from "@/lib/press-releases"
import { XMLParser } from "fast-xml-parser"

// Default committee feeds — extend via PRESS_RELEASE_FEEDS env var
const DEFAULT_FEEDS: { url: string; name: string }[] = [
  {
    url: "https://appropriations.house.gov/rss/",
    name: "House Appropriations Committee",
  },
  {
    url: "https://www.appropriations.senate.gov/rss/",
    name: "Senate Appropriations Committee",
  },
]

function parseArgs(argv: string[]): { feed: string | null } {
  const args = argv.slice(2)
  let feed: string | null = null
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--feed" && args[i + 1]) feed = args[i + 1]
  }
  return { feed }
}

async function fetchFeed(url: string): Promise<{ title: string; link: string; pubDate: string; description: string }[]> {
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) })
  if (!res.ok) throw new Error(`Feed fetch failed: ${res.status} ${url}`)
  const xml = await res.text()
  const parser = new XMLParser({ ignoreAttributes: false })
  const doc = parser.parse(xml)
  const items = doc?.rss?.channel?.item ?? doc?.feed?.entry ?? []
  const arr = Array.isArray(items) ? items : [items]
  return arr.map((item: Record<string, unknown>) => ({
    title: String(item.title ?? ""),
    link: String(item.link ?? item.id ?? ""),
    pubDate: String(item.pubDate ?? item.published ?? item.updated ?? ""),
    description: String(item.description ?? item.summary ?? item["content:encoded"] ?? ""),
  }))
}

async function main() {
  await ensureDb()
  const { feed } = parseArgs(process.argv)

  const feeds: { url: string; name: string }[] = feed
    ? [{ url: feed, name: "Custom Feed" }]
    : (process.env.PRESS_RELEASE_FEEDS ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((url) => ({ url, name: "Feed" }))
        .concat(DEFAULT_FEEDS)

  let total = 0
  for (const { url, name } of feeds) {
    try {
      const items = await fetchFeed(url)
      console.log(`[${name}] ${items.length} items`)
      for (const item of items) {
        const pubMs = item.pubDate ? new Date(item.pubDate).getTime() : Date.now()
        const excerpt = item.description
          .replace(/<[^>]+>/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 500)
        await upsertPressRelease({
          sourceUrl: item.link,
          feedUrl: url,
          sourceName: name,
          title: item.title,
          excerpt,
          publishedAt: isNaN(pubMs) ? Date.now() : pubMs,
        })
        total++
      }
    } catch (err) {
      console.error(`[${name}] Error: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  const matched = await matchReleasesToBills()
  console.log(`Synced ${total} items, matched ${matched} to bills`)
  await pool.end()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
