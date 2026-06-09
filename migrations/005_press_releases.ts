import type { Knex } from "knex"

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS press_releases (
      id           CHAR(36)     NOT NULL PRIMARY KEY,
      bill_id      CHAR(36),
      source_url   VARCHAR(500) NOT NULL,
      feed_url     VARCHAR(500) NOT NULL DEFAULT '',
      source_name  VARCHAR(255) NOT NULL DEFAULT '',
      title        TEXT         NOT NULL,
      excerpt      TEXT         NOT NULL,
      published_at BIGINT       NOT NULL DEFAULT 0,
      created_at   BIGINT       NOT NULL,
      UNIQUE KEY uq_release_url (source_url(255)),
      FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE SET NULL
    )
  `)
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw("DROP TABLE IF EXISTS press_releases")
}
