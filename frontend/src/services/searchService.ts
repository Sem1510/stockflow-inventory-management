import { apiRequest } from '@/services/apiClient'

export type GlobalSearchEntityType =
  | 'product'
  | 'customer'
  | 'supplier'
  | 'invoice'
  | 'purchase'

export interface GlobalSearchResultItem {
  type: GlobalSearchEntityType
  id: number
  title: string
  subtitle: string
  url: string
}

export interface GlobalSearchResponse {
  query: string
  results: GlobalSearchResultItem[]
}

export async function fetchGlobalSearch(query: string): Promise<GlobalSearchResponse> {
  const qs = new URLSearchParams({ q: query })
  return apiRequest<GlobalSearchResponse>(`/api/v1/search/?${qs.toString()}`)
}
