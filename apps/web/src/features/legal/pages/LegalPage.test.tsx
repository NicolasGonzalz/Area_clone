import { describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import axe from 'axe-core'
import { renderRoute } from '../../../test/renderRoute'

describe('Pages légales', () => {
  it.each([
    ['/legal-notice', 'Mentions légales', 'Mentions légales – AREA'],
    ['/privacy', 'Politique de confidentialité', 'Confidentialité – AREA'],
    ['/terms', "Conditions d'utilisation", "Conditions d'utilisation – AREA"],
  ])('%s affiche son titre et ses sections', async (path, heading, pageTitle) => {
    renderRoute(path)
    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 2 }).length).toBeGreaterThan(2)
    expect(document.title).toBe(pageTitle)
  })

  it('le pied de page de la connexion mène à la confidentialité', async () => {
    const user = userEvent.setup()
    const { router } = renderRoute('/login')
    const footer = screen.getByRole('navigation', { name: 'Informations légales' })
    expect(footer).toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: 'Confidentialité' }))
    expect(router.state.location.pathname).toBe('/privacy')
  })

  it('passe en anglais', async () => {
    const user = userEvent.setup()
    renderRoute('/privacy')
    await user.click(screen.getByRole('radio', { name: 'EN' }))
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Privacy policy')
  })

  it("n'a pas de violation axe", async () => {
    const { container } = renderRoute('/privacy')
    await screen.findByRole('heading', { level: 1 })
    const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })
    expect(results.violations).toEqual([])
  })
})
