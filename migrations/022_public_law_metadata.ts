import type { Knex } from "knex"

/**
 * Phase O.2 — Add Public Law metadata columns to the `bills` table.
 *
 * §1b posture: PL is metadata + a link. ENR is the canonical content.
 * These columns let us surface "ENACTED — Public Law 118-31" on the bill detail
 * page and filter the catalog by enacted status — without parsing PL content.
 *
 * Columns:
 *   public_law_number      e.g. "118-31"   (Congress-number dash law-number)
 *   statutes_at_large_cite e.g. "137 Stat. 136"
 *   signed_date            DATE — the day the President signed
 */
export async function up(knex: Knex): Promise<void> {
  // Check whether the column already exists (idempotent)
  const [cols] = await knex.raw(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'bills'
       AND COLUMN_NAME = 'public_law_number'`
  )
  if ((cols as unknown[]).length > 0) return

  await knex.raw(`
    ALTER TABLE bills
      ADD COLUMN public_law_number VARCHAR(32) NULL,
      ADD COLUMN statutes_at_large_cite VARCHAR(64) NULL,
      ADD COLUMN signed_date DATE NULL,
      ADD INDEX idx_public_law_number (public_law_number)
  `)
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`
    ALTER TABLE bills
      DROP INDEX idx_public_law_number,
      DROP COLUMN signed_date,
      DROP COLUMN statutes_at_large_cite,
      DROP COLUMN public_law_number
  `)
}
