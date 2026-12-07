import type { TFunction } from 'i18next'
import { findNode, findService, localized } from '../../../shared/catalog/useCatalog'
import type { Catalog } from '../../../shared/catalog/useCatalog'
import type { Issue } from './validate'

export function serviceName(catalog: Catalog | undefined, serviceId: string, language: string) {
  const service = findService(catalog, serviceId)
  return service ? localized(service.name, language) : serviceId
}

export function nodeName(catalog: Catalog | undefined, serviceId: string, type: string, language: string) {
  const node = findNode(catalog, serviceId, type)
  return node ? localized(node.name, language) : type
}

export function issueMessage(issue: Issue, t: TFunction) {
  return t(`builder.issues.${issue.code}`, { key: issue.key, field: issue.field, detail: issue.detail })
}
