import apiClient from '../../../services/apiClient'
import type { 
	ScenarioImpact, 
	ScenarioRequest,
	PortfolioHolding,
	AssetSearchResult
} from '../types/scenario.types'

class ScenarioService {
	private readonly baseUrl = '/api/scenario'
	private readonly searchUrl = '/api/search'

	/**
	 * Calculate scenario impact on portfolio
	 * Backend will compute how portfolio would perform during historical event
	 * based on asset correlations and historical data
	 */
	async calculateScenario(request: ScenarioRequest): Promise<ScenarioImpact> {
		let response
		try {
			response = await apiClient.post<{ success: boolean, data: ScenarioImpact, error?: string }>(
				`${this.baseUrl}/calculate`,
				request
			)
		} catch (error) {
			console.error('Error calculating scenario:', error)
			throw new Error('Could not reach the analysis server. Make sure the backend is running, then try again.')
		}

		if (response.data.success && response.data.data) {
			return response.data.data
		}
		// Never show estimated numbers as if they were the user's results
		throw new Error(response.data.error || 'The scenario could not be calculated for these holdings.')
	}

	/**
	 * Get historical performance data for a specific asset during a scenario
	 */
	async getAssetHistoricalData(symbol: string, scenarioId: string) {
		try {
			const response = await apiClient.get(
				`${this.baseUrl}/asset/${symbol}/scenario/${scenarioId}`
			)
			return response.data
		} catch (error) {
			console.error('Error fetching asset historical data:', error)
			throw error
		}
	}

	async searchAssets(query: string): Promise<AssetSearchResult[]> {
		const normalized = query.trim()
		if (!normalized) return []

		try {
			const response = await apiClient.get<{ success: boolean; results: AssetSearchResult[] }>(
				`${this.searchUrl}?q=${encodeURIComponent(normalized)}`
			)

			if (response.data.success && Array.isArray(response.data.results)) {
				return response.data.results
			}

			return []
		} catch (error) {
			console.error('Error searching assets:', error)
			return []
		}
	}

	/**
	 * Convert current portfolio to holdings format for scenario calculation
	 */
	convertPortfolioToHoldings(portfolio: any): PortfolioHolding[] {
		if (!portfolio?.accounts) return []

		const holdings: PortfolioHolding[] = []
		
		portfolio.accounts.forEach((account: any) => {
			account.positions?.forEach((position: any) => {
				holdings.push({
					symbol: position.symbol || position.ticker,
					quantity: position.quantity || position.shares,
					currentValue: position.marketValue || position.value,
					assetClass: this.determineAssetClass(position.symbol || position.ticker)
				})
			})
		})

		return holdings
	}

	/**
	 * Determine asset class from symbol
	 * In production, this should be fetched from backend/database
	 */
	private determineAssetClass(symbol: string): 'stock' | 'crypto' | 'bond' | 'etf' | 'commodity' {
		const crypto = ['BTC', 'ETH', 'BITCOIN', 'ETHEREUM', 'BNB', 'SOL', 'ADA', 'DOT']
		const etf = ['SPY', 'VOO', 'VFV', 'VTI', 'QQQ', 'IVV', 'VEA', 'IEFA', 'AGG', 'BND']
		const bond = ['TLT', 'IEF', 'SHY', 'LQD', 'HYG', 'MUB', 'BOND']
		const commodity = ['GLD', 'SLV', 'USO', 'UNG', 'DBA', 'GOLD', 'SILVER']

		const upperSymbol = symbol.toUpperCase()
		
		if (crypto.some(c => upperSymbol.includes(c))) return 'crypto'
		if (etf.some(e => upperSymbol === e)) return 'etf'
		if (bond.some(b => upperSymbol === b)) return 'bond'
		if (commodity.some(c => upperSymbol === c)) return 'commodity'
		
		return 'stock'
	}
}

export default new ScenarioService()
