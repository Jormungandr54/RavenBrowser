import { app } from 'electron'
import type { TokenUsage } from '@shared/types'
import { type AIProvider, type ChatRequest, MAX_TOKENS, systemPrompt } from './provider'

/** Most browser actions in one turn before the assistant stops and reports back. */
const MAX_STEPS = 30
/**
 * DEEPSEEK_BASE_URL is for development only (e.g. a local mock server). It is ignored in
 * the installed app: the API key is sent to this address, so a stray or planted
 * environment variable must not be able to redirect it.
 */
const endpoint = (): string =>
  `${(!app.isPackaged && process.env['DEEPSEEK_BASE_URL']) || 'https://api.deepseek.com'}/chat/completions`

interface ToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

type Message =
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string }

interface StreamResult {
  content: string
  toolCalls: ToolCall[]
  finish: string | null
  usage?: {
    prompt_tokens: number
    completion_tokens: number
    prompt_cache_hit_tokens?: number
    prompt_cache_miss_tokens?: number
  }
}

/**
 * DeepSeek (api.deepseek.com), through its OpenAI-style chat API.
 *
 * Same rules as the Claude provider: the system prompt never changes between
 * turns and past messages stay byte-identical, so DeepSeek's automatic prefix
 * cache keeps hitting; the browser tools are the same ones.
 */
export class DeepSeekProvider implements AIProvider {
  readonly id = 'deepseek'
  readonly name = 'DeepSeek'
  // deepseek-chat answers directly (cheap, supports tools); deepseek-reasoner thinks first.
  readonly models = ['deepseek-chat', 'deepseek-reasoner']

  private messages: Message[] = []

  reset(): void {
    this.messages = []
  }

  hasAmbientKey(): boolean {
    return Boolean(process.env['DEEPSEEK_API_KEY'])
  }

  async chat(req: ChatRequest, savedKey: string | undefined): Promise<{ usage?: TokenUsage }> {
    const apiKey = savedKey || process.env['DEEPSEEK_API_KEY']
    if (!apiKey) throw new Error('No DeepSeek API key set. Add one in Settings → AI, or paste it in the chat.')

    this.beginTurn(req.userText, req.memory)
    const system = systemPrompt(req.replyLength, req.customInstructions)
    const tools = req.tools.definitions.map((t) => ({
      type: 'function' as const,
      function: { name: t.name, description: t.description, parameters: t.input_schema }
    }))
    // deepseek-chat writes at most 8K tokens per reply.
    const maxTokens = req.model === 'deepseek-chat' ? Math.min(MAX_TOKENS[req.replyLength], 8192) : MAX_TOKENS[req.replyLength]
    const usage: TokenUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }

    for (let step = 0; step < MAX_STEPS; step++) {
      if (req.signal.aborted) return { usage }

      const res = await fetch(endpoint(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model: req.model,
          messages: [{ role: 'system', content: system }, ...this.messages],
          tools,
          max_tokens: maxTokens,
          stream: true,
          stream_options: { include_usage: true }
        }),
        signal: req.signal
      })
      if (!res.ok || !res.body) throw new Error(await errorMessage(res))

      const result = await readStream(res.body, req.onDelta, req.signal)
      if (result.usage) {
        const hit = result.usage.prompt_cache_hit_tokens ?? 0
        usage.input += result.usage.prompt_cache_miss_tokens ?? result.usage.prompt_tokens - hit
        usage.cacheRead += hit
        usage.output += result.usage.completion_tokens
      }
      if (req.signal.aborted) {
        // Keep what was written so far, without half-finished tool calls.
        if (result.content) this.messages.push({ role: 'assistant', content: result.content })
        return { usage }
      }

      // A cut-off reply can leave a half-written tool call: never run it.
      if (result.finish === 'length' || result.finish === 'content_filter') {
        this.messages.push({ role: 'assistant', content: result.content || '…' })
        req.onDelta(
          result.finish === 'length'
            ? '\n\n_(I ran out of space for this reply. Choose a longer reply length in Settings.)_'
            : "\n\n_I can't help with that one._"
        )
        return { usage }
      }

      this.messages.push(
        result.toolCalls.length
          ? { role: 'assistant', content: result.content || null, tool_calls: result.toolCalls }
          : { role: 'assistant', content: result.content }
      )
      if (!result.toolCalls.length) return { usage }

      for (const call of result.toolCalls) {
        let content: string
        if (req.signal.aborted) content = 'Stopped by the user.'
        else {
          let input: Record<string, unknown> | undefined
          try {
            const parsed: unknown = JSON.parse(call.function.arguments || '{}')
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) input = parsed as Record<string, unknown>
          } catch {
            /* reported below */
          }
          if (!input) content = `Invalid input for ${call.function.name}: the arguments were not a JSON object.`
          else {
            req.onAction(req.tools.describe(call.function.name, input))
            const r = await req.tools.run(call.function.name, input)
            content = r.isError ? `Error: ${r.content}` : r.content
          }
        }
        this.messages.push({ role: 'tool', tool_call_id: call.id, content })
      }
      // Separate the text written before and after browser actions.
      req.onDelta('\n')
    }

    req.onDelta(`\n\n_(I stopped after ${MAX_STEPS} steps. Tell me if I should keep going.)_`)
    return { usage }
  }

  /** Adds the user's message, first dropping the oldest half of the turns when memory is full. */
  private beginTurn(text: string, memory: number): void {
    if (memory > 0) {
      const maxTurns = Math.max(1, Math.ceil(memory / 2))
      const starts = this.messages.flatMap((m, i) => (m.role === 'user' ? [i] : []))
      if (starts.length >= maxTurns) {
        const keep = Math.max(1, Math.floor(maxTurns / 2))
        this.messages = this.messages.slice(starts[starts.length - keep])
      }
    }
    // A turn stopped mid-task can end on tool results; a user message may follow them directly.
    this.messages.push({ role: 'user', content: text })
  }
}

/** Reads DeepSeek's server-sent events: text goes to onDelta as it arrives, tool calls are assembled. */
async function readStream(body: ReadableStream<Uint8Array>, onDelta: (t: string) => void, signal: AbortSignal): Promise<StreamResult> {
  const out: StreamResult = { content: '', toolCalls: [], finish: null }
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    read: while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let nl: number
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim()
        buffer = buffer.slice(nl + 1)
        if (!line.startsWith('data:')) continue
        const data = line.slice(5).trim()
        if (data === '[DONE]') break read
        let chunk: {
          choices?: {
            delta?: {
              content?: string | null
              tool_calls?: { index: number; id?: string; function?: { name?: string; arguments?: string } }[]
            }
            finish_reason?: string | null
          }[]
          usage?: StreamResult['usage']
        }
        try {
          chunk = JSON.parse(data)
        } catch {
          continue
        }
        if (chunk.usage) out.usage = chunk.usage
        const choice = chunk.choices?.[0]
        if (!choice) continue
        if (choice.finish_reason) out.finish = choice.finish_reason
        const delta = choice.delta
        if (delta?.content) {
          out.content += delta.content
          onDelta(delta.content)
        }
        for (const tc of delta?.tool_calls ?? []) {
          const call = (out.toolCalls[tc.index] ??= { id: '', type: 'function', function: { name: '', arguments: '' } })
          if (tc.id) call.id = tc.id
          if (tc.function?.name) call.function.name += tc.function.name
          if (tc.function?.arguments) call.function.arguments += tc.function.arguments
        }
      }
    }
  } catch (err) {
    if (!signal.aborted) throw err
  }
  out.toolCalls = out.toolCalls.filter(Boolean)
  return out
}

async function errorMessage(res: Response): Promise<string> {
  let detail = ''
  try {
    const body = (await res.json()) as { error?: { message?: string } }
    detail = body.error?.message ?? ''
  } catch {
    /* no JSON body */
  }
  if (res.status === 401) return 'DeepSeek rejected the API key. Check it in Settings → AI.'
  if (res.status === 402) return 'Your DeepSeek account has no balance left. Top it up at platform.deepseek.com.'
  if (res.status === 429) return 'DeepSeek is rate limiting requests. Try again in a moment.'
  if (res.status >= 500) return `DeepSeek is having problems right now (${res.status}). Try again later.`
  return `DeepSeek error (${res.status})${detail ? `: ${detail}` : ''}`
}
