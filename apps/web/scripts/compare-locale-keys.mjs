// Compare les clés de deux fichiers de traduction JSON (ex. fr.json et en.json).
// Usage : node scripts/compare-locale-keys.mjs fr.json en.json
import { readFileSync } from 'node:fs'

const [fileA, fileB] = process.argv.slice(2)
if (!fileA || !fileB) {
  console.error('Usage : node scripts/compare-locale-keys.mjs <fr.json> <en.json>')
  process.exit(2)
}

function flatten(obj, prefix = '') {
  const out = {}
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (value && typeof value === 'object') Object.assign(out, flatten(value, path))
    else out[path] = value
  }
  return out
}

const load = (file) => flatten(JSON.parse(readFileSync(file, 'utf8')))
const a = load(fileA)
const b = load(fileB)

const onlyIn = (x, y) => Object.keys(x).filter((k) => !(k in y))
const empty = (x) => Object.keys(x).filter((k) => String(x[k]).trim() === '')

const problems = [
  ...onlyIn(a, b).map((k) => `manque dans ${fileB} : ${k}`),
  ...onlyIn(b, a).map((k) => `manque dans ${fileA} : ${k}`),
  ...empty(a).map((k) => `valeur vide dans ${fileA} : ${k}`),
  ...empty(b).map((k) => `valeur vide dans ${fileB} : ${k}`),
]

if (problems.length === 0) {
  console.log(`OK : ${Object.keys(a).length} clés identiques dans les deux fichiers.`)
} else {
  problems.forEach((p) => console.log(p))
  process.exit(1)
}
