// Every translation, by language code. English (../en.ts) is the base and isn't listed.
// To add a language: copy a file here, translate it, list it below and in LANGUAGES (../index.ts),
// then run `node scripts/check-locales.mjs`.
import type { Locale } from '..'
import ar from './ar'
import bn from './bn'
import ca from './ca'
import de from './de'
import es from './es'
import es419 from './es-419'
import eu from './eu'
import fa from './fa'
import fr from './fr'
import hi from './hi'
import id from './id'
import it from './it'
import ja from './ja'
import ko from './ko'
import nl from './nl'
import ocAranes from './oc-aranes'
import pl from './pl'
import ptBR from './pt-BR'
import ru from './ru'
import sw from './sw'
import th from './th'
import tr from './tr'
import uk from './uk'
import ur from './ur'
import vi from './vi'
import zhCN from './zh-CN'

export const LOCALES: Record<string, Locale> = {
  es,
  'es-419': es419,
  ca,
  eu,
  'oc-aranes': ocAranes,
  fr,
  'zh-CN': zhCN,
  hi,
  ar,
  'pt-BR': ptBR,
  bn,
  ru,
  ja,
  de,
  id,
  ko,
  it,
  tr,
  ur,
  vi,
  pl,
  nl,
  fa,
  uk,
  th,
  sw
}
