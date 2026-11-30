/** The assistant's own little phrases, in the user's language (Catalan, Spanish or English). */
const STRINGS = {
  ca: {
    morning: 'Bon dia! Sóc en Raven 🐦‍⬛ Si em necessites, clica’m!',
    afternoon: 'Bona tarda! Sóc en Raven 🐦‍⬛ Clica’m si vols ajuda!',
    evening: 'Bona nit! Sóc en Raven 🐦‍⬛ Aquí estic si em necessites.',
    noKey: 'Encara no tinc clau API 🔑 Posa-la a ⚙ Configuració → AI assistant i t’ajudo!',
    leaving: 'Sense clau no puc ajudar-te… me’n vaig a fer una becaina 💤 Crida’m amb AltGr+C!',
    summoned: 'Ja sóc aquí! 👋',
    bye: 'Fins ara! 👋',
    placeholder: 'Pregunta’m o demana’m que faci alguna cosa…',
    send: 'Envia',
    stop: 'Atura',
    newChat: 'Nova',
    page: 'Envia també el text d’aquesta pàgina (gasta més tokens)',
    tokens: 'tokens',
    reading: 'Llegint la pàgina',
    done: 'Fet! ✨'
  },
  es: {
    morning: '¡Buenos días! Soy Raven 🐦‍⬛ ¡Si me necesitas, haz clic!',
    afternoon: '¡Buenas tardes! Soy Raven 🐦‍⬛ ¡Haz clic si quieres ayuda!',
    evening: '¡Buenas noches! Soy Raven 🐦‍⬛ Aquí estoy si me necesitas.',
    noKey: 'Aún no tengo clave API 🔑 ¡Ponla en ⚙ Ajustes → AI assistant y te ayudo!',
    leaving: 'Sin clave no puedo ayudarte… me voy a echar una siesta 💤 ¡Llámame con AltGr+C!',
    summoned: '¡Ya estoy aquí! 👋',
    bye: '¡Hasta luego! 👋',
    placeholder: 'Pregúntame o pídeme que haga algo…',
    send: 'Enviar',
    stop: 'Parar',
    newChat: 'Nueva',
    page: 'Enviar también el texto de esta página (gasta más tokens)',
    tokens: 'tokens',
    reading: 'Leyendo la página',
    done: '¡Hecho! ✨'
  },
  en: {
    morning: 'Good morning! I’m Raven 🐦‍⬛ Click me if you need me!',
    afternoon: 'Good afternoon! I’m Raven 🐦‍⬛ Click me for help!',
    evening: 'Good evening! I’m Raven 🐦‍⬛ I’m here if you need me.',
    noKey: 'I don’t have an API key yet 🔑 Add one in ⚙ Settings → AI assistant and I’ll help!',
    leaving: 'Without a key I can’t help… I’m off for a nap 💤 Call me with AltGr+C!',
    summoned: 'Here I am! 👋',
    bye: 'See you! 👋',
    placeholder: 'Ask me anything, or ask me to do something…',
    send: 'Send',
    stop: 'Stop',
    newChat: 'New',
    page: 'Also send this page’s text (uses more tokens)',
    tokens: 'tokens',
    reading: 'Reading the page',
    done: 'Done! ✨'
  }
}

const lang = navigator.language.toLowerCase()
export const t = lang.startsWith('ca') ? STRINGS.ca : lang.startsWith('es') ? STRINGS.es : STRINGS.en

export function greeting(): string {
  const h = new Date().getHours()
  return h < 13 ? t.morning : h < 20 ? t.afternoon : t.evening
}
