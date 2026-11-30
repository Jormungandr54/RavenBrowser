/**
 * Raven, the assistant's character: a small round raven drawn in SVG.
 * The chat only talks to it through the `Character` interface, so this can
 * later be swapped for a 3D model (each mood becomes an animation clip).
 */
export type CharacterMood =
  | 'idle' // waiting, gently bobbing
  | 'listening' // the user is typing: head tilted, looking at the text
  | 'thinking' // request sent, no reply yet
  | 'talking' // reply is streaming in
  | 'working' // doing things in the browser
  | 'happy' // reply finished
  | 'sad' // something went wrong
  | 'sleepy' // nobody has talked to it for a while
  | 'leaving' // flying away (no API key)

export interface Character {
  setMood(mood: CharacterMood): void
  mood(): CharacterMood
  /** Short beak movement each time new words arrive, so it speaks with the text. */
  speak(): void
  /** Wave a wing hello. */
  wave(): void
}

const SVG = `
<svg class="raven" viewBox="0 0 120 120" aria-hidden="true">
  <defs>
    <radialGradient id="rv-body" cx="40%" cy="30%" r="75%">
      <stop offset="0" stop-color="#5b4c86"/>
      <stop offset="0.55" stop-color="#2f2647"/>
      <stop offset="1" stop-color="#1d1730"/>
    </radialGradient>
    <radialGradient id="rv-belly" cx="50%" cy="35%" r="70%">
      <stop offset="0" stop-color="#fff" stop-opacity="0.9"/>
      <stop offset="1" stop-color="var(--accent)" stop-opacity="0.55"/>
    </radialGradient>
  </defs>
  <ellipse class="shadow" cx="60" cy="113" rx="28" ry="4.5"/>
  <g class="bird">
    <path class="tail" d="M86 96 q14 4 20 -4 q-8 0 -12 -6 z"/>
    <g class="wing wing-l"><ellipse cx="25" cy="74" rx="10" ry="17"/></g>
    <g class="wing wing-r"><ellipse cx="95" cy="74" rx="10" ry="17"/></g>
    <ellipse class="feet" cx="50" cy="105" rx="5" ry="2.5"/>
    <ellipse class="feet" cx="70" cy="105" rx="5" ry="2.5"/>
    <ellipse class="body" cx="60" cy="66" rx="38" ry="40"/>
    <ellipse class="belly" cx="60" cy="84" rx="21" ry="17"/>
    <path class="tuft" d="M55 29 q0 -13 9 -16 q-3 7 -1 12 q4 -7 11 -7 q-7 5 -8 12 z"/>
    <g class="eyes">
      <g class="eye eye-l">
        <ellipse class="white" cx="45" cy="58" rx="11" ry="12.5"/>
        <g class="pupil"><circle cx="46" cy="59.5" r="7.2"/><circle class="shine" cx="49.2" cy="55.5" r="2.7"/><circle class="shine" cx="43.5" cy="62.5" r="1.2"/></g>
      </g>
      <g class="eye eye-r">
        <ellipse class="white" cx="75" cy="58" rx="11" ry="12.5"/>
        <g class="pupil"><circle cx="74" cy="59.5" r="7.2"/><circle class="shine" cx="77.2" cy="55.5" r="2.7"/><circle class="shine" cx="71.5" cy="62.5" r="1.2"/></g>
      </g>
    </g>
    <g class="happy-eyes">
      <path d="M36 60 q9 -10 18 0"/><path d="M66 60 q9 -10 18 0"/>
    </g>
    <g class="closed-eyes">
      <path d="M37 59 q8 6 16 0"/><path d="M67 59 q8 6 16 0"/>
    </g>
    <ellipse class="cheek" cx="33" cy="73" rx="6" ry="3.5"/>
    <ellipse class="cheek" cx="87" cy="73" rx="6" ry="3.5"/>
    <g class="beak">
      <path class="beak-bottom" d="M54.5 72 L65.5 72 L60 80 Z"/>
      <path class="beak-top" d="M52 69 Q60 64.5 68 69 Q64 73 60 76.5 Q56 73 52 69 Z"/>
    </g>
    <path class="tear" d="M38 70 q-3 6 0 8 q3 -2 0 -8 z"/>
    <g class="think"><circle cx="92" cy="26" r="3"/><circle cx="101" cy="18" r="4"/><circle cx="111" cy="8" r="5"/></g>
    <g class="zzz"><text x="88" y="30">z</text><text x="97" y="20">z</text><text x="106" y="10">Z</text></g>
    <g class="sparkles"><path d="M14 30 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2z"/><path d="M104 40 l1.5 4 4 1.5 -4 1.5 -1.5 4 -1.5 -4 -4 -1.5 4 -1.5z"/><path d="M98 12 l1.2 3 3 1.2 -3 1.2 -1.2 3 -1.2 -3 -3 -1.2 3 -1.2z"/></g>
  </g>
</svg>`

export function createCharacter(stage: HTMLElement): Character {
  stage.innerHTML = SVG
  const svg = stage.querySelector('svg')!
  let mood: CharacterMood = 'idle'
  let settle: ReturnType<typeof setTimeout> | undefined
  let speakTimer: ReturnType<typeof setTimeout> | undefined
  let waveTimer: ReturnType<typeof setTimeout> | undefined
  svg.classList.add('idle')

  // Blink every few seconds (more natural with a little randomness).
  const blink = (): void => {
    if (mood !== 'sleepy' && mood !== 'happy') {
      svg.classList.add('blink')
      setTimeout(() => svg.classList.remove('blink'), 130)
    }
    setTimeout(blink, 2500 + Math.random() * 3500)
  }
  setTimeout(blink, 2000)

  const apply = (next: CharacterMood): void => {
    svg.classList.remove(mood)
    mood = next
    svg.classList.add(mood)
  }

  return {
    mood: () => mood,
    setMood(next) {
      clearTimeout(settle)
      apply(next)
      // Happy and sad are reactions; go back to idle afterwards.
      if (next === 'happy' || next === 'sad') settle = setTimeout(() => apply('idle'), next === 'sad' ? 3500 : 2200)
    },
    speak() {
      svg.classList.add('open')
      clearTimeout(speakTimer)
      speakTimer = setTimeout(() => svg.classList.remove('open'), 90)
    },
    wave() {
      svg.classList.add('wave')
      clearTimeout(waveTimer)
      waveTimer = setTimeout(() => svg.classList.remove('wave'), 1300)
    }
  }
}
