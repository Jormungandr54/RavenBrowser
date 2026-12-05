// The graph view: notes are dots, [[links]] are lines. Drag a dot to move it, click to open.
// The layout is calculated only until it settles, so an open graph uses no processor time.
import type { NoteSummary } from '@shared/types'
import { hue } from './hue'

interface Dot {
  name: string
  /** Linked to, but not written yet. */
  missing: boolean
  x: number
  y: number
  vx: number
  vy: number
  size: number
}

export function createGraph(canvas: HTMLCanvasElement, open: (name: string) => void) {
  let dots: Dot[] = []
  let lines: [Dot, Dot][] = []
  let frame = 0
  let steps = 0
  let held: Dot | undefined
  let moved = false

  const draw = (): void => {
    const ratio = window.devicePixelRatio
    const { clientWidth: w, clientHeight: h } = canvas
    canvas.width = w * ratio
    canvas.height = h * ratio
    const c = canvas.getContext('2d')!
    c.setTransform(ratio, 0, 0, ratio, (w / 2) * ratio, (h / 2) * ratio)
    const style = getComputedStyle(document.documentElement)
    const color = (name: string): string => style.getPropertyValue(name).trim()
    c.strokeStyle = color('--border')
    c.lineWidth = 1.5
    for (const [a, b] of lines) {
      c.beginPath()
      c.moveTo(a.x, a.y)
      c.lineTo(b.x, b.y)
      c.stroke()
    }
    c.textAlign = 'center'
    c.font = `12px ${style.fontFamily}`
    for (const d of dots) {
      c.beginPath()
      c.arc(d.x, d.y, d.size, 0, Math.PI * 2)
      c.fillStyle = d.missing ? color('--surface-2') : `hsl(${hue(d.name)} 65% 60%)`
      c.fill()
      c.fillStyle = color('--text')
      c.fillText(d.name.length > 28 ? `${d.name.slice(0, 27)}…` : d.name, d.x, d.y + d.size + 14)
    }
  }

  /** Dots push each other apart, links pull together, everything drifts to the middle. */
  const step = (): void => {
    for (const a of dots) {
      for (const b of dots) {
        if (a === b) continue
        const dx = a.x - b.x
        const dy = a.y - b.y
        const d2 = Math.max(100, dx * dx + dy * dy)
        a.vx += (dx / d2) * 60
        a.vy += (dy / d2) * 60
      }
      a.vx -= a.x * 0.004
      a.vy -= a.y * 0.004
    }
    for (const [a, b] of lines) {
      const dx = (b.x - a.x) * 0.006
      const dy = (b.y - a.y) * 0.006
      a.vx += dx
      a.vy += dy
      b.vx -= dx
      b.vy -= dy
    }
    for (const d of dots) {
      d.vx *= 0.85
      d.vy *= 0.85
      if (d === held) continue
      d.x += d.vx
      d.y += d.vy
    }
  }

  const run = (): void => {
    cancelAnimationFrame(frame)
    steps = 240
    const tick = (): void => {
      if (canvas.hidden) return
      step()
      draw()
      if (--steps > 0 || held) frame = requestAnimationFrame(tick)
    }
    tick()
  }

  const at = (e: PointerEvent): { x: number; y: number } => {
    const r = canvas.getBoundingClientRect()
    return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 }
  }
  const under = (p: { x: number; y: number }): Dot | undefined => dots.find((d) => Math.hypot(d.x - p.x, d.y - p.y) <= d.size + 6)

  canvas.addEventListener('pointerdown', (e) => {
    held = under(at(e))
    moved = false
    if (held) {
      canvas.setPointerCapture(e.pointerId)
      run()
    }
  })
  canvas.addEventListener('pointermove', (e) => {
    const p = at(e)
    canvas.style.cursor = under(p) ? 'pointer' : 'default'
    if (!held) return
    moved ||= Math.hypot(held.x - p.x, held.y - p.y) > 4
    held.x = p.x
    held.y = p.y
  })
  canvas.addEventListener('pointerup', () => {
    if (held && !moved) open(held.name)
    held = undefined
  })
  window.addEventListener('resize', () => !canvas.hidden && draw())

  return {
    show(notes: NoteSummary[]): void {
      const old = new Map(dots.map((d) => [d.name.toLowerCase(), d]))
      const byName = new Map<string, Dot>()
      const dot = (name: string, missing: boolean): Dot => {
        const key = name.toLowerCase()
        let d = byName.get(key)
        if (!d) {
          const angle = byName.size * 2.4
          const radius = 30 + byName.size * 8
          const previous = old.get(key)
          d = { name, missing, x: previous?.x ?? Math.cos(angle) * radius, y: previous?.y ?? Math.sin(angle) * radius, vx: 0, vy: 0, size: 7 }
          byName.set(key, d)
        }
        return d
      }
      for (const n of notes) dot(n.name, false)
      lines = notes.flatMap((n) =>
        n.links.map((target): [Dot, Dot] => {
          const a = byName.get(n.name.toLowerCase())!
          const b = dot(target, true)
          // Better connected notes are drawn bigger.
          a.size = Math.min(18, a.size + 1.5)
          b.size = Math.min(18, b.size + 1.5)
          return [a, b]
        })
      )
      dots = [...byName.values()]
      run()
    }
  }
}
