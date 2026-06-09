import type { Knex } from "knex"

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS committee_reports (
      id         CHAR(36)     NOT NULL PRIMARY KEY,
      bill_id    CHAR(36)     NOT NULL,
      chamber    VARCHAR(10)  NOT NULL,
      label      VARCHAR(255) NOT NULL,
      date       VARCHAR(20),
      text       LONGTEXT     NOT NULL,
      source     VARCHAR(20)  NOT NULL DEFAULT 'upload',
      created_at BIGINT       NOT NULL,
      UNIQUE KEY uq_report (bill_id, chamber),
      FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE
    )
  `)

  await knex.raw(`
    CREATE TABLE IF NOT EXISTS report_sections (
      id           CHAR(36)     NOT NULL PRIMARY KEY,
      report_id    CHAR(36)     NOT NULL,
      seq          INT          NOT NULL DEFAULT 0,
      agency_label VARCHAR(500) NOT NULL,
      body         LONGTEXT     NOT NULL,
      created_at   BIGINT       NOT NULL,
      KEY idx_report_sections_report (report_id),
      FOREIGN KEY (report_id) REFERENCES committee_reports(id) ON DELETE CASCADE
    )
  `)
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw("DROP TABLE IF EXISTS report_sections")
  await knex.raw("DROP TABLE IF EXISTS committee_reports")
}
