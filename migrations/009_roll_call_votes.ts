import type { Knex } from "knex"

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS roll_call_votes (
      id          CHAR(36)      NOT NULL PRIMARY KEY,
      bill_id     CHAR(36),
      congress    INT           NOT NULL,
      chamber     VARCHAR(10)   NOT NULL,
      roll_number INT           NOT NULL,
      session     INT           NOT NULL,
      question    TEXT,
      result      VARCHAR(50),
      yea         INT           NOT NULL DEFAULT 0,
      nay         INT           NOT NULL DEFAULT 0,
      present     INT           NOT NULL DEFAULT 0,
      not_voting  INT           NOT NULL DEFAULT 0,
      vote_date   VARCHAR(20),
      source_url  VARCHAR(500),
      created_at  BIGINT        NOT NULL,
      UNIQUE KEY uq_roll (congress, chamber, session, roll_number),
      KEY ix_roll_bill (bill_id),
      FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE SET NULL
    )
  `)

  await knex.raw(`
    CREATE TABLE IF NOT EXISTS member_votes (
      id           CHAR(36)     NOT NULL PRIMARY KEY,
      roll_call_id CHAR(36)     NOT NULL,
      bioguide_id  VARCHAR(20)  NOT NULL,
      member_name  VARCHAR(255),
      party        VARCHAR(10),
      state        VARCHAR(10),
      position     VARCHAR(20)  NOT NULL,
      UNIQUE KEY uq_mv (roll_call_id, bioguide_id),
      FOREIGN KEY (roll_call_id) REFERENCES roll_call_votes(id) ON DELETE CASCADE
    )
  `)
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw("DROP TABLE IF EXISTS member_votes")
  await knex.raw("DROP TABLE IF EXISTS roll_call_votes")
}
