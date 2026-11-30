// Purpose: Verify the dashboard's platform count and asset-type labels (both were wrong before this test).
import { describe, expect, it } from "vitest"

import { TYPE_STYLES, countPlatforms } from "./DashboardPage"

describe("countPlatforms", () => {
  it("counts each platform the holdings are on once", () => {
    const holdings = [{ platform: "Wealthsimple" }, { platform: "Questrade" }, { platform: "Questrade" }, { platform: "Coinbase" }]

    expect(countPlatforms(holdings)).toBe(3)
  })

  it("ignores case, spaces and missing platforms", () => {
    expect(countPlatforms([{ platform: "Wealthsimple" }, { platform: " wealthsimple " }, {}, { platform: "" }])).toBe(1)
  })

  it("is zero for no holdings", () => {
    expect(countPlatforms([])).toBe(0)
  })
})

describe("TYPE_STYLES", () => {
  it.each(["stock", "etf", "crypto", "cash", "bond", "commodity", "other"])("has a capitalised label and a colour for %s", (type) => {
    const style = TYPE_STYLES[type]

    expect(style.label[0]).toBe(style.label[0].toUpperCase())
    expect(style.bar).toMatch(/^bg-/)
  })
})
