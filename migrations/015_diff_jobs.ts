import type { Knex } from "knex"

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    CREATE TABLE diff_jobs (
      id            CHAR(36)    NOT NULL PRIMARY KEY,
      from_version  CHAR(36)    NOT NULL,
      to_version    CHAR(36)    NOT NULL,
      status        VARCHAR(16) NOT NULL,
      is_active     TINYINT GENERATED ALWAYS AS
                      (CASE WHEN status IN ('queued','running') THEN 1 ELSE NULL END) VIRTUAL,
      priority      TINYINT     NOT NULL DEFAULT 100,
      account_id    CHAR(36)    NULL,
      source        VARCHAR(16) NOT NULL,
      attempts      INT         NOT NULL DEFAULT 0,
      error         TEXT        NULL,
      worker_id     VARCHAR(64) NULL,
      enqueued_at   BIGINT      NOT NULL,
      claimed_at    BIGINT      NULL,
      finished_at   BIGINT      NULL,
      diff_id       CHAR(36)    NULL,
      UNIQUE KEY uq_active_pair (from_version, to_version, is_active),
      KEY idx_claim (status, priority, enqueued_at),
      KEY idx_account_active (account_id, is_active),
      FOREIGN KEY (from_version) REFERENCES bill_versions(id) ON DELETE CASCADE,
      FOREIGN KEY (to_version)   REFERENCES bill_versions(id) ON DELETE CASCADE
    )
  `)
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`DROP TABLE IF EXISTS diff_jobs`)
}
