import type { Knex } from "knex"

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS users (
      id            CHAR(36)     NOT NULL PRIMARY KEY,
      email         VARCHAR(255) NOT NULL UNIQUE,
      name          VARCHAR(255) NOT NULL DEFAULT '',
      password_hash VARCHAR(255) NOT NULL,
      created_at    BIGINT       NOT NULL
    )
  `)

  await knex.raw(`
    CREATE TABLE IF NOT EXISTS bills (
      id                CHAR(36)      NOT NULL PRIMARY KEY,
      number            VARCHAR(50)   NOT NULL,
      title             VARCHAR(1000) NOT NULL,
      short_title       VARCHAR(1000),
      congress          INT           NOT NULL,
      chamber           VARCHAR(10)   NOT NULL DEFAULT 'house',
      bill_type         VARCHAR(10)   NOT NULL,
      sponsor           VARCHAR(255),
      introduced        VARCHAR(20),
      status            VARCHAR(100)  NOT NULL DEFAULT 'Introduced',
      stage             VARCHAR(50)   NOT NULL DEFAULT 'introduced',
      summary           TEXT,
      related_bill_id   CHAR(36),
      prev_year_bill_id CHAR(36),
      created_at        BIGINT        NOT NULL,
      UNIQUE KEY uq_bill (congress, bill_type, number)
    )
  `)

  await knex.raw(`
    CREATE TABLE IF NOT EXISTS bill_versions (
      id           CHAR(36)     NOT NULL PRIMARY KEY,
      bill_id      CHAR(36)     NOT NULL,
      label        VARCHAR(255) NOT NULL,
      version_code VARCHAR(50),
      date         VARCHAR(20),
      text         LONGTEXT     NOT NULL,
      xml          LONGTEXT,
      source       VARCHAR(20)  NOT NULL DEFAULT 'congress',
      is_base      TINYINT(1)   NOT NULL DEFAULT 0,
      congress_url VARCHAR(500),
      created_at   BIGINT       NOT NULL,
      UNIQUE KEY uq_version (bill_id, version_code),
      FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE
    )
  `)

  await knex.raw(`
    CREATE TABLE IF NOT EXISTS user_subscriptions (
      id                  CHAR(36) NOT NULL PRIMARY KEY,
      user_id             CHAR(36) NOT NULL,
      bill_id             CHAR(36) NOT NULL,
      baseline_version_id CHAR(36),
      created_at          BIGINT   NOT NULL,
      UNIQUE KEY uq_subscription (user_id, bill_id),
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE,
      FOREIGN KEY (baseline_version_id) REFERENCES bill_versions(id)
    )
  `)

  await knex.raw(`
    CREATE TABLE IF NOT EXISTS notes (
      id         CHAR(36) NOT NULL PRIMARY KEY,
      user_id    CHAR(36) NOT NULL,
      bill_id    CHAR(36),
      title      TEXT     NOT NULL,
      body       TEXT     NOT NULL,
      created_at BIGINT   NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE SET NULL
    )
  `)

  await knex.raw(`
    CREATE TABLE IF NOT EXISTS bill_topics (
      id         CHAR(36)     NOT NULL PRIMARY KEY,
      user_id    CHAR(36)     NOT NULL,
      bill_id    CHAR(36)     NOT NULL,
      name       VARCHAR(500) NOT NULL,
      matches    INT          NOT NULL DEFAULT 0,
      created_at BIGINT       NOT NULL,
      UNIQUE KEY uq_topic (user_id, bill_id, name(255)),
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE
    )
  `)
}

export async function down(knex: Knex): Promise<void> {
  // Drop in reverse dependency order
  await knex.raw("DROP TABLE IF EXISTS bill_topics")
  await knex.raw("DROP TABLE IF EXISTS notes")
  await knex.raw("DROP TABLE IF EXISTS user_subscriptions")
  await knex.raw("DROP TABLE IF EXISTS bill_versions")
  await knex.raw("DROP TABLE IF EXISTS bills")
  await knex.raw("DROP TABLE IF EXISTS users")
}
