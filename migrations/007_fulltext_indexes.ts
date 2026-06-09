import type { Knex } from "knex"

// MySQL does not support IF NOT EXISTS on ALTER TABLE ADD INDEX.
// Each statement is attempted individually; duplicate-index errors are silently ignored.
async function tryRaw(knex: Knex, sql: string): Promise<void> {
  try {
    await knex.raw(sql)
  } catch (err) {
    const code = (err as { code?: string }).code ?? ""
    // ER_DUP_KEYNAME (1061) = index already exists — safe to ignore
    if (code !== "ER_DUP_KEYNAME") throw err
  }
}

export async function up(knex: Knex): Promise<void> {
  await tryRaw(knex, "ALTER TABLE bill_sections ADD FULLTEXT INDEX ft_sections_body (body)")
  await tryRaw(knex, "ALTER TABLE bill_sections ADD FULLTEXT INDEX ft_sections_heading_body (heading, body)")
  await tryRaw(knex, "ALTER TABLE report_sections ADD FULLTEXT INDEX ft_report_sections_body (body)")
}

export async function down(knex: Knex): Promise<void> {
  await tryRaw(knex, "ALTER TABLE bill_sections DROP INDEX ft_sections_body")
  await tryRaw(knex, "ALTER TABLE bill_sections DROP INDEX ft_sections_heading_body")
  await tryRaw(knex, "ALTER TABLE report_sections DROP INDEX ft_report_sections_body")
}
