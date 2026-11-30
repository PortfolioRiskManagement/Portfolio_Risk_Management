// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import type { Account } from "../types/portfolio.types"
import PortfolioStructureCharts from "./PortfolioStructureCharts"

function account(
  id: string,
  type: Account["type"],
  balance: number,
  roomUnknown = false,
): Account {
  return {
    id,
    type,
    name: `${type} account`,
    balance,
    gain: 0,
    gainPercent: 0,
    contributionRoom: 0,
    contributionUsed: 0,
    contributionLimit: 0,
    roomUnknown,
    purpose: "",
    taxBenefit: "",
    status: "normal",
    priority: 1,
  }
}

describe("PortfolioStructureCharts contribution room", () => {
  it("aggregates registered-account balances and does not present cash accounts as room", () => {
    render(
      <PortfolioStructureCharts
        accounts={[
          account("tfsa-1", "TFSA", 1000, true),
          account("tfsa-2", "TFSA", 500, true),
          account("fhsa-1", "FHSA", 2000, true),
          account("rrsp-1", "RRSP", 3000, true),
          account("cash-1", "CASH", 100, true),
          account("cash-2", "CHECKING", 200, true),
          account("cash-3", "SAVINGS", 300, true),
          account("personal-1", "PERSONAL", 400),
        ]}
      />,
    )

    expect(screen.getByText("$1,500")).toBeTruthy()
    expect(screen.getAllByText("$2,000")).toHaveLength(2)
    expect(screen.getAllByText("$3,000")).toHaveLength(2)
    expect(screen.getAllByText("Contribution room unavailable from SnapTrade")).toHaveLength(3)
    expect(screen.queryByText("Annual Limit")).toBeNull()
    expect(screen.queryByText("CASH")).toBeNull()
    expect(screen.queryByText("CHECKING")).toBeNull()
    expect(screen.queryByText("SAVINGS")).toBeNull()
  })

  it("shows usage only when contribution-room inputs are known", () => {
    render(
      <PortfolioStructureCharts
        accounts={[
          {
            ...account("tfsa-1", "TFSA", 5000),
            contributionUsed: 2000,
            contributionRoom: 3000,
            contributionLimit: 5000,
          },
        ]}
      />,
    )

    expect(screen.getByText("Annual Limit")).toBeTruthy()
    expect(screen.getByText("$2,000")).toBeTruthy()
    expect(screen.getAllByText("No linked account")).toHaveLength(2)
  })
})
