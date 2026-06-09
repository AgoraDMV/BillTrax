import type { Knex } from "knex"

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS amendments (
      id          CHAR(36)     NOT NULL PRIMARY KEY,
      bill_id     CHAR(36)     NOT NULL,
      number      VARCHAR(50)  NOT NULL,
      sponsor     VARCHAR(255),
      party       CHAR(1),
      date        VARCHAR(20),
      status      VARCHAR(20)  NOT NULL DEFAULT 'Proposed',
      description TEXT,
      congress_id VARCHAR(100),
      created_at  BIGINT       NOT NULL,
      UNIQUE KEY uq_amendment (bill_id, congress_id),
      FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE
    )
  `)
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw("DROP TABLE IF EXISTS amendments")
}
