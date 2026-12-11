import { describe, expect, it } from 'vitest'
import { ApiError } from '../../../shared/api/client'
import { catalog } from '../../../test/fixtures'
import { emptyDraft, toInput } from './draft'
import type { Draft } from './draft'
import { builderReducer } from './reducer'
import type { BuilderAction } from './reducer'
import { availableReferences, referencesIn } from './references'
import { serverIssues } from './serverIssues'
import { validateDraft } from './validate'

const apply = (actions: BuilderAction[], draft: Draft = emptyDraft) => actions.reduce(builderReducer, draft)

const githubToDiscord = apply([
  { type: 'rename', name: 'Bug sur Discord' },
  { type: 'setTrigger', service: 'github', nodeType: 'issue_opened' },
  { type: 'setConfig', key: 'trigger', field: 'repository', value: 'epitech/area' },
  { type: 'addReaction', location: 'steps', service: 'discord', nodeType: 'send_message' },
])

describe('builder model', () => {
  it('donne des clés stables qui ne dépendent pas de la position', () => {
    const draft = apply(
      [
        { type: 'addReaction', location: 'steps', service: 'gmail', nodeType: 'send_mail' },
        { type: 'move', key: 'node_2', offset: -1 },
      ],
      githubToDiscord,
    )
    expect(draft.steps.map((step) => step.key)).toEqual(['node_2', 'node_1'])
  })

  it("n'impose aucun maximum de réactions", () => {
    const actions: BuilderAction[] = Array.from({ length: 8 }, () => ({
      type: 'addReaction',
      location: 'steps',
      service: 'discord',
      nodeType: 'send_message',
    }))
    expect(apply(actions, githubToDiscord).steps).toHaveLength(9)
  })

  it("n'accepte qu'une seule condition", () => {
    const draft = apply([{ type: 'addCondition' }, { type: 'addCondition' }], githubToDiscord)
    expect(draft.condition?.key).toBe('node_2')
  })

  it("ne propose que les valeurs des nœuds placés avant, jamais celles de l'autre branche", () => {
    const draft = apply(
      [
        { type: 'addCondition' },
        { type: 'addReaction', location: 'then', service: 'gmail', nodeType: 'send_mail' },
        { type: 'addReaction', location: 'else', service: 'discord', nodeType: 'send_message' },
      ],
      githubToDiscord,
    )
    const paths = availableReferences(draft, catalog, 'node_4').map((reference) => reference.path)
    expect(paths).toContain('trigger.title')
    expect(paths).toContain('node_1.message_url')
    expect(paths).not.toContain('node_3.message_id')
  })

  it('signale les champs obligatoires et les références inconnues', () => {
    const draft = apply(
      [{ type: 'setConfig', key: 'node_1', field: 'message', value: '{{ trigger.title }} {{ node_9.oops }}' }],
      githubToDiscord,
    )
    expect(validateDraft(draft, catalog)).toEqual([
      { code: 'required', key: 'node_1', field: 'channel' },
      { code: 'unknownReference', key: 'node_1', field: 'message', detail: 'node_9.oops' },
    ])
  })

  it('valide un workflow complet et produit le corps attendu par le contrat', () => {
    const draft = apply(
      [
        { type: 'setConfig', key: 'node_1', field: 'channel', value: '#alertes' },
        { type: 'setConfig', key: 'node_1', field: 'message', value: '{{ trigger.title }}' },
      ],
      githubToDiscord,
    )
    expect(validateDraft(draft, catalog)).toEqual([])
    expect(toInput(draft)).toEqual({
      name: 'Bug sur Discord',
      trigger: { service: 'github', type: 'issue_opened', config: { repository: 'epitech/area' } },
      steps: [{ key: 'node_1', service: 'discord', type: 'send_message', config: { channel: '#alertes', message: '{{ trigger.title }}' } }],
    })
  })

  it("refuse « est supérieur à » sur un texte ou avec une valeur qui n'est pas un nombre", () => {
    const withCondition = (ref: string, value: string) =>
      apply([{ type: 'addCondition' }, { type: 'updateCondition', patch: { ref, operator: 'greater_than', value } }], githubToDiscord)
    const codes = (ref: string, value: string) =>
      validateDraft(withCondition(ref, value), catalog).map((issue) => issue.code).filter((code) => code.startsWith('condition'))

    expect(codes('trigger.title', '5')).toEqual(['conditionNumberRef'])
    expect(codes('trigger.number', 'beaucoup')).toEqual(['conditionNumberValue'])
    expect(codes('trigger.number', '5')).toEqual([])
  })

  it('lit les références sans évaluer le texte', () => {
    expect(referencesIn('{{ trigger.title }} et {{constructor.prototype}}')).toEqual(['trigger.title', 'constructor.prototype'])
    expect(referencesIn(42)).toEqual([])
  })

  it('rattache une erreur 422 du serveur au bon nœud et au bon champ', () => {
    const error = new ApiError(422, {
      error: 'workflow_invalid',
      message: 'dev',
      details: [
        { path: 'steps[0].config.channel', message: 'required' },
        { path: 'steps', message: 'Il faut au moins une réaction' },
      ],
    })
    expect(serverIssues(error, githubToDiscord)).toEqual([
      { code: 'serverField', key: 'node_1', field: 'channel', detail: 'steps[0].config.channel' },
      { code: 'server', detail: 'steps' },
    ])
  })
})

describe('builder layout', () => {
  it('place la condition après la chaîne principale avec deux branches étiquetées', async () => {
    const { layoutDraft } = await import('./layout')
    const draft = apply(
      [{ type: 'addCondition' }, { type: 'addReaction', location: 'then', service: 'gmail', nodeType: 'send_mail' }],
      githubToDiscord,
    )
    const { nodes, edges } = layoutDraft(draft)
    expect(nodes.map((node) => node.id)).toEqual(['trigger', 'node_1', 'add-steps', 'node_2', 'node_3', 'add-then', 'add-else'])
    expect(edges.find((edge) => edge.target === 'node_3')).toMatchObject({ source: 'node_2', sourceHandle: 'then', label: 'then' })
    expect(edges.find((edge) => edge.target === 'add-else')).toMatchObject({ source: 'node_2', sourceHandle: 'else' })
  })

  it('propose seulement de choisir un déclencheur sur une AREA vide', async () => {
    const { layoutDraft } = await import('./layout')
    expect(layoutDraft(emptyDraft).nodes.map((node) => node.id)).toEqual(['add-trigger'])
  })
})
