import { ApiError } from '../../../shared/api/client'
import { triggerKey } from './draft'
import type { Draft } from './draft'
import type { Issue } from './validate'

const pathPattern = /^(?:body\/)?(?:(trigger)|steps\[(\d+)\]|condition\.(then|else)\[(\d+)\]|(condition))(?:\.config\.(\w+)|\.(\w+))?/

function keyAt(draft: Draft, match: RegExpMatchArray) {
  if (match[1]) return triggerKey
  if (match[2] !== undefined) return draft.steps[Number(match[2])]?.key
  if (match[3]) return draft.condition?.[match[3] as 'then' | 'else'][Number(match[4])]?.key
  if (match[5]) return draft.condition?.key
  return undefined
}

export function serverIssues(error: Error | null, draft: Draft): Issue[] {
  if (!(error instanceof ApiError) || error.status !== 422) return []
  return error.details.map((detail) => {
    const path = detail.path.replace(/\//g, '.').replace(/^body\./, '')
    const match = path.match(pathPattern)
    if (!match) return { code: 'server', detail: detail.path }
    const key = keyAt(draft, match)
    const field = match[6] ?? match[7]
    return { code: key && field ? 'serverField' : 'server', key, field, detail: detail.path }
  })
}
