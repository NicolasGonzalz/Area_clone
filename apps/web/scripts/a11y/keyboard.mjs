import { chromium } from 'playwright'
import { createAccount, newContext, saveResults, signIn, web } from './setup.mjs'

const labels = {
  fr: {
    name: "Nom de l'AREA", weather: /^Météo/, rain: /^Pluie prévue demain/, addMain: 'Ajouter une étape (la chaîne principale)',
    condition: /^Condition \(1 max\)/, ref: /^Choisir… Valeur comparée|Valeur comparée$/, operator: /Comparaison$/, value: 'Valeur attendue',
    greater: /supérieur/, addYes: 'Ajouter une étape (OUI)', addNo: 'Ajouter une étape (NON)', send: /^Envoyer un message/,
    insert: /^Insérer trigger\.probability/, save: /^Enregistrer$/, saved: 'AREA enregistrée.',
  },
  en: {
    name: 'AREA name', weather: /^Weather/, rain: /^Rain forecast/, addMain: 'Add a step (the main chain)',
    condition: /^Condition \(1 max\)/, ref: /Compared value$/, operator: /Comparison$/, value: 'Expected value',
    greater: /greater/, addYes: 'Add a step (YES)', addNo: 'Add a step (NO)', send: /^Send a message/,
    insert: /^Insert trigger\.probability/, save: /^Save$/, saved: 'AREA saved.',
  },
}

const results = []
const check = (name, ok, detail = '') => results.push({ name, ok, detail })

function keyboard(page) {
  const focused = () => page.evaluate(() => {
    const element = document.activeElement
    if (element === document.body) return ''
    const labelledBy = element.getAttribute('aria-labelledby')?.split(' ').map((id) => document.getElementById(id)?.textContent ?? '').join(' ')
    const name = element.getAttribute('aria-label') || labelledBy || element.labels?.[0]?.textContent || element.textContent || ''
    return `${element.getAttribute('role') ?? element.tagName.toLowerCase()}|${name.trim().replace(/\s+/g, ' ')}`
  })
  const nameOf = async () => (await focused()).split('|').slice(1).join('|')
  const matches = (name, want) => (typeof want === 'string' ? name.startsWith(want) : want.test(name))

  const tabTo = async (want, max = 80) => {
    for (let i = 0; i < max; i += 1) {
      await page.keyboard.press('Tab')
      if (matches(await nameOf(), want)) return
    }
    throw new Error(`non atteint avec Tab : ${want}`)
  }
  return {
    focused, nameOf, tabTo,
    press: async (want) => { await tabTo(want); await page.keyboard.press('Enter'); await page.waitForTimeout(150) },
    type: async (want, text) => { await tabTo(want); await page.keyboard.type(text) },
    choose: async (want, option) => {
      await tabTo(want)
      await page.keyboard.press('Enter')
      for (let i = 0; i < 15; i += 1) {
        await page.waitForTimeout(50)
        if (option.test(await nameOf())) return page.keyboard.press('Enter')
        await page.keyboard.press('ArrowDown')
      }
      throw new Error(`option introuvable : ${option}`)
    },
  }
}

async function buildArea(browser, account, lang) {
  const t = labels[lang]
  const context = await newContext(browser, { lang })
  const page = await context.newPage()
  let body = null
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/api/workflows')) body = request.postDataJSON()
  })
  await signIn(page, account)
  await page.goto(`${web}/workflows/new`)
  await page.waitForLoadState('networkidle')
  const k = keyboard(page)

  try {
    await k.type(t.name, 'Pluie')
    await k.press(t.weather)
    await k.press(t.rain)
    check(`${lang} : après le choix du déclencheur, le focus reste dans le panneau`, (await k.nameOf()).startsWith(lang === 'fr' ? 'Météo -' : 'Weather -'))
    await k.type('city', 'Paris')
    await k.press(t.addMain)
    await k.press(t.condition)
    await k.choose(t.ref, /trigger\.probability/)
    await k.choose(t.operator, t.greater)
    await k.type(t.value, '70')
    for (const [branch, text] of [[t.addYes, 'Pluie demain :'], [t.addNo, 'Pas de pluie.']]) {
      await k.press(branch)
      await k.press(/^Discord/)
      await k.press(t.send)
      await k.type('channel_id', '1180000000000000002')
      await k.type('content', text)
      if (branch === t.addYes) await k.press(t.insert)
    }
    await k.press(t.save)
    await page.waitForURL('**/edit', { timeout: 5000 })
    await page.waitForTimeout(500)
    const status = await page.locator('[role=status]').first().textContent()
    const reactions = body?.condition ? [...body.condition.then, ...body.condition.else] : []
    check(`${lang} : AREA créée au clavier seul, avec condition, réactions OUI et NON`, Boolean(body?.condition) && reactions.length === 2)
    check(`${lang} : valeur {{ trigger.probability }} insérée au clavier`, body?.condition?.then[0]?.config.content.includes('{{ trigger.probability }}'))
    check(`${lang} : enregistrement annoncé, focus gardé sur Enregistrer`, status === t.saved && t.save.test(await k.nameOf()), status)
  } catch (error) {
    check(`${lang} : création d'une AREA au clavier`, false, String(error).split('\n')[0])
  }
  await context.close()
}

async function pages(browser, account) {
  const context = await newContext(browser, { lang: 'fr' })
  const page = await context.newPage()
  const k = keyboard(page)
  await signIn(page, account)

  await page.goto(`${web}/workflows`)
  await page.getByRole('heading', { level: 1 }).waitFor()
  await page.keyboard.press('Tab')
  check('1er Tab : lien « Aller au contenu »', (await k.nameOf()) === 'Aller au contenu')
  await page.keyboard.press('Enter')
  check('Entrée : le focus passe sur le contenu principal', (await k.focused()).startsWith('main|'))
  await k.tabTo(/^Activer|^Désactiver/)
  const before = await page.evaluate(() => document.activeElement.checked)
  await page.keyboard.press('Space')
  await page.waitForTimeout(300)
  check('Espace bascule l’interrupteur d’une AREA', before !== await page.evaluate(() => document.activeElement.checked))

  await page.goto(`${web}/settings?tab=account`)
  await page.waitForLoadState('networkidle')
  await k.tabTo('Compte')
  await page.keyboard.press('ArrowRight')
  check('Flèche droite : onglet suivant (Apparence)', (await k.nameOf()) === 'Apparence' && page.url().includes('tab=appearance'))
  await page.keyboard.press('ArrowRight')
  await k.tabTo('Supprimer mon compte')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(200)
  const inDialog = () => page.evaluate(() => Boolean(document.activeElement.closest('[role=alertdialog]')))
  check('la boîte de dialogue prend le focus', await inDialog())
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('Tab')
  check('Tab reste dans la boîte de dialogue', await inDialog())
  await page.keyboard.press('Escape')
  await page.waitForTimeout(200)
  check('Échap ferme et rend le focus au bouton', (await k.nameOf()) === 'Supprimer mon compte')

  await page.goto(`${web}/settings?tab=appearance`)
  await page.waitForLoadState('networkidle')
  await k.tabTo(/^Système$|^Clair$|^Sombre$/)
  while ((await k.nameOf()) !== 'Sombre') await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Space')
  check('flèches puis Espace : thème sombre appliqué', await page.evaluate(() => document.documentElement.dataset.theme === 'dark'))
  await context.close()
}

const browser = await chromium.launch()
const account = await createAccount('clavier')
for (const lang of ['fr', 'en']) await buildArea(browser, account, lang)
await pages(browser, account)
await browser.close()

saveResults('keyboard', 'Parcours clavier du client web', [
  `${results.filter((result) => result.ok).length} / ${results.length} étapes réussies.`,
  '',
  ...results.map(({ name, ok, detail }) => `- ${ok ? 'OK' : 'ÉCHEC'} : ${name}${detail && !ok ? ` (${detail})` : ''}`),
])
process.exitCode = results.every((result) => result.ok) ? 0 : 1
