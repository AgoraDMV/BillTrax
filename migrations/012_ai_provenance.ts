import type { Knex } from "knex"

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS bill_summaries (
      id             CHAR(36)    NOT NULL PRIMARY KEY,
      bill_id        CHAR(36)    NOT NULL,
      version_id     CHAR(36)    NOT NULL,
      summary        TEXT        NOT NULL,
      model          VARCHAR(64) NOT NULL,
      prompt_version VARCHAR(16) NOT NULL,
      content_hash   CHAR(64)    NOT NULL,
      input_tokens   INT         NULL,
      output_tokens  INT         NULL,
      created_at     BIGINT      NOT NULL,
      UNIQUE KEY uq_summary_version (version_id),
      KEY idx_summary_bill (bill_id),
      FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE,
      FOREIGN KEY (version_id) REFERENCES bill_versions(id) ON DELETE CASCADE
    )
  `)

  await knex.raw(`
    ALTER TABLE diff_summaries
      ADD COLUMN model VARCHAR(64) NULL,
      ADD COLUMN prompt_version VARCHAR(16) NULL,
      ADD COLUMN content_hash CHAR(64) NULL,
      ADD COLUMN input_tokens INT NULL,
      ADD COLUMN output_tokens INT NULL
  `)
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`
    ALTER TABLE diff_summaries
      DROP COLUMN output_tokens,
      DROP COLUMN input_tokens,
      DROP COLUMN content_hash,
      DROP COLUMN prompt_version,
      DROP COLUMN model
  `)
  await knex.raw("DROP TABLE IF EXISTS bill_summaries")
}
