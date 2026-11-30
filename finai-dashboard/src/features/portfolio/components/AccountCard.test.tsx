// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import type { Account } from "../types/portfolio.types"
import AccountCard from "./AccountCard"

const account: Account = {
  id: "tfsa-1",
  type: "TFSA",
  name: "TFSA account",
  balance: 40000,
  gain: 0,
  gainPercent: 0,
  contributionRoom: 0,
  contributionUsed: 0,
  contributionLimit: 0,
  contributionNote: "SnapTrade does not provide CRA contribution room or contribution history.",
  roomUnknown: true,
  purpose: "Tax-Free Savings Account",
  taxBenefit: "Tax treatment is determined by the account category.",
  status: "normal",
  priority: 1,
}

describe("AccountCard", () => {
  it("shows the account balance without placeholder gain or percentage values", () => {
    render(<AccountCard account={account} />)

    expect(screen.getByText("$40,000")).toBeTruthy()
    expect(screen.queryByText(/\$0/)).toBeNull()
    expect(screen.queryByText(/0\.0%/)).toBeNull()
  })
})
