/** The assistant's own UI texts, in the user's language (Catalan, Spanish or English). */
const STRINGS = {
  ca: {
    noKey: 'Afegeix una clau API a ⋮ → Settings → AI assistant per fer servir Raven.',
    leaving: 'Sense clau API, m’amago. Torna’m a cridar amb AltGr+C.',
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
    noKey: 'Añade una clave API en ⋮ → Settings → AI assistant para usar Raven.',
    leaving: 'Sin clave API, me escondo. Vuelve a llamarme con AltGr+C.',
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
    noKey: 'Add an API key in ⋮ → Settings → AI assistant to use Raven.',
    leaving: 'No API key, so I’ll hide. Call me back with AltGr+C.',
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
    { text: '📝 Resumeix aquesta pàgina', page: true },
    { text: '💡 Explica’m el text que he seleccionat', page: false },
    { text: '🔎 Busca’m una recepta fàcil per sopar', page: false }
  ],
  es: [
    { text: '📝 Resume esta página', page: true },
    { text: '💡 Explícame el texto que he seleccionado', page: false },
    { text: '🔎 Búscame una receta fácil para cenar', page: false }
  ],
  en: [
    { text: '📝 Summarize this page', page: true },
    { text: '💡 Explain the text I selected', page: false },
    { text: '🔎 Find me an easy dinner recipe', page: false }
  ]
}

const lang = navigator.language.toLowerCase()
export const suggestions = lang.startsWith('ca') ? SUGGESTIONS.ca : lang.startsWith('es') ? SUGGESTIONS.es : SUGGESTIONS.en
export const t = lang.startsWith('ca') ? STRINGS.ca : lang.startsWith('es') ? STRINGS.es : STRINGS.en
