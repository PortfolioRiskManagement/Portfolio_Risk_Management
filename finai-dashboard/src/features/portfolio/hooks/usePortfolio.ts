import { useState, useEffect, useMemo } from 'react'
import { useHoldings } from './useHoldings'
import { useLivePrices } from './useLivePrice'
import type {
  Account,
  PortfolioSummary,
  UserProfile,
  ContributionPlan,
  Recommendation,
  PortfolioInsight,
} from '../types/portfolio.types'
import {
  buildAccounts,
  getPortfolioSummary,
  generateRecommendations,
  generateContributionPlan,
  generateInsights,
} from '../services/portfolioService'

const PROFILE_STORAGE_KEY = 'finai_profile_v1'

/** Nothing is assumed about the user; every field comes from their investor profile. */
const EMPTY_PROFILE: UserProfile = {}

// Values earlier versions pre-filled as a sample profile. A saved profile that still has
// all of them unchanged was never edited, so those fields are dropped.
const OLD_SAMPLE_PROFILE: Partial<UserProfile> = {
  annualIncome: 75000,
  age: 32,
  province: 'ON',
  riskTolerance: 'moderate',
  investingExperience: 'intermediate',
  monthlyContributionBudget: 1200,
  lumpSumAvailable: 5000,
  hasHomePurchaseGoal: true,
  targetRetirementAge: 65,
  liquidityNeed: 'medium',
  timeHorizon: 'long',
  investmentGoal: 'growth',
  hasDebtPriority: false,
  fhsaYearOpened: 2025,
}

// Contribution numbers that used to be saved as sample defaults; drop them so holdings drive the numbers
const OLD_SAMPLE_CONTRIBUTIONS: Partial<UserProfile> = {
  tfsaContributions: 23438,
  fhsaContributionsBeforeThisYear: 7744,
  rrspContributionsThisYear: 4000,
}

function dropMatching(saved: UserProfile, sample: Partial<UserProfile>, requireAll: boolean) {
  const entries = Object.entries(sample) as [keyof UserProfile, unknown][]
  const matches = entries.filter(([key, value]) => saved[key] === value)
  if (requireAll && matches.length !== entries.length) return
  for (const [key] of matches) delete saved[key]
}

export function loadProfile(): UserProfile {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY)
    if (!raw) return EMPTY_PROFILE
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return EMPTY_PROFILE
    const saved = { ...(parsed as UserProfile) }
    dropMatching(saved, OLD_SAMPLE_CONTRIBUTIONS, false)
    dropMatching(saved, OLD_SAMPLE_PROFILE, true)
    return saved
  } catch {
    return EMPTY_PROFILE
  }
}

export function usePortfolio() {
  const { holdings, ready } = useHoldings()
  const prices = useLivePrices(holdings.map((h) => h.symbol))
  const positions = useMemo(
    () =>
      holdings.map((h) => ({
        account: h.account ?? 'PERSONAL',
        // Brokerage value when connected, otherwise live quote; entry price until the quote loads
        value: h.source === 'live' && Number.isFinite(h.value)
          ? (h.value as number)
          : (prices[h.symbol.toUpperCase()] ?? h.entry) * h.quantity,
        cost: h.entry * h.quantity,
      })),
    [holdings, prices]
  )
  const [profile, setProfile] = useState<UserProfile>(loadProfile)

  useEffect(() => {
    try {
      localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile))
    } catch {
      // ignore
    }
  }, [profile])

  // Balances come from holdings; contribution room from the profile (age, income, contribution history)
  const accounts = useMemo<Account[]>(() => buildAccounts(profile, positions), [profile, positions])
  const summary = useMemo<PortfolioSummary>(() => getPortfolioSummary(accounts), [accounts])
  const recommendations = useMemo<Recommendation[]>(() => generateRecommendations(accounts, profile), [accounts, profile])
  const contributionPlans = useMemo<ContributionPlan[]>(() => generateContributionPlan(accounts, profile), [accounts, profile])
  const insights = useMemo<PortfolioInsight[]>(() => generateInsights(accounts, profile), [accounts, profile])

  return {
    accounts,
    holdings,
    profile,
    summary,
    recommendations,
    contributionPlans,
    insights,
    /** True until we know whether a connected brokerage supplies the holdings. */
    isLoading: !ready,
    hasHoldings: holdings.length > 0,
    updateProfile: setProfile,
  }
}
