import type { Knex } from "knex"

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS members (
      bioguide_id VARCHAR(20)  NOT NULL PRIMARY KEY,
      name        VARCHAR(255) NOT NULL,
      party       VARCHAR(10),
      state       VARCHAR(10),
      district    VARCHAR(10),
      chamber     VARCHAR(10),
      photo_url   VARCHAR(500),
      start_date  VARCHAR(20),
      end_date    VARCHAR(20),
      updated_at  BIGINT NOT NULL
    )
  `)
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw("DROP TABLE IF EXISTS members")
}
