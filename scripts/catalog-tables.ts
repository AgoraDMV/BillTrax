/**
 * Single source of truth for the catalog vs user-data table split.
 * Imported by catalog-export.ts and catalog-import.ts.
 *
 * ORDER matters for export/import: parents before children (FK dependency order).
 * The import sets foreign_key_checks=0 so order is not strictly required,
 * but keeping it explicit makes the dump human-readable and debuggable.
 */

// Shared infrastructure — safe to export and import across environments.
// Re-importing is idempotent via INSERT IGNORE (PK dedup).
export const CATALOG_TABLES = [
  "members",                  // no FK deps in catalog
  "bills",                    // no FK deps in catalog
  "bill_versions",            // FK: bills
  "bill_sections",            // FK: bill_versions
  "section_diffs",            // FK: bill_versions
  "section_diff_items",       // FK: section_diffs, bill_sections
  "financial_changes",        // FK: section_diff_items
  "amendments",               // FK: bills
  "committee_reports",        // FK: bills
  "report_sections",          // FK: committee_reports
  "press_releases",           // FK: bills (nullable)
  "hearing_transcripts",      // FK: bills (nullable)
  "diff_summaries",           // FK: bills, bill_versions
  "roll_call_votes",          // FK: bills (nullable)
  "member_votes",             // FK: roll_call_votes
  "section_classifications",  // FK: bill_sections
  "bill_summaries",           // FK: bills, bill_versions
  "public_activity_events",   // FK: bills
] as const

export type CatalogTable = (typeof CATALOG_TABLES)[number]

// Per-user data — NEVER exported, NEVER touched by import.
export const USER_TABLES = [
  "users",
  "user_subscriptions",
  "notes",
  "bill_topics",
  "user_interest_areas",
  "shareable_links",
  "password_resets",
  "notification_log",
] as const

export type UserTable = (typeof USER_TABLES)[number]

// Managed by Knex migrations only — never in data dumps.
export const SCHEMA_TABLES = ["knex_migrations", "knex_migrations_lock"] as const

// Tables where bill XML/text LONGTEXTs are stripped in --mode metadata exports.
// The target re-fetches these from govinfo on first access.
export const METADATA_STRIP_COLUMNS: Partial<Record<CatalogTable, string[]>> = {
  bill_versions: ["text", "xml"],
  committee_reports: ["text"],
  hearing_transcripts: ["text"],
  report_sections: ["body"],
}

// Tables with a created_at column eligible for --since filtering.
export const TABLES_WITH_CREATED_AT = new Set<CatalogTable>([
  "bills",
  "bill_versions",
  "bill_sections",
  "section_diffs",
  "amendments",
  "committee_reports",
  "report_sections",
  "press_releases",
  "hearing_transcripts",
  "diff_summaries",
  "roll_call_votes",
  "section_classifications",
  "bill_summaries",
  "public_activity_events",
])
