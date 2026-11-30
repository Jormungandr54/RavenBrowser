import type { ChatMessage } from '@shared/types'

export interface PageContext {
  url: string
  title: string
  selection?: string
  /** Visible text of the page, only when the user asked to include it. */
  text?: string
}

/** Longest page text we send. Longer pages are cut and the user is told. */
export const PAGE_TEXT_LIMIT = 30_000

/**
 * The conversation exactly as it was sent to the provider. Keeping the past
 * messages byte-identical is what lets the prompt cache reuse them, so old
 * turns are never rewritten; when memory is full, the oldest half is dropped
 * at once (one cache miss) instead of one message per turn (a miss every turn).
 */
export class Conversation {
  private messages: ChatMessage[] = []

  reset(): void {
    this.messages = []
  }

  /** Adds the user's message and returns the conversation to send. */
  addUser(text: string, page: PageContext | undefined, memory: number): ChatMessage[] {
    this.trim(memory)
    this.messages.push({ role: 'user', content: withPage(text, page) })
    return [...this.messages]
  }

  addAssistant(text: string): void {
    this.messages.push({ role: 'assistant', content: text || '(no reply)' })
  }

  /** Remove the last user message (the request failed or was cancelled before any reply). */
  dropLastUser(): void {
    if (this.messages.at(-1)?.role === 'user') this.messages.pop()
  }

  private trim(memory: number): void {
    if (memory <= 0 || this.messages.length < memory) return
    let keep = Math.max(2, Math.floor(memory / 2))
    if (keep % 2) keep-- // keep whole user/assistant pairs
    this.messages = this.messages.slice(-keep)
  }
}

function withPage(text: string, page: PageContext | undefined): string {
  if (!page) return text
  const lines = [`<page url="${page.url}" title="${page.title.replace(/"/g, "'")}">`]
  if (page.selection) lines.push(`<selection>\n${page.selection}\n</selection>`)
  if (page.text) lines.push(`<content>\n${page.text}\n</content>`)
  lines.push('</page>', '', text)
  return lines.join('\n')
}
