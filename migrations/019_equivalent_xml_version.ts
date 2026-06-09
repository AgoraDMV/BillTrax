import type { Knex } from "knex"

export async function up(knex: Knex): Promise<void> {
  const cols = await knex.raw(`SHOW COLUMNS FROM bill_versions LIKE 'equivalent_xml_version_id'`)
  if (cols[0].length === 0) {
    await knex.raw(`ALTER TABLE bill_versions
      ADD COLUMN equivalent_xml_version_id VARCHAR(64) NULL,
      ADD INDEX idx_equivalent_xml (equivalent_xml_version_id)`)
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`ALTER TABLE bill_versions
    DROP INDEX idx_equivalent_xml,
    DROP COLUMN equivalent_xml_version_id`)
}
