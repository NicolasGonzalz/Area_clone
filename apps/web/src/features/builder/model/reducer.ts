import { locate, nextKey, reactionsAt, triggerKey } from './draft'
import type { Condition, Draft, Location, Reaction } from './draft'

export type BuilderAction =
  | { type: 'rename'; name: string }
  | { type: 'setTrigger'; service: string; nodeType: string }
  | { type: 'addReaction'; location: Location; service: string; nodeType: string }
  | { type: 'addCondition' }
  | { type: 'updateCondition'; patch: Partial<Pick<Condition, 'ref' | 'operator' | 'value'>> }
  | { type: 'setConfig'; key: string; field: string; value: unknown }
  | { type: 'move'; key: string; offset: -1 | 1 }
  | { type: 'remove'; key: string }
  | { type: 'reset'; draft: Draft }

function withReactions(draft: Draft, location: Location, reactions: Reaction[]): Draft {
  if (location === 'steps') return { ...draft, steps: reactions }
  if (!draft.condition) return draft
  return { ...draft, condition: { ...draft.condition, [location]: reactions } }
}

function updateReaction(draft: Draft, key: string, update: (reaction: Reaction) => Reaction): Draft {
  const position = locate(draft, key)
  if (!position) return draft
  const reactions = reactionsAt(draft, position.location).map((reaction) => (reaction.key === key ? update(reaction) : reaction))
  return withReactions(draft, position.location, reactions)
}

export function builderReducer(draft: Draft, action: BuilderAction): Draft {
  switch (action.type) {
    case 'rename':
      return { ...draft, name: action.name }
    case 'setTrigger':
      return { ...draft, trigger: { service: action.service, type: action.nodeType, config: {} } }
    case 'addReaction': {
      const reaction = { key: nextKey(draft), service: action.service, type: action.nodeType, config: {} }
      return withReactions(draft, action.location, [...reactionsAt(draft, action.location), reaction])
    }
    case 'addCondition':
      if (draft.condition) return draft
      return { ...draft, condition: { key: nextKey(draft), ref: '', operator: 'contains', value: '', then: [], else: [] } }
    case 'updateCondition':
      return draft.condition ? { ...draft, condition: { ...draft.condition, ...action.patch } } : draft
    case 'setConfig': {
      const setField = <T extends { config: Record<string, unknown> }>(node: T) => ({
        ...node,
        config: { ...node.config, [action.field]: action.value },
      })
      if (action.key === triggerKey) return draft.trigger ? { ...draft, trigger: setField(draft.trigger) } : draft
      return updateReaction(draft, action.key, setField)
    }
    case 'move': {
      const position = locate(draft, action.key)
      if (!position) return draft
      const reactions = [...reactionsAt(draft, position.location)]
      const target = position.index + action.offset
      if (target < 0 || target >= reactions.length) return draft
      ;[reactions[position.index], reactions[target]] = [reactions[target], reactions[position.index]]
      return withReactions(draft, position.location, reactions)
    }
    case 'remove': {
      if (draft.condition?.key === action.key) return { ...draft, condition: null }
      const position = locate(draft, action.key)
      if (!position) return draft
      const reactions = reactionsAt(draft, position.location).filter((reaction) => reaction.key !== action.key)
      return withReactions(draft, position.location, reactions)
    }
    case 'reset':
      return action.draft
  }
}
