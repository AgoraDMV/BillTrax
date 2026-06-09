#!/usr/bin/env tsx
/**
 * Export BillTrax catalog tables to a compressed SQL artifact.
 *
 * Produces:
 *   catalog-YYYYMMDD-HHmm-mig<schemaVersion>-<mode>.sql.gz
 *   catalog-YYYYMMDD-HHmm-mig<schemaVersion>-<mode>.manifest.json
 *
 * Usage (always via Docker compose):
 *   docker compose run --rm web npm run catalog:export
 *   docker compose run --rm web npm run catalog:export -- --mode metadata
 *   docker compose run --rm web npm run catalog:export -- --since 2026-05-01
 *   docker compose run --rm web npm run catalog:export -- --out /app/artifacts
 *   docker compose run --rm web npm run catalog:export -- --include-bills hr-4366,hr-4367
 *
 * The artifact is written to ./artifacts/ on the host (mounted as /app/artifacts inside Docker).
 * Never touches USER_TABLES. See scripts/catalog-tables.ts for the table taxonomy.
 */

import { createWriteStream, mkdirSync } from "fs"
import { createGzip } from "zlib"
import { createHash } from "crypto"
import { join } from "path"
import mysql from "mysql2/promise"
import {
  CATALOG_TABLES,
  METADATA_STRIP_COLUMNS,
  TABLES_WITH_CREATED_AT,
  type CatalogTable,
} from "./catalog-tables"

// ---------------------------------------------------------------------------
// Arg parsing
// ---------------------------------------------------------------------------
function parseArgs(argv: string[]): {
  out: string
  mode: "full" | "metadata"
  since: Date | null
  includeBills: string[] | null
} {
  const args = argv.slice(2)
  let out = "/app/artifacts"
  let mode: "full" | "metadata" = "full"
  let since: Date | null = null
  let includeBills: string[] | null = null

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--out" && args[i + 1]) {
      out = args[++i]
    } else if (args[i] === "--mode" && args[i + 1]) {
      const m = args[++i]
      if (m !== "full" && m !== "metadata") {
        console.error(`Invalid --mode value: ${m}. Must be full or metadata.`)
        process.exit(1)
      }
      mode = m
    } else if (args[i] === "--since" && args[i + 1]) {
      since = new Date(args[++i])
      if (isNaN(since.getTime())) {
        console.error(`Invalid --since date: ${args[i]}`)
        process.exit(1)
      }
    } else if (args[i] === "--include-bills" && args[i + 1]) {
      includeBills = args[++i].split(",").map((s) => s.trim())
    }
  }

  return { out, mode, since, includeBills }
}

// ---------------------------------------------------------------------------
// SQL value escaping (safe subset — handles all mysql2 return types)
// ---------------------------------------------------------------------------
function escapeValue(val: unknown): string {
  if (val === null || val === undefined) return "NULL"
  if (typeof val === "number" || typeof val === "bigint") return String(val)
  if (Buffer.isBuffer(val)) return `X'${val.toString("hex")}'`
  const s = String(val)
  return (
    "'" +
    s
      .replace(/\\/g, "\\\\")
      .replace(/'/g, "\\'")
      .replace(/\x00/g, "\\0")
      .replace(/\n/g, "\\n")
      .replace(/\r/g, "\\r")
      .replace(/\x1a/g, "\\Z") +
    "'"
  )
}

function escapeId(name: string): string {
  return "`" + name.replace(/`/g, "``") + "`"
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  const opts = parseArgs(process.argv)

  const pool = mysql.createPool({
    uri: process.env.DATABASE_URL ?? "mysql://billtrax:billtrax@mysql:3306/billtrax",
    waitForConnections: true,
    connectionLimit: 3,
    charset: "utf8mb4",
  })

  // Resolve schema version from latest migration row
  const [migRows] = await pool.query<mysql.RowDataPacket[]>(
    "SELECT name FROM knex_migrations ORDER BY id DESC LIMIT 1"
  )
  const schemaVersion: string = migRows[0]?.name ?? "unknown"
  const schemaSlug = schemaVersion.replace(/\.ts$/, "").replace(/[^a-z0-9_]/gi, "-")

  // Timestamp for artifact filename
  const now = new Date()
  const ts =
    now.getFullYear().toString() +
    String(now.getMonth() + 1).padStart(2, "0") +
    String(now.getDate()).padStart(2, "0") +
    "-" +
    String(now.getHours()).padStart(2, "0") +
    String(now.getMinutes()).padStart(2, "0")

  const filename = `catalog-${ts}-mig${schemaSlug}-${opts.mode}.sql.gz`
  const manifestName = `catalog-${ts}-mig${schemaSlug}-${opts.mode}.manifest.json`

  mkdirSync(opts.out, { recursive: true })
  const artifactPath = join(opts.out, filename)
  const manifestPath = join(opts.out, manifestName)

  console.log(`\nBillTrax Catalog Export`)
  console.log(`  mode:          ${opts.mode}`)
  console.log(`  schemaVersion: ${schemaVersion}`)
  console.log(`  since:         ${opts.since?.toISOString() ?? "none (full history)"}`)
  console.log(`  output:        ${artifactPath}`)
  console.log()

  // Resolve bill UUIDs if --include-bills was passed (filter by number)
  let includeBillIds: Set<string> | null = null
  if (opts.includeBills) {
    const placeholders = opts.includeBills.map(() => "?").join(",")
    const [rows] = await pool.query<mysql.RowDataPacket[]>(
      `SELECT id, number FROM bills WHERE number IN (${placeholders})`,
      opts.includeBills
    )
    includeBillIds = new Set(rows.map((r) => r.id as string))
    console.log(
      `  filtering to ${includeBillIds.size} of ${opts.includeBills.length} requested bills`
    )
  }

  // SHA-256 of uncompressed bytes (computed before compression)
  const uncompressedHash = createHash("sha256")
  let uncompressedBytes = 0

  const fileStream = createWriteStream(artifactPath)
  const gzip = createGzip({ level: 9 })
  gzip.pipe(fileStream)

  function write(chunk: string) {
    const buf = Buffer.from(chunk, "utf8")
    uncompressedHash.update(buf)
    uncompressedBytes += buf.byteLength
    gzip.write(buf)
  }

  // Collect row counts for manifest
  const tableRowCounts: Record<string, number> = {}

  // ---------------------------------------------------------------------------
  // Header
  // ---------------------------------------------------------------------------
  write(`-- BillTrax Catalog Export\n`)
  write(`-- Created:       ${now.toISOString()}\n`)
  write(`-- Schema:        ${schemaVersion}\n`)
  write(`-- Mode:          ${opts.mode}\n`)
  if (opts.since) write(`-- Since:         ${opts.since.toISOString()}\n`)
  write(`\n`)
  write(`SET foreign_key_checks=0;\n`)
  write(`SET unique_checks=0;\n`)
  write(`SET autocommit=0;\n`)
  write(`\n`)

  // ---------------------------------------------------------------------------
  // Per-table export
  // ---------------------------------------------------------------------------
  const BATCH_SIZE = 500

  for (const table of CATALOG_TABLES) {
    // Build SELECT with optional WHERE clauses
    const conditions: string[] = []

    if (opts.since && TABLES_WITH_CREATED_AT.has(table)) {
      conditions.push(`created_at >= ${Math.floor(opts.since.getTime())}`)
    }

    // For --include-bills: filter tables that have a bill_id column
    if (includeBillIds && includeBillIds.size > 0) {
      const billIdTables: CatalogTable[] = [
        "bill_versions",
        "amendments",
        "committee_reports",
        "press_releases",
        "hearing_transcripts",
        "diff_summaries",
        "roll_call_votes",
        "bill_summaries",
        "public_activity_events",
      ]
      if (table === "bills") {
        conditions.push(
          `id IN (${[...includeBillIds].map((id) => escapeValue(id)).join(",")})`
        )
      } else if (billIdTables.includes(table as CatalogTable)) {
        conditions.push(
          `bill_id IN (${[...includeBillIds].map((id) => escapeValue(id)).join(",")})`
        )
      }
    }

    const where = conditions.length ? ` WHERE ${conditions.join(" AND ")}` : ""
    const sql = `SELECT * FROM ${escapeId(table)}${where}`

    // Get columns for this table
    const [colRows] = await pool.query<mysql.RowDataPacket[]>(
      `SHOW COLUMNS FROM ${escapeId(table)}`
    )
    const columns = colRows.map((r) => r.Field as string)

    // Determine stripped columns for metadata mode
    const stripCols = new Set(
      opts.mode === "metadata" ? (METADATA_STRIP_COLUMNS[table] ?? []) : []
    )

    // Fetch and emit in batches
    const colList = columns.map(escapeId).join(",")
    let rowCount = 0
    let batch: string[] = []

    const flushBatch = () => {
      if (batch.length === 0) return
      write(
        `INSERT IGNORE INTO ${escapeId(table)} (${colList}) VALUES\n  ${batch.join(",\n  ")};\n`
      )
      batch = []
    }

    const [rows] = await pool.query<mysql.RowDataPacket[]>(sql)

    for (const row of rows) {
      const vals = columns
        .map((col) => (stripCols.has(col) ? "''" : escapeValue(row[col])))
        .join(",")
      batch.push(`(${vals})`)
      rowCount++

      if (batch.length >= BATCH_SIZE) flushBatch()
    }
    flushBatch()

    tableRowCounts[table] = rowCount

    if (rowCount > 0) {
      write(`\n`)
      console.log(`  ${table.padEnd(30)} ${rowCount} rows`)
    } else {
      console.log(`  ${table.padEnd(30)} (empty)`)
    }
  }

  // ---------------------------------------------------------------------------
  // Footer
  // ---------------------------------------------------------------------------
  write(`\nCOMMIT;\n`)
  write(`SET foreign_key_checks=1;\n`)
  write(`SET unique_checks=1;\n`)

  await new Promise<void>((resolve, reject) => {
    gzip.end()
    fileStream.on("finish", resolve)
    fileStream.on("error", reject)
  })

  const uncompressedSha256 = uncompressedHash.digest("hex")
  const compressedBytes = fileStream.bytesWritten

  // ---------------------------------------------------------------------------
  // Manifest
  // ---------------------------------------------------------------------------
  let gitCommit = "unknown"
  try {
    const { execSync } = await import("child_process")
    gitCommit = execSync("git rev-parse HEAD", { encoding: "utf8" }).trim()
  } catch {
    // not a git repo or git not available
  }

  const manifest = {
    createdAt: now.toISOString(),
    mode: opts.mode,
    schemaVersion,
    sinceTimestamp: opts.since?.toISOString() ?? null,
    includeBills: opts.includeBills ?? null,
    tableRowCounts,
    totalRows: Object.values(tableRowCounts).reduce((a, b) => a + b, 0),
    uncompressedBytes,
    uncompressedSha256,
    compressedBytes,
    gitCommit,
    artifactFile: filename,
  }

  await import("fs/promises").then(({ writeFile }) =>
    writeFile(manifestPath, JSON.stringify(manifest, null, 2))
  )

  await pool.end()

  console.log()
  console.log(`  Total rows:    ${manifest.totalRows.toLocaleString()}`)
  console.log(`  Uncompressed:  ${(uncompressedBytes / 1024 / 1024).toFixed(1)} MB`)
  console.log(`  Compressed:    ${(compressedBytes / 1024 / 1024).toFixed(1)} MB`)
  console.log(`  SHA-256:       ${uncompressedSha256.slice(0, 16)}...`)
  console.log()
  console.log(`  Artifact:      ${artifactPath}`)
  console.log(`  Manifest:      ${manifestPath}`)
  console.log()
}

main().catch((err) => {
  console.error("catalog-export failed:", err)
  process.exit(1)
})
