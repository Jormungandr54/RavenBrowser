import type { ChatMessage, ReplyLength, TokenUsage } from '@shared/types'

export interface ChatRequest {
  model: string
  /** The whole conversation as sent so far, ending with the new user message. */
  messages: ChatMessage[]
  customInstructions?: string
  replyLength: ReplyLength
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
  /** Streams the reply through onDelta; returns the full text and token usage. */
  chat(req: ChatRequest, apiKey: string | undefined): Promise<{ text: string; usage?: TokenUsage }>
}

export const MAX_TOKENS: Record<ReplyLength, number> = {
  short: 1024,
  normal: 4096,
  long: 16000
}

const LENGTH_HINT: Record<ReplyLength, string> = {
  short: 'Keep every reply to a few sentences unless the user explicitly asks for more.',
  normal: 'Keep replies concise: short paragraphs and lists, no filler.',
  long: 'Give complete, detailed answers when useful.'
}

/**
 * The system prompt depends only on settings, never on the page or time, so
 * it stays byte-identical between turns and the prompt cache keeps hitting.
 * Page details travel inside the user message instead (see conversation.ts).
 */
export function systemPrompt(replyLength: ReplyLength, custom?: string): string {
  const parts = [
    'You are Raven, the assistant built into the RavenBrowser web browser.',
    'You help the user understand what they are looking at and get things done on the web.',
    'Your replies appear in a small chat bubble. ' + LENGTH_HINT[replyLength],
    'User messages may start with a <page> block describing the page the user had open when they asked; use it when relevant.'
  ]
  if (custom?.trim()) parts.push(`User preferences: ${custom.trim()}`)
  return parts.join('\n\n')
}
