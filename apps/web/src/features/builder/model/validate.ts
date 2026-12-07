import { findNode } from '../../../shared/catalog/useCatalog'
import type { Catalog } from '../../../shared/catalog/useCatalog'
import { allReactions, triggerKey } from './draft'
import type { Draft } from './draft'
import { availableReferences, referencesIn } from './references'

export type IssueCode =
  | 'noName'
  | 'noTrigger'
  | 'noReaction'
  | 'required'
  | 'unknownReference'
  | 'conditionRef'
  | 'conditionValue'
  | 'server'

export type Issue = {
  code: IssueCode
  key?: string
  field?: string
  detail?: string
}

type ConfiguredNode = { key: string; service: string; type: string; config: Record<string, unknown> }

function isEmpty(value: unknown) {
  return value === undefined || value === null || String(value).trim() === ''
}

function nodeIssues(draft: Draft, catalog: Catalog | undefined, node: ConfiguredNode): Issue[] {
  const params = findNode(catalog, node.service, node.type)?.params as { required?: string[] } | undefined
  const required = (params?.required ?? [])
    .filter((field) => isEmpty(node.config[field]))
    .map((field): Issue => ({ code: 'required', key: node.key, field }))

  const known = new Set(availableReferences(draft, catalog, node.key).map((reference) => reference.path))
  const references = Object.entries(node.config).flatMap(([field, value]) =>
    referencesIn(value)
      .filter((reference) => !known.has(reference))
      .map((reference): Issue => ({ code: 'unknownReference', key: node.key, field, detail: reference })),
  )
  return [...required, ...references]
}

export function validateDraft(draft: Draft, catalog: Catalog | undefined): Issue[] {
  const issues: Issue[] = []
  if (!draft.name.trim()) issues.push({ code: 'noName' })
  if (!draft.trigger) return [...issues, { code: 'noTrigger' }]
  if (allReactions(draft).length === 0) issues.push({ code: 'noReaction' })

  issues.push(...nodeIssues(draft, catalog, { key: triggerKey, ...draft.trigger }))
  allReactions(draft).forEach((reaction) => issues.push(...nodeIssues(draft, catalog, reaction)))

  const condition = draft.condition
  if (condition) {
    const known = availableReferences(draft, catalog, condition.key).map((reference) => reference.path)
    if (!known.includes(condition.ref)) issues.push({ code: 'conditionRef', key: condition.key, field: 'ref' })
    if (condition.operator !== 'exists' && isEmpty(condition.value)) {
      issues.push({ code: 'conditionValue', key: condition.key, field: 'value' })
    }
  }
  return issues
}
