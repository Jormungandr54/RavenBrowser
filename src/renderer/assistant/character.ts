/**
 * The assistant's character. The chat only talks to it through this
 * interface, so the CSS placeholder can later be swapped for a 3D model
 * (e.g. three.js + a .glb in resources/) without touching the chat code:
 * each mood becomes an animation clip.
 */
export type CharacterMood =
  | 'idle' // waiting
  | 'listening' // the user is typing
  | 'thinking' // request sent, no reply yet
  | 'talking' // reply is streaming in
  | 'happy' // reply finished
  | 'sad' // something went wrong

export interface Character {
  setMood(mood: CharacterMood): void
  /** Short pulse each time new words arrive, so it "speaks" with the text. */
  speak(): void
}

export function createCharacter(stage: HTMLElement): Character {
  const body = document.createElement('div')
  body.className = 'placeholder idle'
  body.innerHTML = '<span class="eye left"></span><span class="eye right"></span><span class="mouth"></span>'
  stage.replaceChildren(body)

  let mood: CharacterMood = 'idle'
  let settle: ReturnType<typeof setTimeout> | undefined
  let speakTimer: ReturnType<typeof setTimeout> | undefined

  // Blink now and then while idle-ish.
  setInterval(() => {
    if (mood === 'thinking') return
    body.classList.add('blink')
    setTimeout(() => body.classList.remove('blink'), 140)
  }, 4200)

  const apply = (next: CharacterMood): void => {
    body.classList.remove(mood)
    mood = next
    body.classList.add(mood)
  }

  return {
    setMood(next) {
      clearTimeout(settle)
      apply(next)
      // Happy and sad are reactions; go back to idle afterwards.
      if (next === 'happy' || next === 'sad') settle = setTimeout(() => apply('idle'), next === 'sad' ? 3000 : 1800)
    },
    speak() {
      body.classList.add('open')
      clearTimeout(speakTimer)
      speakTimer = setTimeout(() => body.classList.remove('open'), 90)
    }
  }
}
