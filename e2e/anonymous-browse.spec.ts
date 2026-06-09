import { test, expect } from "@playwright/test"

test.describe("anonymous browse", () => {
  test("catalog page renders without redirect", async ({ page }) => {
    const response = await page.goto("/bills")
    expect(response?.status()).toBeLessThan(400)
    // Not redirected to /login
    expect(page.url()).not.toContain("/login")
  })

  test("bill detail shows Subscribe CTA, no notes/topics buttons", async ({ page }) => {
    // Navigate to catalog first
    await page.goto("/bills")

    // If there are any bill cards, click the first one
    const firstCard = page.locator("a[href^='/bills/']").first()
    const hasCards = await firstCard.count() > 0

    if (hasCards) {
      await firstCard.click()
      await page.waitForLoadState("networkidle")

      // Should not be redirected
      expect(page.url()).not.toContain("/login")

      // Subscribe CTA should be visible
      await expect(page.getByRole("link", { name: /subscribe/i })).toBeVisible()

      // Write actions should not be present
      await expect(page.getByRole("link", { name: /upload new version/i })).not.toBeVisible()
      await expect(page.getByRole("button", { name: /tag topic/i })).not.toBeVisible()
    } else {
      // No bills ingested yet — just verify the catalog rendered
      await expect(page.getByText(/no bills yet|bill catalog/i)).toBeVisible()
    }
  })

  test("/bills does not require auth", async ({ page }) => {
    await page.goto("/bills")
    expect(page.url()).not.toContain("/login")
  })
})
