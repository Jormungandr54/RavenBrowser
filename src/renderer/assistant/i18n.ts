/** The assistant's own UI texts, in the user's language (Catalan, Spanish or English). */
const STRINGS = {
  ca: {
    noKey: 'Afegeix una clau API a Settings (engranatge de la barra) → AI assistant per fer servir Raven.',
    pasteKey: 'Encara no tinc clau API. Enganxa aquí una clau d’Anthropic (Claude, sk-ant-…), de DeepSeek (sk-…) o de Google Gemini (AIza… / AQ.…) i la desaré xifrada al clauer del sistema.',
    keySaved: 'Clau desada i xifrada al clauer del sistema. Ja pots preguntar-me el que vulguis.',
    keyFailed: 'No he pogut desar la clau:',
    wrongKey: (who: string) => `Això sembla una clau de ${who}, no l’he enviada enlloc. Raven funciona amb Claude (clau d’Anthropic, sk-ant-…, de console.anthropic.com), DeepSeek (sk-…, de platform.deepseek.com) o Gemini (AIza…/AQ.…, d’aistudio.google.com).`,
    leaving: (key: string) => `Sense clau API, m’amago. Torna’m a cridar amb ${key}.`,
    placeholder: 'Pregunta o demana una tasca…',
    newChat: 'Nova',
    page: 'Envia també el text d’aquesta pàgina (gasta més tokens)',
    tokens: 'tokens',
    reading: 'Llegint la pàgina',
    stop: 'Atura',
    send: 'Envia',
    empty: 'Com et puc ajudar?',
    emptyHint: 'Puc explicar el que veus, resumir pàgines o fer coses per tu: obrir webs, omplir formularis, clicar…'
  },
  es: {
    noKey: 'Añade una clave API en Settings (engranaje de la barra) → AI assistant para usar Raven.',
    pasteKey: 'Aún no tengo clave API. Pega aquí una clave de Anthropic (Claude, sk-ant-…), de DeepSeek (sk-…) o de Google Gemini (AIza… / AQ.…) y la guardaré cifrada en el llavero del sistema.',
    keySaved: 'Clave guardada y cifrada en el llavero del sistema. Ya puedes preguntarme lo que quieras.',
    keyFailed: 'No he podido guardar la clave:',
    wrongKey: (who: string) => `Esto parece una clave de ${who}, no la he enviado a ningún sitio. Raven funciona con Claude (clave de Anthropic, sk-ant-…, de console.anthropic.com), DeepSeek (sk-…, de platform.deepseek.com) o Gemini (AIza…/AQ.…, de aistudio.google.com).`,
    leaving: (key: string) => `Sin clave API, me escondo. Vuelve a llamarme con ${key}.`,
    placeholder: 'Pregunta o pide una tarea…',
    newChat: 'Nueva',
    page: 'Enviar también el texto de esta página (gasta más tokens)',
    tokens: 'tokens',
    reading: 'Leyendo la página',
    stop: 'Parar',
    send: 'Enviar',
    empty: '¿En qué te ayudo?',
    emptyHint: 'Puedo explicar lo que ves, resumir páginas o hacer cosas por ti: abrir webs, rellenar formularios, hacer clic…'
  },
  en: {
    noKey: 'Add an API key in Settings (the gear in the toolbar) → AI assistant, or paste it in the chat.',
    pasteKey: 'I don’t have an API key yet. Paste an Anthropic (Claude, sk-ant-…), DeepSeek (sk-…) or Google Gemini (AIza… / AQ.…) key here and I’ll save it encrypted in your system keychain.',
    keySaved: 'Key saved and encrypted in your system keychain. Ask me anything!',
    keyFailed: 'Couldn’t save the key:',
    wrongKey: (who: string) => `That looks like a ${who} key, so I didn’t send it anywhere. Raven works with Claude (Anthropic key, sk-ant-…, from console.anthropic.com), DeepSeek (sk-…, from platform.deepseek.com) or Gemini (AIza…/AQ.…, from aistudio.google.com).`,
    leaving: (key: string) => `No API key, so I’ll hide. Call me back with ${key}.`,
    placeholder: 'Ask anything or give a task…',
    newChat: 'New',
    page: 'Also send this page’s text (uses more tokens)',
    tokens: 'tokens',
    reading: 'Reading the page',
    stop: 'Stop',
    send: 'Send',
    empty: 'How can I help?',
    emptyHint: 'I can explain what you see, summarize pages, or do things for you: open sites, fill in forms, click…'
  }
}

/** Starter ideas on the empty chat. `page` = also send the page's text. */
const SUGGESTIONS = {
  ca: [
    { text: 'Resumeix aquesta pàgina', page: true },
    { text: 'Explica’m el text que he seleccionat', page: false },
    { text: 'Busca’m una recepta fàcil per sopar', page: false }
  ],
  es: [
    { text: 'Resume esta página', page: true },
    { text: 'Explícame el texto que he seleccionado', page: false },
    { text: 'Búscame una receta fácil para cenar', page: false }
  ],
  en: [
    { text: 'Summarize this page', page: true },
    { text: 'Explain the text I selected', page: false },
    { text: 'Find me an easy dinner recipe', page: false }
  ]
}

const lang = navigator.language.toLowerCase()
export const suggestions = lang.startsWith('ca') ? SUGGESTIONS.ca : lang.startsWith('es') ? SUGGESTIONS.es : SUGGESTIONS.en
/** Questions shown before the assistant does something risky; `detail` and `site` come from the web page. */
const CONFIRM = {
  ca: {
    click: (d: string, s: string) => `Raven vol fer clic a «${d}» a ${s}. Pot ser una acció que no es pot desfer.`,
    submit: (d: string, s: string) => `Raven vol enviar un formulari a ${s}${d ? ` («${d}»)` : ''}.`,
    sensitive: (_d: string, s: string) => `Raven vol escriure en un camp de targeta o codi de seguretat a ${s}.`,
    navigate: (d: string, s: string) => `Raven vol deixar ${s} i obrir ${d}, després de llegir la pàgina.`,
    allow: 'Permet',
    deny: 'No',
    allowed: 'Permès',
    denied: 'Denegat'
  },
  es: {
    click: (d: string, s: string) => `Raven quiere hacer clic en «${d}» en ${s}. Puede ser una acción que no se puede deshacer.`,
    submit: (d: string, s: string) => `Raven quiere enviar un formulario en ${s}${d ? ` («${d}»)` : ''}.`,
    sensitive: (_d: string, s: string) => `Raven quiere escribir en un campo de tarjeta o código de seguridad en ${s}.`,
    navigate: (d: string, s: string) => `Raven quiere dejar ${s} y abrir ${d}, después de leer la página.`,
    allow: 'Permitir',
    deny: 'No',
    allowed: 'Permitido',
    denied: 'Denegado'
  },
  en: {
    click: (d: string, s: string) => `Raven wants to click “${d}” on ${s}. It might be something that can’t be undone.`,
    submit: (d: string, s: string) => `Raven wants to submit a form on ${s}${d ? ` (“${d}”)` : ''}.`,
    sensitive: (_d: string, s: string) => `Raven wants to type into a card or security-code field on ${s}.`,
    navigate: (d: string, s: string) => `Raven wants to leave ${s} and open ${d}, after reading the page.`,
    allow: 'Allow',
    deny: 'No',
    allowed: 'Allowed',
    denied: 'Denied'
  }
}
export const confirmText = lang.startsWith('ca') ? CONFIRM.ca : lang.startsWith('es') ? CONFIRM.es : CONFIRM.en

export const t = lang.startsWith('ca') ? STRINGS.ca : lang.startsWith('es') ? STRINGS.es : STRINGS.en
