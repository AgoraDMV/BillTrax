import type { Knex } from "knex"

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS bill_sections (
      id           CHAR(36)      NOT NULL PRIMARY KEY,
      version_id   CHAR(36)      NOT NULL,
      match_path   VARCHAR(1000) NOT NULL,
      display_path VARCHAR(1000) NOT NULL,
      heading      TEXT,
      body         LONGTEXT      NOT NULL,
      seq          INT           NOT NULL DEFAULT 0,
      created_at   BIGINT        NOT NULL,
      KEY idx_sections_version (version_id),
      FOREIGN KEY (version_id) REFERENCES bill_versions(id) ON DELETE CASCADE
    )
  `)

  await knex.raw(`
    CREATE TABLE IF NOT EXISTS section_diffs (
      id           CHAR(36) NOT NULL PRIMARY KEY,
      from_version CHAR(36) NOT NULL,
      to_version   CHAR(36) NOT NULL,
      created_at   BIGINT   NOT NULL,
      UNIQUE KEY uq_diff (from_version, to_version),
      FOREIGN KEY (from_version) REFERENCES bill_versions(id) ON DELETE CASCADE,
      FOREIGN KEY (to_version)   REFERENCES bill_versions(id) ON DELETE CASCADE
    )
  `)

  await knex.raw(`
    CREATE TABLE IF NOT EXISTS section_diff_items (
      id           CHAR(36)    NOT NULL PRIMARY KEY,
      diff_id      CHAR(36)    NOT NULL,
      from_sec_id  CHAR(36),
      to_sec_id    CHAR(36),
      op           VARCHAR(10) NOT NULL,
      similarity   FLOAT,
      moved        TINYINT(1)  NOT NULL DEFAULT 0,
      seq          INT         NOT NULL DEFAULT 0,
      FOREIGN KEY (diff_id)     REFERENCES section_diffs(id) ON DELETE CASCADE,
      FOREIGN KEY (from_sec_id) REFERENCES bill_sections(id) ON DELETE SET NULL,
      FOREIGN KEY (to_sec_id)   REFERENCES bill_sections(id) ON DELETE SET NULL
    )
  `)

  await knex.raw(`
    CREATE TABLE IF NOT EXISTS financial_changes (
      id           CHAR(36) NOT NULL PRIMARY KEY,
      diff_item_id CHAR(36) NOT NULL,
      label        TEXT     NOT NULL,
      from_amount  BIGINT,
      to_amount    BIGINT,
      delta        BIGINT,
      FOREIGN KEY (diff_item_id) REFERENCES section_diff_items(id) ON DELETE CASCADE
    )
  `)
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw("DROP TABLE IF EXISTS financial_changes")
  await knex.raw("DROP TABLE IF EXISTS section_diff_items")
  await knex.raw("DROP TABLE IF EXISTS section_diffs")
  await knex.raw("DROP TABLE IF EXISTS bill_sections")
}
