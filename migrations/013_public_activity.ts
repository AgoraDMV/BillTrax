import type { Knex } from "knex"

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS public_activity_events (
      id          CHAR(36)    NOT NULL PRIMARY KEY,
      bill_id     CHAR(36)    NOT NULL,
      event_type  VARCHAR(32) NOT NULL,
      event_data  JSON        NOT NULL,
      occurred_at BIGINT      NOT NULL,
      KEY idx_pae_recent (occurred_at),
      KEY idx_pae_bill (bill_id, occurred_at),
      FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE
    )
  `)
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw("DROP TABLE IF EXISTS public_activity_events")
}
