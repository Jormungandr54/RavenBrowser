import type { ChatMessage } from '@shared/types'

/** What the assistant knows about the page the user is looking at. */
export interface PageContext {
  url: string
  title: string
  /** Text the user selected on the page, if any. */
  selection?: string
}

export interface ChatRequest {
  model: string
  messages: ChatMessage[]
  page?: PageContext
  customInstructions?: string
  signal: AbortSignal
  onDelta: (text: string) => void
}

/**
 * One AI backend. To add a provider (OpenAI, a local model, ...), implement
 * this interface and register it in ./index.ts — the UI picks it up from there.
 */
export interface AIProvider {
  readonly id: string
  readonly name: string
  /** Models offered in Settings; the first one is the default. */
  readonly models: string[]
  /** Streams the reply through onDelta and resolves when it is complete. */
  chat(req: ChatRequest, apiKey: string | undefined): Promise<void>
}

export function systemPrompt(page?: PageContext, custom?: string): string {
  const parts = [
    'You are Raven, the assistant built into the RavenBrowser web browser.',
    'You help the user understand what they are looking at and get things done on the web.',
    'Be concise and friendly; your replies appear in a small chat bubble, so prefer short paragraphs and lists.'
  ]
  if (custom?.trim()) parts.push(`User preferences: ${custom.trim()}`)
  if (page) {
    parts.push(`The user is currently on "${page.title}" (${page.url}).`)
    if (page.selection) parts.push(`They have selected this text on the page:\n"""\n${page.selection}\n"""`)
  }
  return parts.join('\n\n')
}
