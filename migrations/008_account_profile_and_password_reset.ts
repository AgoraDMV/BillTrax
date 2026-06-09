import type { Knex } from "knex"

async function tryRaw(knex: Knex, sql: string, ignoreCodes = ["ER_DUP_FIELDNAME", "ER_DUP_KEYNAME", "ER_TABLE_EXISTS_ERROR"]): Promise<void> {
  try {
    await knex.raw(sql)
  } catch (err) {
    const code = (err as { code?: string }).code ?? ""
    if (!ignoreCodes.includes(code)) throw err
  }
}

export async function up(knex: Knex): Promise<void> {
  // Password reset tokens (hash-only storage, never plaintext)
  await tryRaw(knex, `
    CREATE TABLE IF NOT EXISTS password_resets (
      id         CHAR(36)  NOT NULL PRIMARY KEY,
      user_id    CHAR(36)  NOT NULL,
      token_hash CHAR(64)  NOT NULL UNIQUE,
      expires_at BIGINT    NOT NULL,
      used_at    BIGINT,
      created_at BIGINT    NOT NULL,
      KEY ix_pr_user (user_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `)

  // Notification delivery log — prevents duplicate version-alert emails
  await tryRaw(knex, `
    CREATE TABLE IF NOT EXISTS notification_log (
      id              CHAR(36)    NOT NULL PRIMARY KEY,
      user_id         CHAR(36)    NOT NULL,
      bill_version_id CHAR(36)    NOT NULL,
      kind            VARCHAR(32) NOT NULL,
      sent_at         BIGINT      NOT NULL,
      UNIQUE KEY uq_notif (user_id, bill_version_id, kind)
    )
  `)

  // Profile columns on users
  await tryRaw(knex, "ALTER TABLE users ADD COLUMN username VARCHAR(64)")
  await tryRaw(knex, "ALTER TABLE users ADD COLUMN phone VARCHAR(32)")
  await tryRaw(knex, "ALTER TABLE users ADD COLUMN organization VARCHAR(255)")
  await tryRaw(knex, "ALTER TABLE users ADD COLUMN email_verified TINYINT(1) NOT NULL DEFAULT 0")
  await tryRaw(knex, "ALTER TABLE users ADD COLUMN last_login BIGINT")
  await tryRaw(knex, "ALTER TABLE users ADD UNIQUE KEY uq_users_username (username)")

  // Per-subscription email notification opt-out
  await tryRaw(knex, "ALTER TABLE user_subscriptions ADD COLUMN email_notifications TINYINT(1) NOT NULL DEFAULT 1")
}

export async function down(knex: Knex): Promise<void> {
  await tryRaw(knex, "ALTER TABLE user_subscriptions DROP COLUMN email_notifications")
  await tryRaw(knex, "ALTER TABLE users DROP INDEX uq_users_username")
  await tryRaw(knex, "ALTER TABLE users DROP COLUMN last_login")
  await tryRaw(knex, "ALTER TABLE users DROP COLUMN email_verified")
  await tryRaw(knex, "ALTER TABLE users DROP COLUMN organization")
  await tryRaw(knex, "ALTER TABLE users DROP COLUMN phone")
  await tryRaw(knex, "ALTER TABLE users DROP COLUMN username")
  await knex.raw("DROP TABLE IF EXISTS notification_log")
  await knex.raw("DROP TABLE IF EXISTS password_resets")
}
