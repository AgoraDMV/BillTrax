import { test, expect } from "@playwright/test"

const routes: { path: string; headline: RegExp }[] = [
  { path: "/", headline: /track every version|bill trax/i },
  { path: "/how-it-works", headline: /how billtrax works/i },
  { path: "/example", headline: /example comparison|see a real bill/i },
  { path: "/for/local-government", headline: /local government/i },
  { path: "/for/universities", headline: /universities|research funding/i },
  { path: "/for/industry", headline: /industry|procurement/i },
  { path: "/for/citizens", headline: /citizens|public record/i },
]

for (const { path, headline } of routes) {
  test(`${path} renders 200 with expected headline`, async ({ page }) => {
    const response = await page.goto(path)
    expect(response?.status()).toBeLessThan(400)
    await expect(page.getByRole("heading", { level: 1 })).toContainText(headline)
  })
}
