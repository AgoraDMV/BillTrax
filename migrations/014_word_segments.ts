import type { Knex } from "knex"

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    ALTER TABLE section_diff_items
    ADD COLUMN word_segments_json MEDIUMTEXT NULL
  `)
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`
    ALTER TABLE section_diff_items
    DROP COLUMN word_segments_json
  `)
}
