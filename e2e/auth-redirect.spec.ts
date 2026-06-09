import { test, expect } from "@playwright/test"

const TEST_EMAIL = process.env.E2E_USER_EMAIL ?? "test@billtrax.test"
const TEST_PASSWORD = process.env.E2E_USER_PASSWORD ?? "testpassword"

test.describe("Auth redirect behaviour", () => {
  test("unauthenticated user is redirected from /dashboard to /login", async ({ page }) => {
    await page.goto("/dashboard")
    await page.waitForURL(/\/login/)
    expect(page.url()).toContain("/login")
  })

  test("authenticated user on /login is redirected to /dashboard", async ({ page }) => {
    await page.goto("/login")
    await page.getByLabel(/email/i).fill(TEST_EMAIL)
    await page.getByLabel(/password/i).fill(TEST_PASSWORD)
    await page.getByRole("button", { name: /sign in|log in/i }).click()
    await page.waitForURL(/\/dashboard/)

    // Now visit /login again — should redirect back to /dashboard
    await page.goto("/login")
    await page.waitForURL(/\/dashboard/)
    expect(page.url()).toContain("/dashboard")
  })

  test("sign out clears session and protects /dashboard", async ({ page }) => {
    // Log in
    await page.goto("/login")
    await page.getByLabel(/email/i).fill(TEST_EMAIL)
    await page.getByLabel(/password/i).fill(TEST_PASSWORD)
    await page.getByRole("button", { name: /sign in|log in/i }).click()
    await page.waitForURL(/\/dashboard/)

    // Sign out via the button
    await page.getByRole("button", { name: /sign out/i }).click()
    await page.waitForURL(/^(?!.*dashboard).*$/)

    // Attempting to visit /dashboard now should redirect to /login
    await page.goto("/dashboard")
    await page.waitForURL(/\/login/)
    expect(page.url()).toContain("/login")
  })
})
