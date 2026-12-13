import { apiRequest } from '@/services/apiClient'
import type {
  Category,
  CategoryPayload,
  InventoryRecord,
  InventoryValuationSummary,
  PaginatedResponse,
  Product,
  ProductFilterParams,
  StockAdjustmentPayload,
  StockMovementRecord,
} from '@/types/catalog'

function buildQueryString(params: Record<string, string | number | undefined>): string {
  const qs = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      qs.set(key, String(value))
    }
  }
  const encoded = qs.toString()
  return encoded ? `?${encoded}` : ''
}

export async function fetchCategories(params?: {
  page?: number
  search?: string
  is_active?: string
}): Promise<PaginatedResponse<Category>> {
  const query = buildQueryString(params ?? {})
  return apiRequest<PaginatedResponse<Category>>(`/api/v1/categories/${query}`)
}

export async function createCategory(payload: CategoryPayload): Promise<Category> {
  return apiRequest<Category>('/api/v1/categories/', {
    method: 'POST',
    body: payload,
  })
}

export async function updateCategory(
  id: number,
  payload: Partial<CategoryPayload>,
): Promise<Category> {
  return apiRequest<Category>(`/api/v1/categories/${id}/`, {
    method: 'PATCH',
    body: payload,
  })
}

export async function deleteCategory(id: number): Promise<void> {
  await apiRequest<null>(`/api/v1/categories/${id}/`, { method: 'DELETE' })
}

export async function fetchProducts(
  params: ProductFilterParams = {},
): Promise<PaginatedResponse<Product>> {
  const query = buildQueryString({ ...params })
  return apiRequest<PaginatedResponse<Product>>(`/api/v1/products/${query}`)
}

export async function fetchProduct(id: number): Promise<Product> {
  return apiRequest<Product>(`/api/v1/products/${id}/`)
}

export async function createProduct(formData: FormData): Promise<Product> {
  return apiRequest<Product>('/api/v1/products/', {
    method: 'POST',
    body: formData,
  })
}

export async function updateProduct(id: number, formData: FormData): Promise<Product> {
  return apiRequest<Product>(`/api/v1/products/${id}/`, {
    method: 'PATCH',
    body: formData,
  })
}

export async function toggleProductActive(id: number): Promise<Product> {
  return apiRequest<Product>(`/api/v1/products/${id}/toggle-active/`, {
    method: 'POST',
    body: {},
  })
}

export async function deleteProduct(id: number): Promise<void> {
  await apiRequest<null>(`/api/v1/products/${id}/`, { method: 'DELETE' })
}

export async function importProductsCsv(file: File): Promise<{ created_count: number }> {
  const formData = new FormData()
  formData.append('file', file)
  return apiRequest<{ created_count: number }>('/api/v1/products/import-csv/', {
    method: 'POST',
    body: formData,
  })
}

export function getProductsExportCsvUrl(params: ProductFilterParams = {}): string {
  const query = buildQueryString({
    search: params.search,
    category: params.category,
    stock_status: params.stock_status,
    is_active: params.is_active,
    ordering: params.ordering,
  })
  return `/api/v1/products/export-csv/${query}`
}

export async function fetchInventoryList(params?: {
  page?: number
  search?: string
  category?: string
  stock_status?: string
}): Promise<PaginatedResponse<InventoryRecord>> {
  const query = buildQueryString(params ?? {})
  return apiRequest<PaginatedResponse<InventoryRecord>>(`/api/v1/inventory/${query}`)
}

export async function fetchInventoryValuation(): Promise<InventoryValuationSummary> {
  return apiRequest<InventoryValuationSummary>('/api/v1/inventory/valuation/')
}

export async function fetchLowStockInventory(
  page = 1,
): Promise<PaginatedResponse<InventoryRecord>> {
  return apiRequest<PaginatedResponse<InventoryRecord>>(
    `/api/v1/inventory/low-stock/?page=${page}`,
  )
}

export async function adjustInventoryStock(
  payload: StockAdjustmentPayload,
): Promise<{ inventory: InventoryRecord; movement: StockMovementRecord }> {
  return apiRequest('/api/v1/inventory/adjust/', {
    method: 'POST',
    body: payload,
  })
}

export async function fetchStockMovements(params?: {
  page?: number
  product?: number | string
  movement_type?: string
  search?: string
}): Promise<PaginatedResponse<StockMovementRecord>> {
  const query = buildQueryString(params ?? {})
  return apiRequest<PaginatedResponse<StockMovementRecord>>(
    `/api/v1/inventory/movements/${query}`,
  )
}

export async function lookupProductByBarcode(code: string): Promise<Product> {
  const query = buildQueryString({ code })
  return apiRequest<Product>(`/api/v1/products/barcode-lookup/${query}`)
}

export function getProductBarcodeLabelUrl(
  productId: number,
  options?: { copies?: number; download?: boolean },
): string {
  const query = buildQueryString({
    copies: options?.copies ?? 1,
    download: options?.download ? 'true' : undefined,
  })
  return `/api/v1/products/${productId}/barcode-label/${query}`
}
