import type Anthropic from '@anthropic-ai/sdk'
import { neutralize, oneLine } from './untrusted'

type Message = Anthropic.Beta.Messages.BetaMessageParam
type Block = Anthropic.Beta.Messages.BetaContentBlockParam

export interface PageContext {
  url: string
  title: string
  selection?: string
  /** Visible text of the page, only when the user asked to include it. */
  text?: string
}

/** Longest page text we send with a question. Longer pages are cut and the user is told. */
export const PAGE_TEXT_LIMIT = 30_000

/**
 * Prepends a <page> block describing what the user is looking at. Everything in
 * it comes from the website, so it is stripped of anything that could close the
 * block early (see untrusted.ts); the user's own message follows after it.
 */
export function withPage(text: string, page: PageContext | undefined): string {
  if (!page) return text
  const lines = [`<page url="${oneLine(page.url, 500)}" title="${oneLine(page.title)}">`]
  if (page.selection) lines.push(`<selection>\n${neutralize(page.selection)}\n</selection>`)
  if (page.text) lines.push(`<content>\n${neutralize(page.text)}\n</content>`)
  lines.push('</page>', '', text)
  return lines.join('\n')
}

/**
 * The Claude conversation exactly as sent, including thinking and tool blocks.
 *
 * Two rules keep it cheap and valid:
 * - Append-only. Past messages stay byte-identical, so the prompt cache
 *   reuses them, and Claude's thinking blocks (which are bound to the exact
 *   history that produced them) stay valid.
 * - When memory is full, the oldest half of the turns is dropped in one go
 *   (one cache miss instead of one per turn). Dropping turns would invalidate
 *   the remaining thinking blocks, so all thinking blocks are removed at the
 *   same time, which the API allows.
 */
export class Conversation {
  messages: Message[] = []
  private signature = ''

  reset(): void {
    this.messages = []
    this.signature = ''
  }

  /**
   * Starts a user turn. `signature` identifies the model + system prompt; if
   * it changed since the last turn, old thinking blocks can't be reused.
   */
  beginTurn(text: string, memory: number, signature: string): void {
    if (this.signature && signature !== this.signature) this.stripThinking()
    this.signature = signature
    this.trim(memory)
    const last = this.messages.at(-1)
    // A previous turn may have ended on our tool results (stopped mid-task);
    // add the new text to that same user message instead of a second one.
    if (last?.role === 'user') {
      const blocks: Block[] = typeof last.content === 'string' ? [{ type: 'text', text: last.content }] : [...last.content]
      blocks.push({ type: 'text', text })
      last.content = blocks
    } else {
      this.messages.push({ role: 'user', content: text })
    }
  }

  append(message: Message): void {
    this.messages.push(message)
  }

  /** Remove every thinking block (recovery if the API rejects a stale one). */
  stripThinking(): void {
    for (const m of this.messages) {
      if (m.role !== 'assistant' || typeof m.content === 'string') continue
      const kept = m.content.filter((b) => b.type !== 'thinking' && b.type !== 'redacted_thinking')
      m.content = kept.length ? kept : [{ type: 'text', text: '…' }]
    }
  }

  /** Index of each message that starts a turn (a user message that isn't only tool results). */
  private turnStarts(): number[] {
    const starts: number[] = []
    this.messages.forEach((m, i) => {
      if (m.role !== 'user') return
      if (typeof m.content === 'string' || m.content.some((b) => b.type === 'text')) {
        if (typeof m.content === 'string' || m.content[0]?.type !== 'tool_result') starts.push(i)
      }
    })
    return starts
  }

  private trim(memory: number): void {
    if (memory <= 0) return
    const maxTurns = Math.max(1, Math.ceil(memory / 2))
    const starts = this.turnStarts()
    if (starts.length < maxTurns) return
    const keepTurns = Math.max(1, Math.floor(maxTurns / 2))
    this.messages = this.messages.slice(starts[starts.length - keepTurns])
    this.stripThinking()
  }
}
