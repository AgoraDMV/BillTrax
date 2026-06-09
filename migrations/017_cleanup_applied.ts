import type { Knex } from "knex"

export async function up(knex: Knex): Promise<void> {
  const cols = await knex.raw(`SHOW COLUMNS FROM bill_versions LIKE 'cleanup_applied'`)
  if (cols[0].length === 0) {
    await knex.raw(`ALTER TABLE bill_versions ADD COLUMN cleanup_applied JSON NULL`)
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`ALTER TABLE bill_versions DROP COLUMN cleanup_applied`)
}
