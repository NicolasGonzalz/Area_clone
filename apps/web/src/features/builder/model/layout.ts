import type { Edge, Node } from '@xyflow/react'
import { triggerKey } from './draft'
import type { Draft, Location, Reaction } from './draft'

export type StepNodeData = {
  nodeKey: string
  service: string
  type: string
  isTrigger: boolean
  location: Location | null
  canMoveBefore: boolean
  canMoveAfter: boolean
}
export type AddNodeData = { location: Location | 'trigger' }
export type ConditionNodeData = { nodeKey: string }

export type FlowNode = Node<StepNodeData, 'step'> | Node<AddNodeData, 'add'> | Node<ConditionNodeData, 'condition'>

const columnGap = 300
const branchGap = 140

const addId = (location: Location | 'trigger') => `add-${location}`

function edge(source: string, target: string, extra: Partial<Edge> = {}): Edge {
  return { id: `${source}->${target}`, source, target, type: 'smoothstep', domAttributes: { 'aria-hidden': true }, ...extra }
}

function chain(reactions: Reaction[], start: { x: number; y: number }, location: Location) {
  const nodes: FlowNode[] = reactions.map((reaction, index) => ({
    id: reaction.key,
    type: 'step',
    position: { x: start.x + index * columnGap, y: start.y },
    data: {
      nodeKey: reaction.key,
      service: reaction.service,
      type: reaction.type,
      isTrigger: false,
      location,
      canMoveBefore: index > 0,
      canMoveAfter: index < reactions.length - 1,
    },
  }))
  const add: FlowNode = {
    id: addId(location),
    type: 'add',
    position: { x: start.x + reactions.length * columnGap, y: start.y + 18 },
    data: { location },
  }
  const ids = [...nodes.map((node) => node.id), add.id]
  const edges = ids.slice(1).map((id, index) => edge(ids[index], id, id === add.id ? { className: 'flow-edge-add' } : {}))
  return { nodes: [...nodes, add], edges, firstId: ids[0], lastX: add.position.x }
}

export function layoutDraft(draft: Draft): { nodes: FlowNode[]; edges: Edge[] } {
  if (!draft.trigger) {
    return { nodes: [{ id: addId('trigger'), type: 'add', position: { x: 0, y: 18 }, data: { location: 'trigger' } }], edges: [] }
  }

  const trigger: FlowNode = {
    id: triggerKey,
    type: 'step',
    position: { x: 0, y: 0 },
    data: { nodeKey: triggerKey, service: draft.trigger.service, type: draft.trigger.type, isTrigger: true, location: null, canMoveBefore: false, canMoveAfter: false },
  }
  const steps = chain(draft.steps, { x: columnGap, y: 0 }, 'steps')
  const nodes: FlowNode[] = [trigger, ...steps.nodes]
  const edges: Edge[] = [edge(triggerKey, steps.firstId), ...steps.edges]

  const condition = draft.condition
  if (!condition) return { nodes, edges }

  const conditionX = steps.lastX + columnGap * 0.6
  nodes.push({ id: condition.key, type: 'condition', position: { x: conditionX, y: 0 }, data: { nodeKey: condition.key } })
  edges.push(edge(addId('steps'), condition.key))

  for (const [branch, offset] of [['then', -branchGap], ['else', branchGap]] as const) {
    const branchChain = chain(condition[branch], { x: conditionX + columnGap, y: offset }, branch)
    nodes.push(...branchChain.nodes)
    edges.push(edge(condition.key, branchChain.firstId, { sourceHandle: branch, label: branch, className: `flow-edge-${branch}` }))
    edges.push(...branchChain.edges)
  }
  return { nodes, edges }
}
