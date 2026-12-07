import type { components } from '../../../shared/api/schema'

export type Workflow = components['schemas']['Workflow']
export type WorkflowInput = components['schemas']['WorkflowInput']
export type Trigger = components['schemas']['Trigger']
export type Reaction = components['schemas']['Reaction']
export type Condition = components['schemas']['Condition']
export type Operator = Condition['operator']
export type Location = 'steps' | 'then' | 'else'

export type Draft = {
  name: string
  trigger: Trigger | null
  steps: Reaction[]
  condition: Condition | null
}

export const triggerKey = 'trigger'

export const emptyDraft: Draft = { name: '', trigger: null, steps: [], condition: null }

export function fromWorkflow(workflow: Workflow): Draft {
  return { name: workflow.name, trigger: workflow.trigger, steps: workflow.steps, condition: workflow.condition ?? null }
}

export function toInput(draft: Draft): WorkflowInput {
  if (!draft.trigger) throw new Error('A workflow needs a trigger')
  return {
    name: draft.name.trim(),
    trigger: draft.trigger,
    steps: draft.steps,
    ...(draft.condition ? { condition: draft.condition } : {}),
  }
}

export function reactionsAt(draft: Draft, location: Location) {
  return location === 'steps' ? draft.steps : (draft.condition?.[location] ?? [])
}

export function allReactions(draft: Draft) {
  return [...draft.steps, ...(draft.condition?.then ?? []), ...(draft.condition?.else ?? [])]
}

export function locate(draft: Draft, key: string) {
  for (const location of ['steps', 'then', 'else'] as const) {
    const index = reactionsAt(draft, location).findIndex((reaction) => reaction.key === key)
    if (index !== -1) return { location, index }
  }
  return null
}

export function nextKey(draft: Draft) {
  const used = new Set([...allReactions(draft).map((reaction) => reaction.key), draft.condition?.key])
  let number = 1
  while (used.has(`node_${number}`)) number += 1
  return `node_${number}`
}
