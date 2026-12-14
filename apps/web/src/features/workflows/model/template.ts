import type { components } from '../../../shared/api/schema'

export type WorkflowInput = components['schemas']['WorkflowInput']
type Workflow = components['schemas']['Workflow']
type Reaction = components['schemas']['Reaction']
type Condition = components['schemas']['Condition']

export const templateFormat = 'area-template'
export const templateVersion = 1
export const maxTemplateBytes = 1_000_000

export type Template = {
  format: typeof templateFormat
  version: number
  exported_at: string
  workflow: WorkflowInput
  sha256: string
}

export type TemplateError = 'tooLarge' | 'notJson' | 'notTemplate' | 'newerVersion' | 'invalid' | 'modified'
export type TemplateResult = { ok: true; workflow: WorkflowInput } | { ok: false; error: TemplateError }

const operators: Condition['operator'][] = ['equals', 'contains', 'greater_than', 'exists']

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isText = (value: unknown) => typeof value === 'string' && value.trim() !== ''

function isNode(value: unknown) {
  return isObject(value) && isText(value.service) && isText(value.type) && isObject(value.config)
}

function isReaction(value: unknown) {
  return isNode(value) && isText((value as Record<string, unknown>).key)
}

function isCondition(value: unknown) {
  if (!isObject(value)) return false
  return (
    isText(value.key) &&
    isText(value.ref) &&
    operators.includes(value.operator as Condition['operator']) &&
    (value.value === undefined || typeof value.value === 'string') &&
    Array.isArray(value.then) && value.then.every(isReaction) &&
    Array.isArray(value.else) && value.else.every(isReaction)
  )
}

function isWorkflowInput(value: unknown): value is WorkflowInput {
  if (!isObject(value)) return false
  return (
    isText(value.name) &&
    isNode(value.trigger) &&
    Array.isArray(value.steps) && value.steps.every(isReaction) &&
    (value.condition === undefined || isCondition(value.condition))
  )
}

const pickReaction = ({ key, service, type, config }: Reaction): Reaction => ({ key, service, type, config })

export function pickWorkflow({ name, trigger, steps, condition }: Workflow | WorkflowInput): WorkflowInput {
  return {
    name,
    trigger: { service: trigger.service, type: trigger.type, config: trigger.config },
    steps: steps.map(pickReaction),
    ...(condition && {
      condition: {
        key: condition.key,
        ref: condition.ref,
        operator: condition.operator,
        ...(condition.value !== undefined && { value: condition.value }),
        then: condition.then.map(pickReaction),
        else: condition.else.map(pickReaction),
      },
    }),
  }
}

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (isObject(value)) {
    const entries = Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
    return `{${entries.join(',')}}`
  }
  return JSON.stringify(value)
}

async function digest(version: number, workflow: WorkflowInput) {
  const content = canonicalJson({ format: templateFormat, version, workflow })
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(content))
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function createTemplate(workflow: Workflow | WorkflowInput, now = new Date()): Promise<Template> {
  const picked = pickWorkflow(workflow)
  return {
    format: templateFormat,
    version: templateVersion,
    exported_at: now.toISOString(),
    workflow: picked,
    sha256: await digest(templateVersion, picked),
  }
}

export async function readTemplate(text: string): Promise<TemplateResult> {
  if (new TextEncoder().encode(text).length > maxTemplateBytes) return { ok: false, error: 'tooLarge' }
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { ok: false, error: 'notJson' }
  }
  if (!isObject(data) || data.format !== templateFormat) return { ok: false, error: 'notTemplate' }
  if (!Number.isInteger(data.version) || (data.version as number) < 1) return { ok: false, error: 'invalid' }
  if ((data.version as number) > templateVersion) return { ok: false, error: 'newerVersion' }
  if (!isWorkflowInput(data.workflow) || typeof data.sha256 !== 'string') return { ok: false, error: 'invalid' }
  const workflow = pickWorkflow(data.workflow)
  if ((await digest(data.version as number, data.workflow)) !== data.sha256) return { ok: false, error: 'modified' }
  return { ok: true, workflow }
}

export function templateServices({ trigger, steps, condition }: WorkflowInput) {
  const nodes = [trigger, ...steps, ...(condition?.then ?? []), ...(condition?.else ?? [])]
  return [...new Set(nodes.map((node) => node.service))]
}

export function templateFileName(name: string) {
  const slug = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return `${slug || 'area'}.area.json`
}
