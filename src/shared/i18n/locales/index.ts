// Every translation, by language code. English (../en.ts) is the base and isn't listed.
// To add a language: copy a file here, translate it, list it below and in LANGUAGES (../index.ts),
// then run `node scripts/check-locales.mjs`.
import type { Locale } from '..'
import ca from './ca'
import es from './es'
import es419 from './es-419'
import eu from './eu'
import fr from './fr'
import ocAranes from './oc-aranes'

export const LOCALES: Record<string, Locale> = {
  es,
  'es-419': es419,
  ca,
  eu,
  'oc-aranes': ocAranes,
  fr
}
