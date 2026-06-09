#!/usr/bin/env tsx
/**
 * Import a catalog artifact into a target database.
 *
 * Preserves USER_TABLES — never reads or writes them.
 * Verifies schema version, charset, and user-data safety before importing.
 *
 * Usage (always via Docker compose):
 *   docker compose run --rm web npm run catalog:import -- --artifact /app/artifacts/catalog-....sql.gz --target local-test
 *   docker compose run --rm web npm run catalog:import -- --artifact /app/artifacts/... --target staging
 *   docker compose run --rm web npm run catalog:import -- --artifact /app/artifacts/... --dry-run
 *
 * For staging/prod imports, set DATABASE_URL env var to point at the target.
 */

import { createReadStream, readFileSync, existsSync } from "fs"
import { createGunzip } from "zlib"
import { createHash } from "crypto"
import { dirname, join } from "path"
import mysql from "mysql2/promise"
import { CATALOG_TABLES, USER_TABLES } from "./catalog-tables"

// ---------------------------------------------------------------------------
// Arg parsing
// ---------------------------------------------------------------------------
function parseArgs(argv: string[]): {
  artifact: string | null
  target: "local-test" | "staging" | "prod"
  dryRun: boolean
  allowOverwriteUsers: boolean
  iReallyMeanIt: boolean
} {
  const args = argv.slice(2)
  let artifact: string | null = null
  let target: "local-test" | "staging" | "prod" = "local-test"
  let dryRun = false
  let allowOverwriteUsers = false
  let iReallyMeanIt = false

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--artifact" && args[i + 1]) {
      artifact = args[++i]
    } else if (args[i] === "--target" && args[i + 1]) {
      const t = args[++i]
      if (t !== "local-test" && t !== "staging" && t !== "prod") {
        console.error(`Invalid --target: ${t}. Must be local-test, staging, or prod.`)
        process.exit(1)
      }
      target = t
    } else if (args[i] === "--dry-run") {
      dryRun = true
    } else if (args[i] === "--allow-overwrite-users") {
      allowOverwriteUsers = true
    } else if (args[i] === "--i-really-mean-it") {
      iReallyMeanIt = true
    }
  }

  return { artifact, target, dryRun, allowOverwriteUsers, iReallyMeanIt }
}

// ---------------------------------------------------------------------------
// Manifest type
// ---------------------------------------------------------------------------
interface Manifest {
  createdAt: string
  mode: string
  schemaVersion: string
  sinceTimestamp: string | null
  tableRowCounts: Record<string, number>
  totalRows: number
  uncompressedBytes: number
  uncompressedSha256: string
  compressedBytes: number
  gitCommit: string
  artifactFile: string
}

// ---------------------------------------------------------------------------
// Stream-decompress and collect SQL, verifying SHA-256
// ---------------------------------------------------------------------------
async function decompressAndVerify(
  artifactPath: string,
  expectedSha256: string
): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    const hash = createHash("sha256")
    const fileStream = createReadStream(artifactPath)
    const gunzip = createGunzip()

    fileStream.pipe(gunzip)

    gunzip.on("data", (chunk: Buffer) => {
      hash.update(chunk)
      chunks.push(chunk)
    })

    gunzip.on("end", () => {
      const actualSha256 = hash.digest("hex")
      if (actualSha256 !== expectedSha256) {
        reject(
          new Error(
            `SHA-256 mismatch!\n  expected: ${expectedSha256}\n  actual:   ${actualSha256}`
          )
        )
        return
      }
      resolve(Buffer.concat(chunks).toString("utf8"))
    })

    gunzip.on("error", reject)
    fileStream.on("error", reject)
  })
}

// ---------------------------------------------------------------------------
// Split SQL into individual statements
// ---------------------------------------------------------------------------
function splitStatements(sql: string): string[] {
  // Split on semicolons followed by newline, filter empty/comment-only lines
  return sql
    .split(/;\n/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !s.startsWith("--"))
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  const opts = parseArgs(process.argv)

  if (!opts.artifact) {
    console.error("Usage: npm run catalog:import -- --artifact <path> --target <local-test|staging|prod>")
    console.error("  --dry-run             Verify and count rows without writing")
    console.error("  --allow-overwrite-users  Allow import even when user data exists (still never writes to user tables)")
    process.exit(1)
  }

  if (!existsSync(opts.artifact)) {
    console.error(`Artifact not found: ${opts.artifact}`)
    process.exit(1)
  }

  // Load manifest from sibling file
  const manifestPath = opts.artifact.replace(/\.sql\.gz$/, ".manifest.json")
  if (!existsSync(manifestPath)) {
    console.error(`Manifest not found: ${manifestPath}`)
    console.error("Expected a .manifest.json file alongside the .sql.gz artifact.")
    process.exit(1)
  }

  const manifest: Manifest = JSON.parse(readFileSync(manifestPath, "utf8"))

  console.log(`\nBillTrax Catalog Import`)
  console.log(`  artifact:      ${opts.artifact}`)
  console.log(`  target:        ${opts.target}`)
  console.log(`  mode:          ${manifest.mode}`)
  console.log(`  schema:        ${manifest.schemaVersion}`)
  console.log(`  created:       ${manifest.createdAt}`)
  console.log(`  total rows:    ${manifest.totalRows.toLocaleString()}`)
  console.log(`  dry-run:       ${opts.dryRun}`)
  console.log()

  // ---------------------------------------------------------------------------
  // Pre-flight safety check 1: reject prod on localhost
  // ---------------------------------------------------------------------------
  const dbUrl = process.env.DATABASE_URL ?? "mysql://billtrax:billtrax@mysql:3306/billtrax"
  const parsedUrl = new URL(dbUrl)
  const host = parsedUrl.hostname

  if (opts.target === "prod" && (host === "localhost" || host === "127.0.0.1")) {
    console.error("ABORT: --target prod with a localhost DATABASE_URL is almost certainly wrong.")
    console.error("Set DATABASE_URL to the production database host and re-run.")
    process.exit(1)
  }

  // ---------------------------------------------------------------------------
  // Connect
  // ---------------------------------------------------------------------------
  const pool = mysql.createPool({
    uri: dbUrl,
    waitForConnections: true,
    connectionLimit: 3,
    charset: "utf8mb4",
    ...(process.env.DATABASE_SSL === "require" && { ssl: { rejectUnauthorized: true } }),
  })

  // ---------------------------------------------------------------------------
  // Pre-flight safety check 2: schema version
  // ---------------------------------------------------------------------------
  const [migRows] = await pool.query<mysql.RowDataPacket[]>(
    "SELECT name FROM knex_migrations ORDER BY id DESC LIMIT 1"
  )
  const targetSchema: string = migRows[0]?.name ?? ""

  if (!targetSchema) {
    console.error("ABORT: Target database has no migrations applied.")
    console.error("Run `npm run db:migrate` against the target database first.")
    await pool.end()
    process.exit(1)
  }

  if (targetSchema < manifest.schemaVersion) {
    console.error(`ABORT: Schema version mismatch.`)
    console.error(`  Target has:   ${targetSchema}`)
    console.error(`  Artifact needs: ${manifest.schemaVersion}`)
    console.error(`Run \`npm run db:migrate\` against the target database first.`)
    await pool.end()
    process.exit(1)
  }

  console.log(`  target schema: ${targetSchema} ✓`)

  // ---------------------------------------------------------------------------
  // Pre-flight safety check 3: charset / collation
  // ---------------------------------------------------------------------------
  const [[charsetRow]] = await pool.query<mysql.RowDataPacket[]>(
    "SELECT @@character_set_database AS cs, @@collation_database AS co"
  )
  const charset = charsetRow.cs as string
  const collation = charsetRow.co as string

  if (!charset.startsWith("utf8mb4")) {
    console.error(`ABORT: Target database charset is ${charset}, expected utf8mb4.`)
    await pool.end()
    process.exit(1)
  }

  if (!collation.includes("unicode") && !collation.includes("general") && collation !== "utf8mb4_0900_ai_ci") {
    console.warn(`  WARNING: collation is ${collation}. Recommended: utf8mb4_unicode_ci.`)
    console.warn(`  Proceed carefully — sort-order differences may cause subtle issues.`)
  }

  console.log(`  charset:       ${charset} / ${collation} ✓`)

  // ---------------------------------------------------------------------------
  // Pre-flight safety check 4: user data presence (informational tripwire)
  // ---------------------------------------------------------------------------
  console.log()
  console.log("  User table row counts (these are never touched by import):")
  const preUserCounts: Record<string, number> = {}
  let hasUserData = false
  for (const t of USER_TABLES) {
    try {
      const [[r]] = await pool.query<mysql.RowDataPacket[]>(`SELECT COUNT(*) AS n FROM \`${t}\``)
      preUserCounts[t] = r.n as number
      if (preUserCounts[t] > 0) hasUserData = true
      console.log(`    ${t.padEnd(30)} ${preUserCounts[t]}`)
    } catch {
      preUserCounts[t] = 0
    }
  }

  if (hasUserData && !opts.allowOverwriteUsers) {
    console.log()
    console.log("  NOTE: Target has existing user data. Import will NOT touch these tables.")
    console.log("  (Pass --allow-overwrite-users to suppress this notice.)")
  }

  // ---------------------------------------------------------------------------
  // SHA-256 verify + decompress
  // ---------------------------------------------------------------------------
  console.log()
  console.log("  Verifying SHA-256 and decompressing...")
  const sql = await decompressAndVerify(opts.artifact, manifest.uncompressedSha256)
  console.log("  SHA-256 verified ✓")
  console.log(`  Uncompressed SQL: ${(sql.length / 1024 / 1024).toFixed(1)} MB`)

  if (opts.dryRun) {
    // Count INSERT statements per table and report
    const insertCounts: Record<string, number> = {}
    const statements = splitStatements(sql)
    for (const stmt of statements) {
      const m = stmt.match(/^INSERT IGNORE INTO `([^`]+)`/)
      if (m) {
        const t = m[1]
        // Count VALUES rows (commas at start of line after first VALUES line)
        const rowMatches = stmt.match(/^\s+\(/gm)
        insertCounts[t] = (insertCounts[t] ?? 0) + (rowMatches?.length ?? 1)
      }
    }
    console.log()
    console.log("  DRY RUN — rows that would be inserted:")
    for (const [t, n] of Object.entries(insertCounts)) {
      console.log(`    ${t.padEnd(30)} ${n}`)
    }
    console.log()
    console.log("  No changes written. Remove --dry-run to import.")
    await pool.end()
    return
  }

  // ---------------------------------------------------------------------------
  // FULLTEXT index pre-drop (speeds up bulk INSERT on bill_sections)
  // ---------------------------------------------------------------------------
  console.log()
  console.log("  Dropping FULLTEXT indexes before bulk import...")
  const fulltextIndexes: Array<{ table: string; index: string }> = [
    { table: "bill_sections", index: "ft_sections_body" },
    { table: "bill_sections", index: "ft_sections_heading_body" },
    { table: "report_sections", index: "ft_report_sections_body" },
  ]
  for (const { table, index } of fulltextIndexes) {
    try {
      await pool.query(`ALTER TABLE \`${table}\` DROP INDEX \`${index}\``)
      console.log(`    dropped ${table}.${index}`)
    } catch {
      // Index may not exist (empty catalog, or already dropped) — safe to ignore
    }
  }

  // ---------------------------------------------------------------------------
  // Execute SQL statements
  // ---------------------------------------------------------------------------
  console.log()
  console.log("  Importing catalog data...")

  const conn = await pool.getConnection()
  try {
    // Session-level settings match what the export header emits
    await conn.query("SET foreign_key_checks=0")
    await conn.query("SET unique_checks=0")
    await conn.query("SET autocommit=0")

    const statements = splitStatements(sql)
    let executed = 0
    let skipped = 0
    let tableName = ""

    for (const stmt of statements) {
      // Skip header comments and session-control statements (we already applied them)
      if (
        stmt.startsWith("SET foreign_key_checks") ||
        stmt.startsWith("SET unique_checks") ||
        stmt.startsWith("SET autocommit") ||
        stmt === "COMMIT"
      ) {
        skipped++
        continue
      }

      // Track which table we're inserting into for progress logging
      const tableMatch = stmt.match(/^INSERT IGNORE INTO `([^`]+)`/)
      if (tableMatch && tableMatch[1] !== tableName) {
        if (tableName) process.stdout.write("\n")
        tableName = tableMatch[1]
        process.stdout.write(`    ${tableName.padEnd(30)} `)
      }

      await conn.query(stmt)
      executed++

      if (tableMatch) process.stdout.write(".")
    }

    await conn.query("COMMIT")
    process.stdout.write("\n")
    console.log()
    console.log(`  Executed ${executed} statements, skipped ${skipped}`)
  } finally {
    await conn.query("SET foreign_key_checks=1")
    await conn.query("SET unique_checks=1")
    conn.release()
  }

  // ---------------------------------------------------------------------------
  // FULLTEXT index rebuild
  // ---------------------------------------------------------------------------
  console.log()
  console.log("  Rebuilding FULLTEXT indexes (this may take several minutes for large catalogs)...")
  for (const { table, index } of fulltextIndexes) {
    const colMap: Record<string, string> = {
      ft_sections_body: "body",
      ft_sections_heading_body: "heading, body",
      ft_report_sections_body: "body",
    }
    const cols = colMap[index]
    if (!cols) continue
    try {
      process.stdout.write(`    rebuilding ${table}.${index}...`)
      await pool.query(
        `ALTER TABLE \`${table}\` ADD FULLTEXT INDEX \`${index}\` (${cols})`
      )
      console.log(" done")
    } catch (err) {
      console.log(` skipped (${(err as Error).message})`)
    }
  }

  // ---------------------------------------------------------------------------
  // Post-import verification
  // ---------------------------------------------------------------------------
  console.log()
  console.log("  Post-import verification:")

  let allMatch = true
  for (const t of CATALOG_TABLES) {
    const expected = manifest.tableRowCounts[t] ?? 0
    try {
      const [[r]] = await pool.query<mysql.RowDataPacket[]>(
        `SELECT COUNT(*) AS n FROM \`${t}\``
      )
      const actual = r.n as number
      const ok = actual >= expected  // >= because target may have had its own rows from poll-congress
      const marker = ok ? "✓" : "✗"
      if (!ok) allMatch = false
      console.log(`    ${t.padEnd(30)} ${actual} ${marker} (expected ≥${expected})`)
    } catch (err) {
      console.log(`    ${t.padEnd(30)} ERROR: ${(err as Error).message}`)
      allMatch = false
    }
  }

  // Verify user tables unchanged
  console.log()
  console.log("  User table verification (must be unchanged):")
  let userDataSafe = true
  for (const t of USER_TABLES) {
    try {
      const [[r]] = await pool.query<mysql.RowDataPacket[]>(`SELECT COUNT(*) AS n FROM \`${t}\``)
      const postCount = r.n as number
      const preCount = preUserCounts[t] ?? 0
      const ok = postCount === preCount
      if (!ok) userDataSafe = false
      const marker = ok ? "✓" : "✗ CHANGED — INVESTIGATE"
      console.log(`    ${t.padEnd(30)} ${postCount} ${marker}`)
    } catch {
      // table may not exist
    }
  }

  await pool.end()

  console.log()
  if (!allMatch) {
    console.warn("  WARNING: Some catalog row counts were below expected. Check above.")
  }
  if (!userDataSafe) {
    console.error("  ERROR: User table row counts changed. This should not happen.")
    console.error("  Investigate immediately before serving traffic.")
    process.exit(1)
  }

  console.log(allMatch && userDataSafe ? "  Import complete ✓" : "  Import finished with warnings.")
  console.log()
}

main().catch((err) => {
  console.error("catalog-import failed:", err)
  process.exit(1)
})
