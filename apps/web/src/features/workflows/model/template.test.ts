import { describe, expect, it } from 'vitest'
import { canonicalJson, createTemplate, readTemplate, templateFileName, templateServices } from './template'
import type { WorkflowInput } from './template'

const input: WorkflowInput = {
  name: 'Alerte chaleur',
  trigger: { service: 'weather', type: 'temp_above', config: { city: 'Paris', threshold: 30 } },
  steps: [{ key: 'node_1', service: 'discord', type: 'send_message', config: { channel_id: '123456789012345678', content: '{{ trigger.temp }} °C' } }],
  condition: {
    key: 'node_2',
    ref: 'trigger.temp',
    operator: 'greater_than',
    value: '35',
    then: [{ key: 'node_3', service: 'github', type: 'create_issue', config: { repo: 'epitech/area', title: 'Canicule' } }],
    else: [],
  },
}

const serverWorkflow = { ...input, id: '11111111-1111-1111-1111-111111111111', enabled: true, created_at: '2026-12-01T00:00:00Z' }

describe('modèle des templates', () => {
  it("n'exporte que la liste blanche des champs", async () => {
    const template = await createTemplate(serverWorkflow, new Date('2026-12-14T10:00:00Z'))
    expect(template.format).toBe('area-template')
    expect(template.version).toBe(1)
    expect(template.workflow).toEqual(input)
    expect(JSON.stringify(template)).not.toMatch(/11111111|enabled|created_at/)
    expect(template.sha256).toMatch(/^[0-9a-f]{64}$/)
  })

  it('relit un template exporté', async () => {
    const template = await createTemplate(serverWorkflow)
    expect(await readTemplate(JSON.stringify(template, null, 2))).toEqual({ ok: true, workflow: input })
  })

  it("refuse un template dont un octet a changé", async () => {
    const template = await createTemplate(serverWorkflow)
    const modified = JSON.stringify(template).replace('Paris', 'Pariz')
    expect(await readTemplate(modified)).toEqual({ ok: false, error: 'modified' })
  })

  it('refuse une structure invalide', async () => {
    const template = await createTemplate(serverWorkflow)
    const broken = { ...template, workflow: { ...template.workflow, trigger: undefined } }
    expect(await readTemplate(JSON.stringify(broken))).toEqual({ ok: false, error: 'invalid' })
  })

  it("distingue un fichier qui n'est pas du JSON, pas un template, ou d'une version plus récente", async () => {
    expect(await readTemplate('pas du json')).toEqual({ ok: false, error: 'notJson' })
    expect(await readTemplate('{"name":"x"}')).toEqual({ ok: false, error: 'notTemplate' })
    const template = await createTemplate(serverWorkflow)
    expect(await readTemplate(JSON.stringify({ ...template, version: 2 }))).toEqual({ ok: false, error: 'newerVersion' })
  })

  it("ne dépend pas de l'ordre des clés", () => {
    expect(canonicalJson({ b: 1, a: [{ d: 2, c: 3 }] })).toBe(canonicalJson({ a: [{ c: 3, d: 2 }], b: 1 }))
  })

  it('liste les services et nettoie le nom du fichier', () => {
    expect(templateServices(input)).toEqual(['weather', 'discord', 'github'])
    expect(templateFileName('../Alerte été / chaleur')).toBe('alerte-ete-chaleur.area.json')
  })
})
