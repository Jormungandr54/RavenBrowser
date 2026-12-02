// Checks every translation in src/shared/i18n/locales against the English texts:
// unknown keys, placeholders ({name}) that differ, and how much is still untranslated.
//   node scripts/check-locales.mjs          summary
//   node scripts/check-locales.mjs --missing  also list the untranslated keys
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = 'src/shared/i18n'
const parse = (file) => {
  const src = readFileSync(file, 'utf8')
  const out = {}
  // A locale can start from another one (`...es`): its texts count too.
  for (const m of src.matchAll(/^import (\w+) from '\.\/([\w-]+)'/gm))
    if (src.includes(`...${m[1]},`)) Object.assign(out, parse(join(dir, 'locales', `${m[2]}.ts`)))
  // 'key': 'text' or "text" or `text`, possibly on the next line.
  for (const m of src.matchAll(/^\s*'([^']+)':\s*\n?\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`)/gm))
    out[m[1]] = m[2].slice(1, -1)
  return out
}
const en = parse(join(dir, 'en.ts'))
const base = (k) => k.replace(/#\w+$/, '')
const bases = new Set(Object.keys(en).map(base))
const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',')
const enHoles = (k) => holes(en[k] ?? en[`${base(k)}#other`] ?? '')
const showMissing = process.argv.includes('--missing')

let problems = 0
for (const file of readdirSync(join(dir, 'locales')).filter((f) => f.endsWith('.ts') && f !== 'index.ts').sort()) {
  const loc = parse(join(dir, 'locales', file))
  const errors = []
  for (const [k, v] of Object.entries(loc)) {
    if (!bases.has(base(k))) errors.push(`unknown key ${k}`)
    // Plural forms may leave out {count} ("one file" instead of "1 file").
    else if (holes(v) !== enHoles(k) && !(k.includes('#') && holes(v) === enHoles(k).replace(/(^|,)count(,|$)/, '$1$2').replace(/^,|,$/g, '')))
      errors.push(`placeholders differ in ${k}: {${holes(v)}} vs {${enHoles(k)}}`)
  }
  const missing = [...bases].filter((b) => !(b in loc) && !Object.keys(loc).some((k) => base(k) === b))
  problems += errors.length
  console.log(`${file.padEnd(16)} ${Object.keys(loc).length} texts, ${missing.length} untranslated${errors.length ? `, ${errors.length} PROBLEMS` : ''}`)
  for (const e of errors) console.log(`   ${e}`)
  if (showMissing) for (const m of missing) console.log(`   - ${m}`)
}
process.exit(problems ? 1 : 0)
