import { query, execute } from "./db"

export interface RollCallVote {
  id: string
  billId: string | null
  congress: number
  chamber: string
  rollNumber: number
  session: number
  question: string | null
  result: string | null
  yea: number
  nay: number
  present: number
  notVoting: number
  voteDate: string | null
  sourceUrl: string | null
}

type RollCallRow = {
  id: string
  bill_id: string | null
  congress: number
  chamber: string
  roll_number: number
  session: number
  question: string | null
  result: string | null
  yea: number
  nay: number
  present: number
  not_voting: number
  vote_date: string | null
  source_url: string | null
}

function rowToVote(r: RollCallRow): RollCallVote {
  return {
    id: r.id,
    billId: r.bill_id,
    congress: r.congress,
    chamber: r.chamber,
    rollNumber: r.roll_number,
    session: r.session,
    question: r.question,
    result: r.result,
    yea: r.yea,
    nay: r.nay,
    present: r.present,
    notVoting: r.not_voting,
    voteDate: r.vote_date,
    sourceUrl: r.source_url,
  }
}

export async function upsertRollCall(data: {
  congress: number
  chamber: string
  rollNumber: number
  session: number
  question?: string | null
  result?: string | null
  yea?: number
  nay?: number
  present?: number
  notVoting?: number
  voteDate?: string | null
  sourceUrl?: string | null
}): Promise<string> {
  const id = crypto.randomUUID()
  await execute(
    `INSERT INTO roll_call_votes
       (id, congress, chamber, roll_number, session, question, result, yea, nay, present, not_voting, vote_date, source_url, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE
       question   = COALESCE(VALUES(question), question),
       result     = COALESCE(VALUES(result), result),
       yea        = VALUES(yea),
       nay        = VALUES(nay),
       present    = VALUES(present),
       not_voting = VALUES(not_voting),
       vote_date  = COALESCE(VALUES(vote_date), vote_date),
       source_url = COALESCE(VALUES(source_url), source_url)`,
    [
      id,
      data.congress,
      data.chamber,
      data.rollNumber,
      data.session,
      data.question ?? null,
      data.result ?? null,
      data.yea ?? 0,
      data.nay ?? 0,
      data.present ?? 0,
      data.notVoting ?? 0,
      data.voteDate ?? null,
      data.sourceUrl ?? null,
      Date.now(),
    ]
  )
  const row = await query<{ id: string }>(
    "SELECT id FROM roll_call_votes WHERE congress = ? AND chamber = ? AND session = ? AND roll_number = ?",
    [data.congress, data.chamber, data.session, data.rollNumber]
  )
  return row[0]?.id ?? id
}

export async function upsertMemberVote(data: {
  rollCallId: string
  bioguideId: string
  memberName?: string | null
  party?: string | null
  state?: string | null
  position: string
}): Promise<void> {
  const id = crypto.randomUUID()
  await execute(
    `INSERT INTO member_votes (id, roll_call_id, bioguide_id, member_name, party, state, position)
     VALUES (?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE position = VALUES(position), party = VALUES(party)`,
    [id, data.rollCallId, data.bioguideId, data.memberName ?? null, data.party ?? null, data.state ?? null, data.position]
  )
}

export async function getVotesForBill(billId: string): Promise<RollCallVote[]> {
  const rows = await query<RollCallRow>(
    "SELECT * FROM roll_call_votes WHERE bill_id = ? ORDER BY vote_date DESC, roll_number DESC",
    [billId]
  )
  return rows.map(rowToVote)
}

export async function matchVotesToBills(): Promise<number> {
  // Match votes to bills by looking for bill number patterns in question text
  const unmatched = await query<{ id: string; question: string | null; congress: number }>(
    "SELECT id, question, congress FROM roll_call_votes WHERE bill_id IS NULL AND question IS NOT NULL"
  )

  let matched = 0
  for (const vote of unmatched) {
    if (!vote.question) continue
    // Look for patterns like "H.R. 4366", "H.R.4366", "S. 123", "S.123"
    const m = vote.question.match(/\b([HS])\.?\s*R\.?\s*(\d+)\b/i)
    if (!m) continue

    const billType = m[1].toLowerCase() === "h" ? "hr" : "s"
    const billNumber = m[2]

    const bill = await query<{ id: string }>(
      "SELECT id FROM bills WHERE congress = ? AND bill_type = ? AND number = ?",
      [vote.congress, billType, billNumber]
    )
    if (bill.length > 0) {
      await execute("UPDATE roll_call_votes SET bill_id = ? WHERE id = ?", [bill[0].id, vote.id])
      matched++
    }
  }

  return matched
}
