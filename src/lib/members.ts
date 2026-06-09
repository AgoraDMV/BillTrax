import { query, execute } from "./db"

export interface Member {
  bioguideId: string
  name: string
  party: string | null
  state: string | null
  district: string | null
  chamber: string | null
  photoUrl: string | null
  startDate: string | null
  endDate: string | null
}

type MemberRow = {
  bioguide_id: string
  name: string
  party: string | null
  state: string | null
  district: string | null
  chamber: string | null
  photo_url: string | null
  start_date: string | null
  end_date: string | null
}

function rowToMember(r: MemberRow): Member {
  return {
    bioguideId: r.bioguide_id,
    name: r.name,
    party: r.party,
    state: r.state,
    district: r.district,
    chamber: r.chamber,
    photoUrl: r.photo_url,
    startDate: r.start_date,
    endDate: r.end_date,
  }
}

export async function upsertMember(data: Member): Promise<void> {
  await execute(
    `INSERT INTO members (bioguide_id, name, party, state, district, chamber, photo_url, start_date, end_date, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE
       name       = VALUES(name),
       party      = VALUES(party),
       state      = VALUES(state),
       district   = VALUES(district),
       chamber    = VALUES(chamber),
       photo_url  = VALUES(photo_url),
       start_date = VALUES(start_date),
       end_date   = VALUES(end_date),
       updated_at = VALUES(updated_at)`,
    [
      data.bioguideId,
      data.name,
      data.party ?? null,
      data.state ?? null,
      data.district ?? null,
      data.chamber ?? null,
      data.photoUrl ?? null,
      data.startDate ?? null,
      data.endDate ?? null,
      Date.now(),
    ]
  )
}

export async function getMemberByBioguide(bioguideId: string): Promise<Member | null> {
  const rows = await query<MemberRow>("SELECT * FROM members WHERE bioguide_id = ?", [bioguideId])
  return rows[0] ? rowToMember(rows[0]) : null
}

export async function getMemberByName(name: string): Promise<Member | null> {
  if (!name) return null
  // Try exact match first, then last-name-only match
  const rows = await query<MemberRow>(
    "SELECT * FROM members WHERE LOWER(name) = LOWER(?) LIMIT 1",
    [name]
  )
  if (rows[0]) return rowToMember(rows[0])

  // Try matching just the last word (last name) for plain sponsor strings like "Rep. Smith"
  const lastName = name.replace(/^(Rep|Sen|Representative|Senator)\.?\s*/i, "").trim().split(/\s+/).pop() ?? ""
  if (lastName.length < 3) return null

  const byLast = await query<MemberRow>(
    "SELECT * FROM members WHERE name LIKE ? AND end_date IS NULL LIMIT 1",
    [`%${lastName}`]
  )
  return byLast[0] ? rowToMember(byLast[0]) : null
}
