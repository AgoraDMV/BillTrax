import type { Knex } from "knex"

// version_code values are slugs of human-readable Congress.gov type names,
// e.g. "Engrossed Amendment Senate" → "engrossed-amendment-senate".
// Mirrors src/lib/version-kind.ts — inlined here to avoid importing app code.

const PROCEDURAL_AMENDMENTS = [
  "engrossed-amendment-senate",
  "engrossed-amendment-house",
  "amendment-senate",
  "amendment-house",
  "amendment-engrossed-senate",
  "amendment-engrossed-house",
  "amendment-senate-house",
  "additional-sponsors-house",
  "failed-amendment-senate",
  "failed-amendment-house",
]

const PROCEDURAL_SUMMARY = [
  "statement-of-substance",
  "held-at-desk-senate",
  "held-at-desk-house",
  "previously-passed-senate",
]

const FULL_TEXT = [
  "introduced-in-house",
  "introduced-in-senate",
  "engrossed-in-house",
  "engrossed-in-senate",
  "engrossed-in-house-substitute",
  "enrolled-bill",
  "public-law",
  "referred-in-house",
  "referred-in-senate",
  "referred-to-committee",
  "reported-in-house",
  "reported-to-senate",
  "reported-by-committee",
  "placed-on-calendar-senate",
  "placed-on-calendar-house",
  "passed-as-proposed",
  "passed-as-voted",
  "considered-and-passed-house",
  "considered-and-passed-senate",
  "committee-discharge-house",
  "committee-discharge-senate",
  "failed-in-house",
  "failed-in-senate",
  "reference-change-senate",
  "reference-change-house",
  "returned-to-the-house-by-unanimous-consent",
  "returned-to-the-senate-by-unanimous-consent",
  "original-in-senate",
  "original-in-house",
  "agreed-to-senate",
  "agreed-to-house",
]

const ph = (arr: string[]) => arr.map(() => "?").join(",")

export async function up(knex: Knex): Promise<void> {
  // Add column (idempotent: check first)
  const cols = await knex.raw(`SHOW COLUMNS FROM bill_versions LIKE 'kind'`)
  if (cols[0].length === 0) {
    await knex.raw(`ALTER TABLE bill_versions ADD COLUMN kind VARCHAR(32) NULL`)
    await knex.raw(`ALTER TABLE bill_versions ADD INDEX idx_bv_kind (kind)`)
  }

  // Backfill — reset all first so re-runs are idempotent
  await knex.raw(`UPDATE bill_versions SET kind = NULL`)

  await knex.raw(
    `UPDATE bill_versions SET kind = 'procedural_amendments' WHERE version_code IN (${ph(PROCEDURAL_AMENDMENTS)})`,
    PROCEDURAL_AMENDMENTS
  )
  await knex.raw(
    `UPDATE bill_versions SET kind = 'procedural_summary' WHERE version_code IN (${ph(PROCEDURAL_SUMMARY)})`,
    PROCEDURAL_SUMMARY
  )
  await knex.raw(
    `UPDATE bill_versions SET kind = 'full_text' WHERE version_code IN (${ph(FULL_TEXT)})`,
    FULL_TEXT
  )
  // Size-heuristic override: full_text rows with < 10 KB body text → kind_uncertain
  await knex.raw(
    `UPDATE bill_versions SET kind = 'kind_uncertain'
     WHERE kind = 'full_text' AND LENGTH(COALESCE(text, '')) < 10000`
  )
  // Heuristic catch-all: any remaining NULL slug containing "amendment" → procedural_amendments
  await knex.raw(
    `UPDATE bill_versions SET kind = 'procedural_amendments'
     WHERE kind IS NULL AND version_code LIKE '%amendment%'`
  )
  // Everything else NULL → unknown
  await knex.raw(`UPDATE bill_versions SET kind = 'unknown' WHERE kind IS NULL`)
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`ALTER TABLE bill_versions DROP INDEX idx_bv_kind`)
  await knex.raw(`ALTER TABLE bill_versions DROP COLUMN kind`)
}
