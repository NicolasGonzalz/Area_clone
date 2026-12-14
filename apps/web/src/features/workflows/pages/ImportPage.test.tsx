import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { renderRoute } from '../../../test/renderRoute'
import { server } from '../../../test/server'

const fixtures = import.meta.glob<string>('../model/__fixtures__/*', { query: '?raw', import: 'default', eager: true })
const fixture = (name: string) => fixtures[`../model/__fixtures__/${name}`]
const text = (value: string) => ({ fr: value, en: value })
const node = (type: string, name: string) => ({ type, name: text(name), description: text(name), params: {}, outputs: [] })
const catalog = {
  catalog_version: 't',
  services: [
    { id: 'weather', name: text('Météo'), auth: 'api_key', actions: [node('temp_above', 'Température au-dessus d’un seuil')], reactions: [node('get_weather', 'Obtenir la météo')] },
    { id: 'discord', name: text('Discord'), auth: 'oauth2', actions: [], reactions: [node('send_message', 'Envoyer un message')] },
    { id: 'github', name: text('GitHub'), auth: 'oauth2', actions: [], reactions: [node('create_issue', 'Créer une issue')] },
  ],
}

let created: unknown[] = []

async function upload(name: string) {
  const user = userEvent.setup()
  const { container, router } = renderRoute('/workflows/import')
  await screen.findByRole('heading', { name: 'Importer une AREA' })
  const input = container.querySelector<HTMLInputElement>('input[type=file]')!
  await user.upload(input, new File([fixture(name)], name, { type: 'application/json' }))
  return { user, router }
}

describe('ImportPage', () => {
  beforeEach(() => {
    created = []
    server.use(
      http.get('*/api/me', () => HttpResponse.json({ id: 'u1', email: 'lea@example.com', email_verified: true, created_at: '2026-12-01T00:00:00Z' })),
      http.get('*/api/about.json', () => HttpResponse.json(catalog)),
      http.get('*/api/connections', () => HttpResponse.json([{ service: 'discord', status: 'active', scopes: [], created_at: '2026-12-01T00:00:00Z' }])),
      http.post('*/api/workflows', async ({ request }) => {
        created.push(await request.json())
        return HttpResponse.json({ id: '33333333-3333-3333-3333-333333333333' }, { status: 201 })
      }),
      http.get('*/api/workflows/:id', () => new HttpResponse(null, { status: 404 })),
    )
  })

  it('importe un modèle valide avec les services de l’utilisateur', async () => {
    const { user, router } = await upload('valide-v1.json')

    expect(await screen.findByRole('heading', { name: 'Alerte chaleur' })).toBeInTheDocument()
    expect(screen.getByText('Aucune connexion nécessaire')).toBeInTheDocument()
    expect(screen.getByText('Connecté')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Importer' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/workflows/33333333-3333-3333-3333-333333333333/edit'))
    expect(created).toHaveLength(1)
    expect(created[0]).toMatchObject({ name: 'Alerte chaleur', trigger: { service: 'weather', type: 'temp_above' } })
  })

  it('nomme le service manquant et ne crée rien', async () => {
    await upload('service-manquant.json')

    expect(await screen.findByRole('alert')).toHaveTextContent("Rien n'a été créé. Services à connecter ou inconnus : GitHub.")
    expect(screen.getByRole('link', { name: 'Connecter mes services' })).toHaveAttribute('href', '/services')
    expect(screen.getByRole('button', { name: 'Importer' })).toBeDisabled()
    expect(created).toHaveLength(0)
  })

  it.each([
    ['modifie-un-octet.json', 'Ce modèle a été modifié après son export.'],
    ['structure-invalide.json', 'Ce modèle est incomplet ou mal formé.'],
    ['version-inconnue.json', "Ce modèle vient d'une version plus récente d'AREA"],
    ['pas-du-json.txt', "Ce fichier n'est pas un JSON lisible."],
  ])('refuse %s sans rien créer', async (name, message) => {
    await upload(name)

    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(screen.queryByRole('button', { name: 'Importer' })).not.toBeInTheDocument()
    expect(created).toHaveLength(0)
  })

  it('affiche un nom piégé comme du texte', async () => {
    await upload('nom-piege-xss.json')

    expect(await screen.findByRole('heading', { name: '<img src=x onerror=alert(1)>' })).toBeInTheDocument()
    expect(document.querySelector('img[src="x"]')).toBeNull()
  })
})

describe('export depuis Mes AREA', () => {
  it("télécharge un fichier sans l'identifiant de l'AREA", async () => {
    const workflow = JSON.parse(fixture('valide-v1.json')).workflow
    server.use(
      http.get('*/api/me', () => HttpResponse.json({ id: 'u1', email: 'lea@example.com', email_verified: true, created_at: '2026-12-01T00:00:00Z' })),
      http.get('*/api/about.json', () => HttpResponse.json(catalog)),
      http.get('*/api/connections', () => HttpResponse.json([])),
      http.get('*/api/workflows', () =>
        HttpResponse.json([{ id: 'w1-id', name: workflow.name, enabled: false, created_at: '2026-12-01T00:00:00Z', trigger: { service: 'weather', type: 'temp_above' } }]),
      ),
      http.get('*/api/workflows/:id/runs', () => HttpResponse.json([])),
      http.get('*/api/workflows/:id', () => HttpResponse.json({ ...workflow, id: 'w1-id', enabled: false, created_at: '2026-12-01T00:00:00Z' })),
    )
    let blob: Blob | undefined
    const createObjectURL = vi.fn((value: Blob) => {
      blob = value
      return 'blob:area'
    })
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const user = userEvent.setup()
    renderRoute('/workflows')

    await user.click(await screen.findByRole('button', { name: 'Exporter « Alerte chaleur »' }))

    await waitFor(() => expect(click).toHaveBeenCalled())
    const exported = await blob!.text()
    expect(JSON.parse(exported)).toMatchObject({ format: 'area-template', version: 1, workflow })
    expect(exported).not.toContain('w1-id')
    expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe('alerte-chaleur.area.json')
    click.mockRestore()
    vi.unstubAllGlobals()
  })
})
