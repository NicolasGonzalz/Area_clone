import { findNode } from '../../../shared/catalog/useCatalog'
import type { Catalog } from '../../../shared/catalog/useCatalog'
import { locate, triggerKey } from './draft'
import type { Draft, Reaction } from './draft'

export type ReferenceOption = {
  path: string
  type: 'string' | 'number' | 'boolean'
  description: { fr: string; en: string }
}

const referencePattern = /\{\{\s*([a-z][a-z0-9_]*\.[A-Za-z0-9_]+)\s*\}\}/g

export function referencesIn(value: unknown) {
  if (typeof value !== 'string') return []
  return [...value.matchAll(referencePattern)].map((match) => match[1])
}

function outputsOf(catalog: Catalog | undefined, prefix: string, node: { service: string; type: string }) {
  return (findNode(catalog, node.service, node.type)?.outputs ?? []).map((output) => ({
    path: `${prefix}.${output.key}`,
    type: output.type,
    description: output.description,
  }))
}

function reactionOutputs(catalog: Catalog | undefined, reactions: Reaction[]) {
  return reactions.flatMap((reaction) => outputsOf(catalog, reaction.key, reaction))
}

export function availableReferences(draft: Draft, catalog: Catalog | undefined, key: string): ReferenceOption[] {
  if (key === triggerKey || !draft.trigger) return []
  const fromTrigger = outputsOf(catalog, triggerKey, draft.trigger)
  if (key === draft.condition?.key) return [...fromTrigger, ...reactionOutputs(catalog, draft.steps)]

  const position = locate(draft, key)
  if (!position) return fromTrigger
  if (position.location === 'steps') {
    return [...fromTrigger, ...reactionOutputs(catalog, draft.steps.slice(0, position.index))]
  }
  const branch = draft.condition?.[position.location] ?? []
  return [
    ...fromTrigger,
    ...reactionOutputs(catalog, draft.steps),
    ...reactionOutputs(catalog, branch.slice(0, position.index)),
  ]
}
