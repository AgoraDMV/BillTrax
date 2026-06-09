import type { Knex } from "knex"

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    ALTER TABLE bills
      ADD COLUMN money_bill_kind ENUM(
        'regular_appropriations',
        'continuing_resolution',
        'omnibus',
        'supplemental',
        'rescission',
        'reconciliation',
        'ndaa',
        'other_money'
      ) NULL,
      ADD COLUMN fiscal_year VARCHAR(8) NULL,
      ADD COLUMN appropriations_subcommittee VARCHAR(64) NULL,
      ADD COLUMN classified_by VARCHAR(32) NULL,
      ADD COLUMN classified_at BIGINT NULL,
      ADD KEY idx_bills_money (money_bill_kind, fiscal_year)
  `)
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`
    ALTER TABLE bills
      DROP KEY idx_bills_money,
      DROP COLUMN classified_at,
      DROP COLUMN classified_by,
      DROP COLUMN appropriations_subcommittee,
      DROP COLUMN fiscal_year,
      DROP COLUMN money_bill_kind
  `)
}
