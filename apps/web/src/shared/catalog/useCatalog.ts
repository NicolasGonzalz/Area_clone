import { useQuery } from '@tanstack/react-query'
import { apiFetch } from '../api/client'
import type { components } from '../api/schema'

export type Catalog = components['schemas']['Catalog']
export type CatalogService = components['schemas']['CatalogService']
export type CatalogNode = components['schemas']['CatalogNode']
type LocalizedText = components['schemas']['LocalizedText']

export const catalogKeys = {
  all: ['catalog'] as const,
}

export function useCatalog() {
  return useQuery({
    queryKey: catalogKeys.all,
    queryFn: () => apiFetch<Catalog>('/about.json'),
    staleTime: 10 * 60 * 1000,
  })
}

export function localized(text: LocalizedText, language: string) {
  return language.startsWith('en') ? text.en : text.fr
}

export function findService(catalog: Catalog | undefined, serviceId: string) {
  return catalog?.services.find((service) => service.id === serviceId)
}

export function findNode(catalog: Catalog | undefined, serviceId: string, type: string) {
  const service = findService(catalog, serviceId)
  return [...(service?.actions ?? []), ...(service?.reactions ?? [])].find((node) => node.type === type)
}
