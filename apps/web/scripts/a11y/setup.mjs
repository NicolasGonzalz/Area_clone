import { mkdirSync, writeFileSync } from 'node:fs'

export const web = process.env.WEB_URL ?? 'http://localhost:5173'
const api = process.env.API_URL ?? 'http://localhost:8080'
const mailpit = process.env.MAILPIT_URL ?? 'http://localhost:8025'

const postJson = (path, body) =>
  fetch(`${api}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

export async function createAccount(prefix) {
  const email = `${prefix}.${Date.now()}@example.com`
  const password = 'motdepasse-solide'
  await postJson('/auth/register', { email, password, accepted_terms: true })
  const search = await (await fetch(`${mailpit}/api/v1/search?query=to:${encodeURIComponent(email)}`)).json()
  const message = await (await fetch(`${mailpit}/api/v1/message/${search.messages[0].ID}`)).json()
  const token = message.Text.match(/token=([\w-]+)/)[1]
  await postJson('/auth/verify-email', { token })
  return { email, password }
}

export async function signIn(page, { email, password }) {
  await page.goto(`${web}/login`)
  await page.locator('input[type=email]').fill(email)
  await page.locator('input[type=password]').fill(password)
  await page.locator('input[type=password]').press('Enter')
  await page.waitForURL('**/workflows')
}

export async function newContext(browser, { lang, theme = 'light', width = 1440, height = 900 }) {
  const context = await browser.newContext({ viewport: { width, height } })
  await context.addInitScript((settings) => {
    localStorage.setItem('area.lang', settings.lang)
    localStorage.setItem('area.theme', settings.theme)
  }, { lang, theme })
  return context
}

export function saveResults(name, title, lines) {
  const folder = new URL('./results/', import.meta.url)
  mkdirSync(folder, { recursive: true })
  const date = new Date().toLocaleDateString('fr-FR')
  const text = [`# ${title}`, '', `Résultat du ${date}, généré par \`npm run a11y:${name}\`. Ne pas modifier à la main.`, '', ...lines, '']
  writeFileSync(new URL(`${name}.md`, folder), text.join('\n'))
  console.log(lines.join('\n'))
}
