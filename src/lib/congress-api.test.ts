import { describe, it, expect } from "vitest"
import { inferStageFromAction } from "./congress-api"

describe("inferStageFromAction", () => {
  it("returns 'introduced' for null/undefined/empty", () => {
    expect(inferStageFromAction(null)).toBe("introduced")
    expect(inferStageFromAction(undefined)).toBe("introduced")
    expect(inferStageFromAction("")).toBe("introduced")
  })

  it("maps 'Became Public Law' to law", () => {
    expect(inferStageFromAction("Became Public Law No: 119-12.")).toBe("law")
  })

  it("maps 'Presented to President' to presented", () => {
    expect(inferStageFromAction("Presented to President.")).toBe("presented")
  })

  it("maps 'Resolving differences' to conference", () => {
    expect(inferStageFromAction("Resolving differences -- House actions: agreed to House amendment.")).toBe("conference")
  })

  it("maps 'Received in the Senate' to other_chamber", () => {
    expect(inferStageFromAction("Received in the Senate and read twice.")).toBe("other_chamber")
  })

  it("maps 'Passed/agreed to in House' to passed_chamber", () => {
    expect(inferStageFromAction("Passed/agreed to in House: On passage agreed to.")).toBe("passed_chamber")
  })

  it("maps 'Passed House' to passed_chamber", () => {
    expect(inferStageFromAction("Passed House by recorded vote: 217-212.")).toBe("passed_chamber")
  })

  it("maps 'Reported by Committee' to committee", () => {
    expect(inferStageFromAction("Reported by the Committee on Appropriations. H. Rept. 119-101.")).toBe("committee")
  })

  it("maps 'Introduced in House' to introduced", () => {
    expect(inferStageFromAction("Introduced in House")).toBe("introduced")
  })

  it("prefers 'law' over 'engrossed' when both could match", () => {
    expect(inferStageFromAction("Became Public Law; previously engrossed")).toBe("law")
  })

  it("matches 'conference report' as conference", () => {
    expect(inferStageFromAction("Conference report H. Rept. 119-200 filed.")).toBe("conference")
  })

  it("matches 'enrolled' as presented", () => {
    expect(inferStageFromAction("Message on Senate action sent to the House. (Enrolled.)")).toBe("presented")
  })

  // N0 additions — conference committee handoffs
  it("maps 'House requests a conference' to conference", () => {
    expect(inferStageFromAction(
      "Message on House action received in Senate and at desk: House requests a conference."
    )).toBe("conference")
  })

  it("maps 'Returned to House from Senate with amendments' to conference", () => {
    expect(inferStageFromAction(
      "Returned to House from Senate with amendments."
    )).toBe("conference")
  })

  it("maps 'Senate insisted on its amendment' to conference", () => {
    expect(inferStageFromAction("Senate insisted on its amendment.")).toBe("conference")
  })

  // N0 additions — floor vote outcomes
  it("maps 'Failed of passage' to passed_chamber", () => {
    expect(inferStageFromAction("Failed of passage in House.")).toBe("passed_chamber")
  })

  it("maps 'Agreed to in House' to passed_chamber", () => {
    expect(inferStageFromAction("Agreed to in House without objection.")).toBe("passed_chamber")
  })

  it("maps 'Passed by recorded vote' to passed_chamber", () => {
    expect(inferStageFromAction("Passed by recorded vote: 240 - 190.")).toBe("passed_chamber")
  })

  // N0 additions — procedural calendar/floor states
  it("maps 'Held at the desk' to other_chamber", () => {
    expect(inferStageFromAction("Held at the desk.")).toBe("other_chamber")
  })

  it("maps 'Placed on Senate Legislative Calendar' to other_chamber", () => {
    expect(inferStageFromAction(
      "Read the second time. Placed on Senate Legislative Calendar under General Orders. Calendar No. 140."
    )).toBe("other_chamber")
  })

  it("maps 'Placed on the Union Calendar' to other_chamber", () => {
    expect(inferStageFromAction("Placed on the Union Calendar, Calendar No. 548.")).toBe("other_chamber")
  })

  it("maps 'Motion to proceed' to other_chamber", () => {
    expect(inferStageFromAction("Motion to proceed to consideration of measure made in Senate.")).toBe("other_chamber")
  })

  it("maps 'Cloture' procedural action to other_chamber", () => {
    expect(inferStageFromAction(
      "Cloture on the motion to proceed to the measure not invoked in Senate by Yea-Nay Vote. 54 - 45."
    )).toBe("other_chamber")
  })

  it("maps 'Star Print ordered' to other_chamber", () => {
    expect(inferStageFromAction("Star Print ordered on the bill.")).toBe("other_chamber")
  })

  // N0 additions — law stage
  it("maps 'Approved by President' to law", () => {
    expect(inferStageFromAction("Approved by President.")).toBe("law")
  })

  // Regression: 'Public Law No: 119-86' maps to law (not introduced)
  it("maps bare public-law action to law regardless of other text", () => {
    expect(inferStageFromAction("Became Public Law No: 119-86.")).toBe("law")
  })
})
