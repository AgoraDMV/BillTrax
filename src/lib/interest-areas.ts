import { query, queryOne, execute } from "./db"

export interface InterestAreaRow {
  id: string
  user_id: string
  name: string
  keywords: string
  created_at: number
}

export type InterestArea = {
  id: string
  name: string
  keywords: string[]
}

function rowToArea(r: InterestAreaRow): InterestArea {
  let keywords: string[] = []
  try { keywords = JSON.parse(r.keywords) } catch { keywords = [] }
  return { id: r.id, name: r.name, keywords }
}

export async function getInterestAreasForUser(userId: string): Promise<InterestArea[]> {
  const rows = await query<InterestAreaRow>(
    "SELECT * FROM user_interest_areas WHERE user_id = ? ORDER BY created_at ASC",
    [userId]
  )
  return rows.map(rowToArea)
}

export async function createInterestArea(data: {
  userId: string
  name: string
  keywords: string[]
}): Promise<InterestArea> {
  const id = crypto.randomUUID()
  await execute(
    "INSERT INTO user_interest_areas (id, user_id, name, keywords, created_at) VALUES (?,?,?,?,?)",
    [id, data.userId, data.name, JSON.stringify(data.keywords), Date.now()]
  )
  return { id, name: data.name, keywords: data.keywords }
}

export async function updateInterestArea(
  id: string,
  userId: string,
  data: { name?: string; keywords?: string[] }
): Promise<boolean> {
  if (data.name !== undefined) {
    await execute(
      "UPDATE user_interest_areas SET name = ? WHERE id = ? AND user_id = ?",
      [data.name, id, userId]
    )
  }
  if (data.keywords !== undefined) {
    await execute(
      "UPDATE user_interest_areas SET keywords = ? WHERE id = ? AND user_id = ?",
      [JSON.stringify(data.keywords), id, userId]
    )
  }
  return true
}

export async function deleteInterestArea(id: string, userId: string): Promise<boolean> {
  const result = await execute(
    "DELETE FROM user_interest_areas WHERE id = ? AND user_id = ?",
    [id, userId]
  )
  return result.affectedRows > 0
}

export async function getInterestAreaById(
  id: string,
  userId: string
): Promise<InterestArea | null> {
  const row = await queryOne<InterestAreaRow>(
    "SELECT * FROM user_interest_areas WHERE id = ? AND user_id = ?",
    [id, userId]
  )
  return row ? rowToArea(row) : null
}

export async function findMatchingSections(
  userId: string,
  limit = 20
): Promise<
  {
    sectionId: string
    heading: string | null
    excerpt: string
    billId: string
    billNumber: string
    areaName: string
    versionId: string
  }[]
> {
  const areas = await getInterestAreasForUser(userId)
  if (areas.length === 0) return []

  const results: {
    sectionId: string
    heading: string | null
    excerpt: string
    billId: string
    billNumber: string
    areaName: string
    versionId: string
  }[] = []

  for (const area of areas) {
    if (area.keywords.length === 0) continue
    const searchTerms = area.keywords.join(" ")
    type Row = {
      id: string; heading: string | null; body: string
      version_id: string; bill_id: string; number: string
    }
    const rows = await query<Row>(
      `SELECT bs.id, bs.heading, bs.body, bs.version_id,
              b.id as bill_id, b.number
       FROM bill_sections bs
       JOIN bill_versions bv ON bv.id = bs.version_id
       JOIN bills b ON b.id = bv.bill_id
       WHERE MATCH(bs.body) AGAINST(? IN BOOLEAN MODE)
       LIMIT ?`,
      [searchTerms, limit]
    )
    for (const r of rows) {
      results.push({
        sectionId: r.id,
        heading: r.heading,
        excerpt: r.body.slice(0, 200),
        billId: r.bill_id,
        billNumber: r.number,
        areaName: area.name,
        versionId: r.version_id,
      })
    }
  }

  return results.slice(0, limit)
}
