import { describe, it, expect } from "vitest"
import { classifyVersionKind } from "./version-kind"

describe("classifyVersionKind", () => {
  // --- Full-text slugs ---
  it("classifies introduced-in-house as full_text", () => {
    expect(classifyVersionKind({ version_code: "introduced-in-house", body_bytes: 50_000 })).toBe("full_text")
  })
  it("classifies introduced-in-senate as full_text", () => {
    expect(classifyVersionKind({ version_code: "introduced-in-senate", body_bytes: 50_000 })).toBe("full_text")
  })
  it("classifies engrossed-in-house as full_text", () => {
    expect(classifyVersionKind({ version_code: "engrossed-in-house", body_bytes: 50_000 })).toBe("full_text")
  })
  it("classifies enrolled-bill as full_text", () => {
    expect(classifyVersionKind({ version_code: "enrolled-bill", body_bytes: 50_000 })).toBe("full_text")
  })
  it("classifies public-law as full_text", () => {
    expect(classifyVersionKind({ version_code: "public-law", body_bytes: 50_000 })).toBe("full_text")
  })
  it("classifies reported-in-house as full_text", () => {
    expect(classifyVersionKind({ version_code: "reported-in-house", body_bytes: 50_000 })).toBe("full_text")
  })
  it("classifies reported-to-senate as full_text", () => {
    expect(classifyVersionKind({ version_code: "reported-to-senate", body_bytes: 50_000 })).toBe("full_text")
  })
  it("classifies placed-on-calendar-senate as full_text", () => {
    expect(classifyVersionKind({ version_code: "placed-on-calendar-senate", body_bytes: 50_000 })).toBe("full_text")
  })
  it("classifies reference-change-senate as full_text", () => {
    expect(classifyVersionKind({ version_code: "reference-change-senate", body_bytes: 50_000 })).toBe("full_text")
  })
  it("classifies returned-to-the-house-by-unanimous-consent as full_text", () => {
    expect(classifyVersionKind({ version_code: "returned-to-the-house-by-unanimous-consent", body_bytes: 50_000 })).toBe("full_text")
  })

  // --- Procedural amendments slugs ---
  it("classifies engrossed-amendment-senate as procedural_amendments", () => {
    expect(classifyVersionKind({ version_code: "engrossed-amendment-senate" })).toBe("procedural_amendments")
  })
  it("classifies engrossed-amendment-house as procedural_amendments", () => {
    expect(classifyVersionKind({ version_code: "engrossed-amendment-house" })).toBe("procedural_amendments")
  })
  it("classifies amendment-senate as procedural_amendments", () => {
    expect(classifyVersionKind({ version_code: "amendment-senate" })).toBe("procedural_amendments")
  })
  it("classifies amendment-house as procedural_amendments", () => {
    expect(classifyVersionKind({ version_code: "amendment-house" })).toBe("procedural_amendments")
  })
  it("classifies failed-amendment-senate as procedural_amendments", () => {
    expect(classifyVersionKind({ version_code: "failed-amendment-senate" })).toBe("procedural_amendments")
  })

  // --- Procedural summary slugs ---
  it("classifies statement-of-substance as procedural_summary", () => {
    expect(classifyVersionKind({ version_code: "statement-of-substance" })).toBe("procedural_summary")
  })
  it("classifies held-at-desk-senate as procedural_summary", () => {
    expect(classifyVersionKind({ version_code: "held-at-desk-senate" })).toBe("procedural_summary")
  })

  // --- Size-heuristic override ---
  it("downgrades full_text to kind_uncertain when body < 10 KB", () => {
    expect(classifyVersionKind({ version_code: "engrossed-in-house", body_bytes: 5_000 })).toBe("kind_uncertain")
  })
  it("downgrades full_text to kind_uncertain when section_count < 20", () => {
    expect(classifyVersionKind({ version_code: "introduced-in-house", body_bytes: 50_000, section_count: 3 })).toBe("kind_uncertain")
  })
  it("keeps full_text when body is exactly 10 KB", () => {
    expect(classifyVersionKind({ version_code: "engrossed-in-house", body_bytes: 10_000 })).toBe("full_text")
  })
  it("keeps full_text when section_count is exactly 20", () => {
    expect(classifyVersionKind({ version_code: "engrossed-in-house", body_bytes: 50_000, section_count: 20 })).toBe("full_text")
  })
  it("does NOT downgrade when no size info is provided", () => {
    expect(classifyVersionKind({ version_code: "engrossed-in-house" })).toBe("full_text")
  })
  it("procedural_amendments is immune to size heuristic", () => {
    expect(classifyVersionKind({ version_code: "engrossed-amendment-senate", body_bytes: 50_000 })).toBe("procedural_amendments")
  })

  // --- Unknown slug heuristics ---
  it("treats an unknown slug containing 'amendment' as procedural_amendments", () => {
    expect(classifyVersionKind({ version_code: "some-new-amendment-type" })).toBe("procedural_amendments")
  })
  it("classifies unknown slug with large body as full_text", () => {
    expect(classifyVersionKind({ version_code: "some-new-version-type", body_bytes: 50_000 })).toBe("full_text")
  })
  it("classifies unknown slug with small body as unknown", () => {
    expect(classifyVersionKind({ version_code: "some-new-version-type", body_bytes: 2_000 })).toBe("unknown")
  })
  it("classifies unknown slug with no size info as unknown", () => {
    expect(classifyVersionKind({ version_code: "some-new-version-type" })).toBe("unknown")
  })
  it("classifies null version_code with no size info as unknown", () => {
    expect(classifyVersionKind({ version_code: null })).toBe("unknown")
  })
  it("classifies empty string version_code as unknown", () => {
    expect(classifyVersionKind({ version_code: "" })).toBe("unknown")
  })

  // --- Slug normalization ---
  it("normalizes mixed-case input", () => {
    expect(classifyVersionKind({ version_code: "Engrossed-Amendment-Senate" })).toBe("procedural_amendments")
  })
  it("normalizes spaces in version_code", () => {
    // If someone passes the human-readable label instead of the slug, normalize it
    expect(classifyVersionKind({ version_code: "Engrossed Amendment Senate" })).toBe("procedural_amendments")
  })
  it("normalizes introduced-in-house with spaces", () => {
    expect(classifyVersionKind({ version_code: "Introduced in House", body_bytes: 50_000 })).toBe("full_text")
  })
})
