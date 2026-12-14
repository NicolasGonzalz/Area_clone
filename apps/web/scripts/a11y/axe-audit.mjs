import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { chromium } from 'playwright'
import { createAccount, newContext, saveResults, signIn, web } from './setup.mjs'

const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
const wcagTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const channel = '1180000000000000002'
const send = (key, content) => ({ key, service: 'discord', type: 'send_message', config: { channel_id: channel, content } })
const sampleInput = {
  name: 'Pluie demain : prévenir le serveur',
  trigger: { service: 'weather', type: 'rain_tomorrow', config: { city: 'Paris' } },
  steps: [],
  condition: {
    key: 'node_1', ref: 'trigger.probability', operator: 'greater_than', value: '70',
    then: [send('node_2', 'Pluie à {{ trigger.city }}'), send('node_3', '{{ trigger.probability }} %'), send('node_4', 'Parapluie'), send('node_5', 'Bottes')],
    else: [send('node_6', 'Pas de pluie')],
  },
}
let sampleWorkflow = ''
const button = (page, name) => page.getByRole('button', { name }).first()
const pressKey = async (page, name) => {
  await button(page, name).focus()
  await page.keyboard.press('Enter')
}

const publicScreens = [
  { id: 'connexion', path: '/login' },
  { id: 'connexion, erreur', path: '/login', act: async (page, account) => {
    await page.locator('input[type=email]').fill(account.email)
    await page.locator('input[type=password]').fill('mauvais-mot-de-passe')
    await page.locator('input[type=password]').press('Enter')
    await page.getByRole('alert').first().waitFor()
  } },
  { id: 'inscription', path: '/register' },
  { id: 'inscription, erreurs', path: '/register', act: async (page) => page.locator('form button[type=submit]').click() },
  { id: 'confirmation, lien invalide', path: '/verify-email?token=faux' },
  { id: 'retour Google, erreur', path: '/auth/callback?error=access_denied' },
  { id: 'mentions légales', path: '/legal-notice' },
  { id: 'confidentialité', path: '/privacy' },
  { id: 'conditions', path: '/terms' },
  { id: 'page 404', path: '/page-inconnue' },
]

const privateScreens = [
  { id: 'Mes AREA', path: '/workflows' },
  { id: 'Mes AREA, menu ouvert', path: '/workflows', mobileOnly: true, act: async (page) => button(page, 'Menu').click() },
  { id: 'Services', path: '/services' },
  { id: 'Paramètres, compte', path: '/settings?tab=account' },
  { id: 'Paramètres, apparence', path: '/settings?tab=appearance' },
  { id: 'Paramètres, confidentialité', path: '/settings?tab=privacy' },
  { id: 'Paramètres, suppression', path: '/settings?tab=privacy', act: async (page) => {
    await button(page, /Supprimer mon compte|Delete my account/).click()
    await page.getByRole('alertdialog').waitFor()
  } },
  { id: 'Historique', path: () => sampleWorkflow.replace('/edit', '/runs') },
  { id: 'builder, choix du déclencheur', path: '/workflows/new' },
  { id: 'builder, actions d’un service', path: '/workflows/new', act: async (page) => button(page, /Météo|Weather/).click() },
  { id: 'builder, points à corriger', path: '/workflows/new', act: async (page) => {
    await button(page, /Météo|Weather/).click()
    await button(page, /Pluie prévue demain|Rain forecast/).click()
    await button(page, /^(Enregistrer|Save)$/).click()
  } },
  { id: 'builder, déclencheur', path: () => sampleWorkflow },
  { id: 'builder, réaction', path: () => sampleWorkflow, act: async (page) => pressKey(page, /node_2/) },
  { id: 'builder, condition', path: () => sampleWorkflow, act: async (page) => pressKey(page, /Condition · node_1/) },
  { id: 'builder, suppression', path: () => sampleWorkflow, act: async (page) => {
    await button(page, /Supprimer l'AREA|Delete AREA/).click()
    await page.getByRole('alertdialog').waitFor()
  } },
]

const variants = [
  { id: 'fr, clair, 1440 px', lang: 'fr', theme: 'light', width: 1440, height: 900 },
  { id: 'en, sombre, 1440 px', lang: 'en', theme: 'dark', width: 1440, height: 900 },
  { id: 'fr, clair, 375 px', lang: 'fr', theme: 'light', width: 375, height: 812 },
  { id: 'en, sombre, 375 px', lang: 'en', theme: 'dark', width: 375, height: 812 },
  { id: 'fr, sombre, 320 px', lang: 'fr', theme: 'dark', width: 320, height: 640 },
]

async function audit(page, screen, account) {
  await page.goto(`${web}${typeof screen.path === 'function' ? screen.path() : screen.path}`)
  await page.waitForLoadState('networkidle')
  if (screen.act) await screen.act(page, account)
  await page.waitForTimeout(300)
  await page.addScriptTag({ content: axeSource })
  const result = await page.evaluate((tags) => window.axe.run(document, { runOnly: { type: 'tag', values: tags } }), wcagTags)
  const facts = await page.evaluate(() => ({
    title: document.title,
    lang: document.documentElement.lang,
    h1: document.querySelectorAll('h1').length,
    main: document.querySelectorAll('main').length,
    overflow: document.documentElement.scrollWidth > window.innerWidth,
  }))
  const problems = result.violations.map((violation) => `${violation.id} (${violation.nodes.length})`)
  if (facts.h1 !== 1) problems.push(`${facts.h1} h1`)
  if (facts.main !== 1) problems.push(`${facts.main} main`)
  if (facts.overflow) problems.push('défilement horizontal')
  if (!facts.title.endsWith('- AREA')) problems.push(`titre « ${facts.title} »`)
  return problems
}

const browser = await chromium.launch()
const account = await createAccount('audit')
const rows = []
for (const variant of variants) {
  const context = await newContext(browser, variant)
  const page = await context.newPage()
  for (const screen of publicScreens) rows.push([screen.id, variant.id, await audit(page, screen, account)])
  await signIn(page, account)
  if (!sampleWorkflow) {
    const response = await page.request.post(`${web}/api/workflows`, { data: sampleInput, headers: { Origin: web } })
    sampleWorkflow = `/workflows/${(await response.json()).id}/edit`
  }
  for (const screen of privateScreens) {
    if (screen.mobileOnly && variant.width > 1000) continue
    rows.push([screen.id, variant.id, await audit(page, screen, account)])
  }
  await context.close()
}
await browser.close()

const clean = rows.filter(([, , problems]) => problems.length === 0).length
saveResults('axe', 'Audit axe-core du client web', [
  `axe-core, tags ${wcagTags.join(', ')}. ${rows.length} contrôles, ${clean} sans aucun problème.`,
  '',
  '| Écran | Variante | Résultat |',
  '|---|---|---|',
  ...rows.map(([screen, variant, problems]) => `| ${screen} | ${variant} | ${problems.length ? problems.join(', ') : '0'} |`),
])
