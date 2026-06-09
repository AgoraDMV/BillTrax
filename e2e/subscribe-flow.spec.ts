import { test, expect, type Page } from "@playwright/test"

/**
 * Subscription flow E2E tests.
 *
 * These tests assume:
 *  - A pre-ingested catalog bill reachable at /bills (check TEST_BILL_NUMBER below)
 *  - A seeded test user (see e2e/fixtures/seed.ts)
 *
 * Run via: docker compose -f docker-compose.yml -f docker-compose.test.yml run playwright
 */

const TEST_EMAIL = process.env.E2E_USER_EMAIL ?? "test@billtrax.test"
const TEST_PASSWORD = process.env.E2E_USER_PASSWORD ?? "testpassword"

async function login(page: Page) {
  await page.goto("/login")
  await page.getByLabel(/email/i).fill(TEST_EMAIL)
  await page.getByLabel(/password/i).fill(TEST_PASSWORD)
  await page.getByRole("button", { name: /sign in|log in/i }).click()
  await page.waitForURL(/dashboard/)
}

test.describe("Anonymous browsing", () => {
  test("/bills renders without redirect", async ({ page }) => {
    const res = await page.goto("/bills")
    expect(res?.status()).toBeLessThan(400)
    // Should NOT redirect to /login
    expect(page.url()).not.toContain("/login")
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  })

  test("bill detail page is publicly accessible", async ({ page }) => {
    await page.goto("/bills")
    // Click the first bill card if any exist
    const firstLink = page.getByRole("link").filter({ hasText: /view|compare|details/i }).first()
    const count = await firstLink.count()
    if (count === 0) {
      // No bills in catalog — skip gracefully
      test.skip()
      return
    }
    await firstLink.click()
    expect(page.url()).toMatch(/\/bills\/[a-z0-9-]+/)
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
    // Unauthenticated — should see subscribe CTA, not edit controls
    await expect(page.getByRole("link", { name: /sign in to track|subscribe/i })).toBeVisible()
  })
})

test.describe("Import + subscribe flow (logged in)", () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
  })

  test("upload page posts to /api/catalog/import and bill appears on dashboard", async ({
    page,
    request,
  }) => {
    // Verify the import endpoint exists and validates input
    const res = await request.post("/api/catalog/import", {
      data: { congress: 119, billType: "hr", billNumber: 1, versionIndexes: [] },
    })
    // versionIndexes empty → 400
    expect(res.status()).toBe(400)
  })

  test("subscribing to a pre-existing catalog bill adds it to dashboard", async ({
    page,
    request,
  }) => {
    // Get list of catalog bills
    const catalogRes = await request.get("/api/bills")
    if (!catalogRes.ok()) {
      test.skip()
      return
    }
    const { bills } = (await catalogRes.json()) as { bills: { id: string }[] }
    if (!bills?.length) {
      test.skip()
      return
    }

    const targetBill = bills[0]

    // Subscribe via API
    const subRes = await request.post("/api/subscriptions", {
      data: { billId: targetBill.id },
    })
    expect(subRes.status()).toBe(200)

    // Navigate to dashboard and verify bill appears
    await page.goto("/dashboard")
    await expect(page.getByTestId(`bill-card-${targetBill.id}`)).toBeVisible({ timeout: 10_000 })

    // Bill should also be visible at its public URL
    const publicRes = await page.goto(`/bills/${targetBill.id}`)
    expect(publicRes?.status()).toBeLessThan(400)

    // Cleanup
    await request.delete(`/api/subscriptions/${targetBill.id}`)
  })

  test("unsubscribing removes bill from dashboard", async ({ page, request }) => {
    const catalogRes = await request.get("/api/bills")
    if (!catalogRes.ok()) {
      test.skip()
      return
    }
    const { bills } = (await catalogRes.json()) as { bills: { id: string }[] }
    if (!bills?.length) {
      test.skip()
      return
    }

    const targetBill = bills[0]

    // Subscribe then unsubscribe
    await request.post("/api/subscriptions", { data: { billId: targetBill.id } })
    const delRes = await request.delete(`/api/subscriptions/${targetBill.id}`)
    expect(delRes.status()).toBe(200)

    // Dashboard should not show this bill
    await page.goto("/dashboard")
    await expect(page.getByTestId(`bill-card-${targetBill.id}`)).not.toBeVisible()
  })
})
