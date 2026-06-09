import type { Knex } from "knex"

/**
 * T1.4 — Widen bills.status to VARCHAR(500).
 *
 * The existing VARCHAR(100) truncates long congressional action text seen on
 * NDAA-class bills (e.g. "Presented to the President…" with appended committee
 * and calendar info). Widening to 500 gives headroom for the longest real-world
 * values observed without going to LONGTEXT.
 *
 * The restage pass that follows this migration will re-fetch metadata for
 * bills that previously failed to update due to truncation.
 */
export async function up(knex: Knex): Promise<void> {
  // Check current column length to make this idempotent
  const [cols] = await knex.raw(
    `SELECT CHARACTER_MAXIMUM_LENGTH FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'bills'
       AND COLUMN_NAME = 'status'`
  )
  const currentLen = (cols as { CHARACTER_MAXIMUM_LENGTH: number }[])[0]?.CHARACTER_MAXIMUM_LENGTH ?? 0
  if (currentLen >= 500) return

  await knex.raw(`ALTER TABLE bills MODIFY COLUMN status VARCHAR(500) NULL`)
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`ALTER TABLE bills MODIFY COLUMN status VARCHAR(100) NULL`)
}
