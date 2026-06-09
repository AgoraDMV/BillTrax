import type { Knex } from "knex"

export async function up(knex: Knex): Promise<void> {
  const cols = await knex.raw(`SHOW COLUMNS FROM bill_versions LIKE 'uploaded_by_user_id'`)
  if (cols[0].length === 0) {
    await knex.raw(`ALTER TABLE bill_versions
      ADD COLUMN uploaded_by_user_id VARCHAR(64) NULL,
      ADD COLUMN aligned_to_congress_bill_id VARCHAR(64) NULL,
      ADD INDEX idx_uploaded_by (uploaded_by_user_id),
      ADD INDEX idx_aligned_to (aligned_to_congress_bill_id)`)
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`ALTER TABLE bill_versions
    DROP INDEX idx_aligned_to,
    DROP INDEX idx_uploaded_by,
    DROP COLUMN aligned_to_congress_bill_id,
    DROP COLUMN uploaded_by_user_id`)
}
