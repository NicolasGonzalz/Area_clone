import { beforeEach, describe, expect, it } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import axe from 'axe-core'
import { renderRoute } from '../../../test/renderRoute'
import { server } from '../../../test/server'
import { catalog, workflows } from '../../../test/fixtures'

const me = { id: 'u1', email: 'lea@example.com', email_verified: true, created_at: '2026-12-01T00:00:00Z' }

describe('BuilderPage', () => {
  beforeEach(() => {
    server.use(
      http.get('*/api/me', () => HttpResponse.json(me)),
      http.get('*/api/about.json', () => HttpResponse.json(catalog)),
    )
  })

  it('crée une AREA avec une condition et cinq réactions', async () => {
    let body: unknown
    server.use(
      http.post('*/api/workflows', async ({ request }) => {
        body = await request.json()
        return HttpResponse.json({ ...(body as object), id: 'new-id', enabled: false, created_at: '2026-12-07T00:00:00Z' }, { status: 201 })
      }),
      http.get('*/api/workflows/new-id', () => HttpResponse.json(body as object)),
    )
    const user = userEvent.setup()
    const { router } = renderRoute('/workflows/new')

    const addFrom = async (place: string, service: RegExp, node: RegExp) => {
      await user.click(screen.getByRole('button', { name: `Ajouter une étape (${place})` }))
      await user.click(screen.getByRole('button', { name: service }))
      await user.click(screen.getByRole('button', { name: node }))
    }

    await user.type(await screen.findByRole('textbox', { name: "Nom de l'AREA" }), 'Bug urgent')
    expect(screen.getByRole('heading', { name: 'Choisir un déclencheur' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^GitHub\s*\d+ déclencheur/ }))
    await user.click(screen.getByRole('button', { name: /^Issue ouverte\s*Une issue/ }))
    await user.type(screen.getByRole('textbox', { name: 'owner/repo' }), 'epitech/area')

    await user.click(screen.getByRole('button', { name: 'Ajouter une étape (la chaîne principale)' }))
    await user.click(screen.getByRole('button', { name: /Condition \(1 max\)/ }))
    const discord = /^Discord\s*\d+ réaction/
    const sendMessage = /^Envoyer un message\s*Publie/
    for (let index = 0; index < 4; index += 1) await addFrom('OUI', discord, sendMessage)
    await addFrom('NON', discord, sendMessage)

    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByText(/^12 points à corriger avant/)).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/workflows/new')

    await user.click(screen.getByRole('button', { name: /Condition · node_1/ }))
    await user.click(screen.getByRole('button', { name: /Valeur comparée/ }))
    await user.click(await screen.findByRole('option', { name: /trigger\.labels/ }))
    await user.type(screen.getByRole('textbox', { name: 'Valeur attendue' }), 'urgent')

    for (const key of ['node_2', 'node_3', 'node_4', 'node_5', 'node_6']) {
      await user.click(screen.getByRole('button', { name: new RegExp(`Réaction · ${key}(?!\\d)`) }))
      await user.type(screen.getByRole('textbox', { name: /Salon/ }), '#alertes')
      await user.click(screen.getByRole('textbox', { name: /Message/ }))
      await user.click(screen.getByRole('button', { name: 'Insérer trigger.title dans « Message »' }))
    }

    expect(screen.getByText('Workflow valide')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/workflows/new-id/edit'))
    expect(body).toMatchObject({
      name: 'Bug urgent',
      trigger: { service: 'github', type: 'issue_opened', config: { repository: 'epitech/area' } },
      steps: [],
      condition: { key: 'node_1', ref: 'trigger.labels', operator: 'contains', value: 'urgent' },
    })
    const condition = (body as { condition: { then: unknown[]; else: unknown[] } }).condition
    expect(condition.then).toHaveLength(4)
    expect(condition.else).toHaveLength(1)
    expect(condition.then[0]).toEqual({ key: 'node_2', service: 'discord', type: 'send_message', config: { channel: '#alertes', message: '{{ trigger.title }}' } })
  }, 20_000)

  it('rouvre une AREA existante sans permettre de changer son déclencheur', async () => {
    const existing = workflows[1]
    server.use(http.get(`*/api/workflows/${existing.id}`, () => HttpResponse.json(existing)))
    renderRoute(`/workflows/${existing.id}/edit`)

    expect(await screen.findByDisplayValue('Mails du prof sur Discord')).toBeInTheDocument()
    expect(screen.getByText(/Le déclencheur ne peut pas être changé/)).toBeInTheDocument()
    expect(document.title).toBe("Modifier l'AREA - AREA")
  })

  it('déplace et supprime une réaction au clavier', async () => {
    const existing = workflows[0]
    server.use(http.get(`*/api/workflows/${existing.id}`, () => HttpResponse.json(existing)))
    const user = userEvent.setup()
    renderRoute(`/workflows/${existing.id}/edit`)

    await user.click(await screen.findByRole('button', { name: /Réaction · node_2(?!\d)/ }))
    await user.click(within(screen.getByRole('group', { name: "Actions sur l'étape" })).getByRole('button', { name: 'Déplacer après' }))
    expect(screen.getByText('node_2 déplacé après.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Réaction · node_5(?!\d)/ }))
    await user.click(within(screen.getByRole('group', { name: "Actions sur l'étape" })).getByRole('button', { name: "Supprimer l'étape" }))
    expect(screen.queryByRole('button', { name: /Réaction · node_5(?!\d)/ })).not.toBeInTheDocument()
  })

  it('garde le focus dans le panneau après chaque choix, sans revenir en haut de la page', async () => {
    const user = userEvent.setup()
    renderRoute('/workflows/new')

    await user.click(await screen.findByRole('button', { name: /^GitHub\s*\d+ déclencheur/ }))
    expect(screen.getByRole('heading', { name: 'GitHub' })).toHaveFocus()
    await user.click(screen.getByRole('button', { name: /^Issue ouverte\s*Une issue/ }))
    expect(screen.getByRole('heading', { name: 'GitHub - Issue ouverte' })).toHaveFocus()

    await user.click(screen.getByRole('button', { name: 'Ajouter une étape (la chaîne principale)' }))
    expect(screen.getByRole('heading', { name: /Ajouter dans la chaîne principale/ })).toHaveFocus()
    await user.click(screen.getByRole('button', { name: /^Discord\s*\d+ réaction/ }))
    await user.click(screen.getByRole('button', { name: /^Envoyer un message\s*Publie/ }))
    expect(screen.getByRole('heading', { name: 'Discord - Envoyer un message' })).toHaveFocus()
    expect(screen.getByText('Étape sélectionnée · node_1')).toBeInTheDocument()
  })

  it('nomme la branche de chaque réaction et propose les actions en taille normale dans le panneau', async () => {
    const existing = workflows[0]
    server.use(http.get(`*/api/workflows/${existing.id}`, () => HttpResponse.json(existing)))
    const user = userEvent.setup()
    renderRoute(`/workflows/${existing.id}/edit`)

    expect(await screen.findByRole('button', { name: /Réaction · node_2 · OUI/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Réaction · node_6 · NON/ }))
    const actions = screen.getByRole('group', { name: "Actions sur l'étape" })
    expect(within(actions).getByRole('button', { name: 'Déplacer avant' })).toBeDisabled()
    await user.click(within(actions).getByRole('button', { name: "Supprimer l'étape" }))
    expect(screen.getByText('node_6 supprimé.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Réaction · node_6(?!\d)/ })).not.toBeInTheDocument()
  })

  it("supprime l'AREA après confirmation et revient à Mes AREA", async () => {
    const existing = workflows[1]
    let deleted = false
    server.use(
      http.get(`*/api/workflows/${existing.id}`, () => HttpResponse.json(existing)),
      http.delete(`*/api/workflows/${existing.id}`, () => {
        deleted = true
        return new HttpResponse(null, { status: 204 })
      }),
      http.get('*/api/workflows', () => HttpResponse.json([])),
      http.get('*/api/connections', () => HttpResponse.json([])),
    )
    const user = userEvent.setup()
    const { router } = renderRoute(`/workflows/${existing.id}/edit`)
    await user.click(await screen.findByRole('button', { name: "Supprimer l'AREA" }))
    expect(screen.getByRole('alertdialog', { name: `Supprimer « ${existing.name} » ?` })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Supprimer définitivement' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/workflows'))
    expect(deleted).toBe(true)
  })

  it("ne propose pas de supprimer une AREA pas encore enregistrée", async () => {
    renderRoute('/workflows/new')
    await screen.findByRole('textbox', { name: "Nom de l'AREA" })
    expect(screen.queryByRole('button', { name: "Supprimer l'AREA" })).not.toBeInTheDocument()
  })

  it("n'a pas de violation axe", async () => {
    const existing = workflows[0]
    server.use(http.get(`*/api/workflows/${existing.id}`, () => HttpResponse.json(existing)))
    const { container } = renderRoute(`/workflows/${existing.id}/edit`)
    await screen.findByDisplayValue('Bug urgent : alerter l’équipe')
    const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })
    expect(results.violations).toEqual([])
  })
})
