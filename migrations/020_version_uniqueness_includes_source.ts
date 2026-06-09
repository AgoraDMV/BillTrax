import type { Knex } from "knex"

/**
 * γ.7.1 — Widen the uq_version unique constraint to include `source`.
 *
 * Before: UNIQUE (bill_id, version_code)
 * After:  UNIQUE (bill_id, version_code, source)
 *
 * This allows two renderings of the same logical version to coexist — the
 * authoritative XML row (source='congress'/'govinfo') and its govinfo PDF twin
 * (source='govinfo-pdf') — without conflicting on the uniqueness key.
 *
 * upload versions use versionCode = 'upload-<ts>' so they were never at risk;
 * this change only affects rows with a real version_code slug (ih, es, enr…).
 */
export async function up(knex: Knex): Promise<void> {
  // Check whether the index already includes source (idempotent)
  const [indexes] = await knex.raw(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'bill_versions'
       AND INDEX_NAME = 'uq_version'
     ORDER BY SEQ_IN_INDEX`
  )
  const cols = (indexes as { COLUMN_NAME: string }[]).map((r) => r.COLUMN_NAME)
  if (cols.includes("source")) {
    // Already widened — nothing to do
    return
  }

  // We must add the new index before dropping the old one, because the old
  // index covers bill_id which supports the bill_versions_ibfk_1 FK.
  // MySQL will refuse to drop an index that is the sole supporter of a FK.
  // Adding the new (wider) index first gives MySQL an alternative support path.
  await knex.raw(
    `ALTER TABLE bill_versions
       ADD UNIQUE KEY uq_version_new (bill_id, version_code, source),
       DROP INDEX uq_version`
  )
  await knex.raw(`ALTER TABLE bill_versions RENAME INDEX uq_version_new TO uq_version`)
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(
    `ALTER TABLE bill_versions
       ADD UNIQUE KEY uq_version_old (bill_id, version_code),
       DROP INDEX uq_version`
  )
  await knex.raw(`ALTER TABLE bill_versions RENAME INDEX uq_version_old TO uq_version`)
}
