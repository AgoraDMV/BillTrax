import { z } from "zod"
import { query, execute } from "./db"
import { getModel, generateObject } from "./ai"

export type ClassificationLabel = "funding_opportunity" | "directive" | "deadline" | "restriction" | "other"

export interface ClassificationRow {
  id: string
  section_id: string
  label: string
  confidence: number
  created_at: number
}

export type SectionClassification = {
  sectionId: string
  label: ClassificationLabel
  confidence: number
}

const ClassifySchema = z.object({
  classifications: z.array(
    z.object({
      sectionId: z.string(),
      label: z.enum(["funding_opportunity", "directive", "deadline", "restriction", "other"]),
      confidence: z.number().min(0).max(1),
    })
  ),
})

export async function getClassificationsForVersion(
  versionId: string
): Promise<SectionClassification[]> {
  const rows = await query<ClassificationRow>(
    `SELECT sc.* FROM section_classifications sc
     JOIN bill_sections bs ON bs.id = sc.section_id
     WHERE bs.version_id = ?`,
    [versionId]
  )
  return rows.map((r) => ({
    sectionId: r.section_id,
    label: r.label as ClassificationLabel,
    confidence: r.confidence,
  }))
}

export async function classifyVersion(versionId: string): Promise<SectionClassification[]> {
  type SectionRef = { id: string; heading: string | null; body: string }
  const sections = await query<SectionRef>(
    "SELECT id, heading, body FROM bill_sections WHERE version_id = ? ORDER BY seq ASC",
    [versionId]
  )
  if (sections.length === 0) return []

  // Clear existing classifications for this version
  await execute(
    `DELETE sc FROM section_classifications sc
     JOIN bill_sections bs ON bs.id = sc.section_id
     WHERE bs.version_id = ?`,
    [versionId]
  )

  // Batch into chunks of 30 sections to stay within context limits
  const BATCH = 30
  const results: SectionClassification[] = []

  for (let i = 0; i < sections.length; i += BATCH) {
    const batch = sections.slice(i, i + BATCH)
    const sectionsText = batch
      .map(
        (s) =>
          `[${s.id}] ${s.heading ?? "(no heading)"}\n${s.body.slice(0, 500)}`
      )
      .join("\n\n---\n\n")

    const { object } = await generateObject({
      model: getModel(),
      schema: ClassifySchema,
      prompt: `Classify each of the following bill sections. For each section, assign one label:
- funding_opportunity: allocates funds, makes appropriations, authorizes spending
- directive: mandates an action or behavior by an agency or entity
- deadline: sets a due date, reporting requirement, or time limit
- restriction: prohibits or limits an action
- other: doesn't fit the above

Return a JSON array with sectionId, label, and confidence (0–1).

Sections:
${sectionsText}`,
    })

    for (const c of object.classifications) {
      await execute(
        `INSERT INTO section_classifications (id, section_id, label, confidence, created_at)
         VALUES (?,?,?,?,?)
         ON DUPLICATE KEY UPDATE label=VALUES(label), confidence=VALUES(confidence)`,
        [crypto.randomUUID(), c.sectionId, c.label, c.confidence, Date.now()]
      )
      results.push(c)
    }
  }

  return results
}
