/**
 * The assistant's button: a simple round mark (a ring with a dot), no mascot.
 * It only shows whether Raven is idle, busy or had a problem. The chat talks
 * to it through this small interface, so the look can change freely.
 */
export type CharacterMood = 'idle' | 'busy' | 'error'

export interface Character {
  setMood(mood: CharacterMood): void
}

const SVG = `
<svg class="mark" viewBox="0 0 48 48" aria-hidden="true">
  <circle class="ring" cx="24" cy="24" r="15" />
  <circle class="spin" cx="24" cy="24" r="15" />
  <circle class="dot" cx="24" cy="24" r="5.5" />
</svg>`

export function createCharacter(stage: HTMLElement): Character {
  stage.innerHTML = SVG
  const svg = stage.querySelector('svg')!
  let timer: ReturnType<typeof setTimeout> | undefined
  return {
    setMood(mood) {
      clearTimeout(timer)
      svg.classList.toggle('busy', mood === 'busy')
      svg.classList.toggle('error', mood === 'error')
      if (mood === 'error') timer = setTimeout(() => svg.classList.remove('error'), 3000)
    }
  }
}
