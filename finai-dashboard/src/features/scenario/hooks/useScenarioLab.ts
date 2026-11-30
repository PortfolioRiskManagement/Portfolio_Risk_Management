import { useState, useEffect, useRef } from 'react'
import scenarioService from '../services/scenarioService'
import type { ScenarioImpact, PortfolioHolding } from '../types/scenario.types'
import { useHoldings, type Holding } from '../../portfolio/hooks/useHoldings'
import { useLivePrices } from '../../portfolio/hooks/useLivePrice'
import { useSnapTradePortfolio } from '../../portfolio/hooks/useSnapTradePortfolio'

type PortfolioViewModel = {
	totalValue: number
	accounts: Array<{
		id: string
		name: string
		positions: Array<{
			symbol: string
			quantity: number
			marketValue: number
			assetClass: PortfolioHolding['assetClass']
		}>
	}>
}

const ASSET_TYPE_MAP: Record<string, PortfolioHolding['assetClass']> = {
	stock: 'stock',
	crypto: 'crypto',
	bond: 'bond',
	etf: 'etf',
	commodity: 'commodity'
}

function inferAssetClass(type?: string): PortfolioHolding['assetClass'] {
	if (!type) return 'stock'
	const key = type.trim().toLowerCase()
	if (key === 'cash') return 'cash'
	if (key.includes('etf')) return 'etf'
	if (key.includes('crypto') || key.includes('cryptocurrency')) return 'crypto'
	if (key.includes('bond') || key.includes('fixed')) return 'bond'
	if (key.includes('commodity')) return 'commodity'
	return ASSET_TYPE_MAP[key] ?? 'stock'
}

function convertSharedHoldingToScenarioHolding(holding: Holding, price: number | undefined): PortfolioHolding {
	// Live price; what was paid until the quote loads
	const currentValue = Math.max(0, holding.quantity * (price ?? holding.entry))

	return {
		symbol: holding.symbol.toUpperCase(),
		quantity: holding.quantity,
		currentValue,
		assetClass: inferAssetClass(holding.type)
	}
}

function buildPortfolioViewModel(nextHoldings: PortfolioHolding[]): PortfolioViewModel {
	return {
		totalValue: nextHoldings.reduce((sum, h) => sum + h.currentValue, 0),
		accounts: [
			{
				id: '1',
				name: 'Unified Portfolio',
				positions: nextHoldings.map((h) => ({
					symbol: h.symbol,
					quantity: h.quantity,
					marketValue: h.currentValue,
					assetClass: h.assetClass
				}))
			}
		]
	}
}

export function useScenarioLab() {
	const { holdings: sharedHoldings } = useHoldings()
	const prices = useLivePrices(sharedHoldings.map((h) => h.symbol))
	const { data: snapTradePortfolio } = useSnapTradePortfolio()
	const [currentPortfolio, setCurrentPortfolio] = useState<PortfolioViewModel | null>(null)
	const [holdings, setHoldings] = useState<PortfolioHolding[]>([])
	const [selectedScenarioId, setSelectedScenarioId] = useState<string | null>(null)
	const [scenarioImpact, setScenarioImpact] = useState<ScenarioImpact | null>(null)
	const [isAnimating, setIsAnimating] = useState(false)
	const [isLoading, setIsLoading] = useState(false)
	const [error, setError] = useState<string | null>(null)

	// Set once the user edits the what-if portfolio, so price refreshes don't wipe their edits
	const editedRef = useRef(false)

	useEffect(() => {
		editedRef.current = false
	}, [sharedHoldings])

	// Keep Scenario Lab portfolio in sync with the shared holdings used across app pages.
	useEffect(() => {
		if (editedRef.current) return
		const scenarioHoldings = snapTradePortfolio?.holdings.length
			? snapTradePortfolio.holdings.map((holding) => ({
				symbol: holding.symbol.toUpperCase(),
				quantity: holding.quantity,
				currentValue: holding.value,
				assetClass: inferAssetClass(holding.kind),
			}))
			: sharedHoldings.map((h) => convertSharedHoldingToScenarioHolding(h, prices[h.symbol.toUpperCase()]))
		setHoldings(scenarioHoldings)
		setCurrentPortfolio(buildPortfolioViewModel(scenarioHoldings))
	}, [sharedHoldings, prices, snapTradePortfolio])

	const runScenario = async (scenarioId: string) => {
		if (!holdings.length) {
			setError('Add holdings or connect an account to run a scenario.')
			return
		}

		setIsLoading(true)
		setError(null)
		setSelectedScenarioId(scenarioId)

		try {
			const impact = await scenarioService.calculateScenario({
				holdings,
				scenarioId
			})
			
			setScenarioImpact(impact)
			setIsAnimating(true)
		} catch (err) {
			console.error('Error running scenario:', err)
			setError(err instanceof Error ? err.message : 'Failed to calculate scenario impact')
			setScenarioImpact(null)
			setIsAnimating(false)
		} finally {
			setIsLoading(false)
		}
	}

	const resetScenario = () => {
		setSelectedScenarioId(null)
		setScenarioImpact(null)
		setIsAnimating(false)
		setError(null)
	}

	const updateHoldings = (newHoldings: PortfolioHolding[]) => {
		editedRef.current = true
		setHoldings(newHoldings)
		setCurrentPortfolio(buildPortfolioViewModel(newHoldings))
	}

	return {
		currentPortfolio,
		holdings,
		selectedScenarioId,
		scenarioImpact,
		isAnimating,
		isLoading,
		error,
		runScenario,
		resetScenario,
		setIsAnimating,
		updateHoldings
	}
}
