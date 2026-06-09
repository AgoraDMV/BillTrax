import type { Knex } from "knex"

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS section_classifications (
      id         CHAR(36)    NOT NULL PRIMARY KEY,
      section_id CHAR(36)    NOT NULL,
      label      VARCHAR(50) NOT NULL,
      confidence FLOAT       NOT NULL DEFAULT 0,
      created_at BIGINT      NOT NULL,
      UNIQUE KEY uq_classification (section_id, label),
      FOREIGN KEY (section_id) REFERENCES bill_sections(id) ON DELETE CASCADE
    )
  `)

  await knex.raw(`
    CREATE TABLE IF NOT EXISTS user_interest_areas (
      id         CHAR(36)     NOT NULL PRIMARY KEY,
      user_id    CHAR(36)     NOT NULL,
      name       VARCHAR(255) NOT NULL,
      keywords   TEXT         NOT NULL,
      created_at BIGINT       NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `)

  await knex.raw(`
    CREATE TABLE IF NOT EXISTS shareable_links (
      id           CHAR(36)    NOT NULL PRIMARY KEY,
      token        CHAR(32)    NOT NULL,
      bill_id      CHAR(36)    NOT NULL,
      from_version CHAR(36),
      to_version   CHAR(36),
      view_type    VARCHAR(50) NOT NULL DEFAULT 'diff',
      created_at   BIGINT      NOT NULL,
      UNIQUE KEY uq_token (token),
      FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE
    )
  `)

  await knex.raw(`
    CREATE TABLE IF NOT EXISTS hearing_transcripts (
      id         CHAR(36)     NOT NULL PRIMARY KEY,
      bill_id    CHAR(36),
      title      VARCHAR(500) NOT NULL,
      date       VARCHAR(20),
      committee  VARCHAR(255),
      text       LONGTEXT     NOT NULL,
      status     VARCHAR(20)  NOT NULL DEFAULT 'pending',
      created_at BIGINT       NOT NULL,
      FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE SET NULL
    )
  `)

  await knex.raw(`
    CREATE TABLE IF NOT EXISTS diff_summaries (
      id           CHAR(36)  NOT NULL PRIMARY KEY,
      bill_id      CHAR(36)  NOT NULL,
      from_version CHAR(36)  NOT NULL,
      to_version   CHAR(36)  NOT NULL,
      summary_json LONGTEXT  NOT NULL,
      created_at   BIGINT    NOT NULL,
      UNIQUE KEY uq_summary (from_version, to_version),
      FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE
    )
  `)
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw("DROP TABLE IF EXISTS diff_summaries")
  await knex.raw("DROP TABLE IF EXISTS hearing_transcripts")
  await knex.raw("DROP TABLE IF EXISTS shareable_links")
  await knex.raw("DROP TABLE IF EXISTS user_interest_areas")
  await knex.raw("DROP TABLE IF EXISTS section_classifications")
}
