/**
 * The assistant's character. Everything the rest of the assistant UI needs
 * from it goes through this interface, so the CSS placeholder can be swapped
 * for a 3D model (e.g. three.js + a .glb file in resources/) without touching
 * the chat code.
 */
export type CharacterMood = 'idle' | 'thinking' | 'talking'

export interface Character {
  setMood(mood: CharacterMood): void
}

export function createCharacter(stage: HTMLElement): Character {
  const body = document.createElement('div')
  body.className = 'placeholder'
  stage.replaceChildren(body)
  return {
    setMood(mood) {
      body.classList.toggle('thinking', mood !== 'idle')
    }
  }
}
