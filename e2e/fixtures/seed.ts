/**
 * Seed the E2E test database with a catalog bill and a test user.
 * Run via: docker compose exec web tsx e2e/fixtures/seed.ts
 */
import mysql from "mysql2/promise"
import bcrypt from "bcryptjs"
import { randomUUID } from "crypto"

const dbUrl = new URL(
  process.env.DATABASE_URL ?? "mysql://billtrax:billtrax@mysql:3306/billtrax_test"
)

const conn = await mysql.createConnection({
  host: dbUrl.hostname,
  port: parseInt(dbUrl.port) || 3306,
  user: decodeURIComponent(dbUrl.username),
  password: decodeURIComponent(dbUrl.password),
  database: dbUrl.pathname.replace(/^\//, ""),
  multipleStatements: true,
})

// Ensure schema exists
await conn.execute(`
  CREATE TABLE IF NOT EXISTS users (
    id            CHAR(36)     NOT NULL PRIMARY KEY,
    email         VARCHAR(255) NOT NULL UNIQUE,
    name          VARCHAR(255) NOT NULL DEFAULT '',
    password_hash VARCHAR(255) NOT NULL,
    created_at    BIGINT       NOT NULL
  )
`)
await conn.execute(`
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

const now = Date.now()

// Test user
const userId = randomUUID()
const passwordHash = await bcrypt.hash("testpassword123", 10)
await conn.execute(
  "INSERT IGNORE INTO users (id, email, name, password_hash, created_at) VALUES (?,?,?,?,?)",
  [userId, "test@example.com", "Test User", passwordHash, now]
)

// Catalog bill
const billId = randomUUID()
await conn.execute(
  `INSERT IGNORE INTO bills (id, congress, bill_type, number, title, created_at)
   VALUES (?, 119, 'hr', '4366', 'Department of Defense Appropriations Act', ?)`,
  [billId, now]
)

await conn.end()
console.log("Seed complete. User: test@example.com / testpassword123")
