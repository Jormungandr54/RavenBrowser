/**
 * The assistant's button: a simple egg. It cracks open (the top half pops up
 * and tilts, cartoon style) while the chat is open, wobbles while Raven is
 * working, and blushes red briefly after an error. The chat talks to it through
 * this small interface, so the look can change freely.
 */
export type CharacterMood = 'idle' | 'busy' | 'error'

export interface Character {
  setMood(mood: CharacterMood): void
  /** Chat open: the egg is cracked open. */
  setOpen(open: boolean): void
}

// One egg outline, drawn twice: clipped above the zigzag crack (the lid) and below it (the base),
// so both halves always fit together exactly.
const EGG = 'M24 3C13 3 5 21 5 34C5 46 13.5 54 24 54C34.5 54 43 46 43 34C43 21 35 3 24 3Z'
// Symmetric around the egg's centre (x = 24): mirrored teeth, a peak in the middle, both ends at y = 27.
const CRACK = '4,27 10,23 16,29 24,23 32,29 38,23 44,27'

export const EGG_SVG = `
<svg class="egg" viewBox="0 0 48 58" aria-hidden="true">
  <defs>
    <clipPath id="egg-lid"><polygon points="0,0 48,0 48,27 ${CRACK.split(' ').reverse().join(' ')} 0,27"/></clipPath>
    <clipPath id="egg-base"><polygon points="0,27 ${CRACK} 48,27 48,58 0,58"/></clipPath>
    <clipPath id="egg-shape"><path d="${EGG}"/></clipPath>
  </defs>
  <g class="base">
    <g clip-path="url(#egg-base)">
      <path class="shell" d="${EGG}"/>
      <path class="shade" d="M43 34C43 46 34.5 54 24 54C30 50 35 42 35 32Z"/>
    </g>
    <!-- The dark inside, just above the crack: the closed lid covers it, and it shows once the lid lifts. -->
    <path class="inside" clip-path="url(#egg-shape)" d="M4 27L${CRACK.split(' ').slice(1).join('L')}C40 15 8 15 4 27Z"/>
    <path class="outline" clip-path="url(#egg-base)" d="${EGG}"/>
    <polyline class="outline" clip-path="url(#egg-shape)" points="${CRACK}"/>
  </g>
  <g class="lid">
    <g clip-path="url(#egg-lid)">
      <path class="shell" d="${EGG}"/>
      <ellipse class="shine" cx="16.5" cy="15" rx="3.2" ry="5.2" transform="rotate(20 16.5 15)"/>
    </g>
    <path class="outline" clip-path="url(#egg-lid)" d="${EGG}"/>
    <polyline class="outline" clip-path="url(#egg-shape)" points="${CRACK}"/>
  </g>
</svg>`

export function createCharacter(stage: HTMLElement): Character {
  stage.innerHTML = EGG_SVG
  const svg = stage.querySelector('svg')!
  let timer: ReturnType<typeof setTimeout> | undefined
  return {
    setMood(mood) {
      clearTimeout(timer)
      svg.classList.toggle('busy', mood === 'busy')
      svg.classList.toggle('error', mood === 'error')
      if (mood === 'error') timer = setTimeout(() => svg.classList.remove('error'), 3000)
    },
    setOpen(open) {
      svg.classList.toggle('open', open)
    }
  }
}
