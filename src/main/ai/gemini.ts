import { app } from 'electron'
import type { TokenUsage } from '@shared/types'
import type { ToolDef } from './browserTools'
import { type AIProvider, type ChatRequest, MAX_TOKENS, systemPrompt } from './provider'

/** Most browser actions in one turn before the assistant stops and reports back. */
const MAX_STEPS = 30
/** GEMINI_BASE_URL is for development only (e.g. a local mock server). Ignored in the installed app, as the API key goes to this address. */
const baseUrl = (): string => (!app.isPackaged && process.env['GEMINI_BASE_URL']) || 'https://generativelanguage.googleapis.com'

/** One piece of a message. thoughtSignature (Gemini 3) must be sent back exactly as received. */
interface Part {
  text?: string
  thought?: boolean
  thoughtSignature?: string
  functionCall?: { id?: string; name: string; args?: Record<string, unknown> }
  functionResponse?: { id?: string; name: string; response: Record<string, unknown> }
}

interface Content {
  role: 'user' | 'model'
  parts: Part[]
}

interface Chunk {
  candidates?: { content?: { parts?: Part[] }; finishReason?: string }[]
  usageMetadata?: {
    promptTokenCount?: number
    candidatesTokenCount?: number
    thoughtsTokenCount?: number
    cachedContentTokenCount?: number
  }
  promptFeedback?: { blockReason?: string }
}

/**
 * Google Gemini, through the native Gemini API (generativelanguage.googleapis.com).
 *
 * The native API is used rather than Google's OpenAI-compatible endpoint
 * because the newer "AQ." API keys are reported to work only on the native
 * one. Keys go in the x-goog-api-key header, never in the URL.
 */
export class GeminiProvider implements AIProvider {
  readonly id = 'gemini'
  readonly name = 'Google Gemini'
  // Flash is fast and cheap; Flash-Lite is the cheapest; Pro reasons best (preview).
  readonly models = ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-pro-preview', 'gemini-flash-latest']

  private contents: Content[] = []

  reset(): void {
    this.contents = []
  }

  hasAmbientKey(): boolean {
    return Boolean(process.env['GEMINI_API_KEY'])
  }

  async chat(req: ChatRequest, savedKey: string | undefined): Promise<{ usage?: TokenUsage }> {
    const apiKey = savedKey || process.env['GEMINI_API_KEY']
    if (!apiKey) throw new Error('No Gemini API key set. Add one in Settings → AI, or paste it in the chat.')

    this.beginTurn(req.userText, req.memory)
    const body = {
      systemInstruction: { parts: [{ text: systemPrompt(req.replyLength, req.customInstructions) }] },
      tools: [{ functionDeclarations: req.tools.definitions.map(declaration) }],
      generationConfig: { maxOutputTokens: MAX_TOKENS[req.replyLength] }
    }
    const usage: TokenUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
    const url = `${baseUrl()}/v1beta/models/${encodeURIComponent(req.model)}:streamGenerateContent?alt=sse`

    for (let step = 0; step < MAX_STEPS; step++) {
      if (req.signal.aborted) return { usage }

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({ ...body, contents: this.contents }),
        signal: req.signal
      })
      if (!res.ok || !res.body) throw new Error(await errorMessage(res))

      const result = await readStream(res.body, req.onDelta, req.signal)
      const u = result.usage
      if (u) {
        const cached = u.cachedContentTokenCount ?? 0
        usage.input += (u.promptTokenCount ?? 0) - cached
        usage.cacheRead += cached
        usage.output += (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0)
      }
      const calls = result.parts.filter((p) => p.functionCall)

      if (req.signal.aborted) {
        const text = result.parts.filter((p) => p.text && !p.thought)
        if (text.length) this.contents.push({ role: 'model', parts: text })
        return { usage }
      }
      if (result.blocked || result.finish === 'MAX_TOKENS' || (!result.parts.length && result.finish !== 'STOP')) {
        // Never keep a half-written function call from a cut-off reply.
        const text = result.parts.filter((p) => p.text && !p.thought)
        this.contents.push({ role: 'model', parts: text.length ? text : [{ text: '…' }] })
        req.onDelta(
          result.finish === 'MAX_TOKENS'
            ? '\n\n_(I ran out of space for this reply. Choose a longer reply length in Settings.)_'
            : "\n\n_I can't help with that one._"
        )
        return { usage }
      }

      this.contents.push({ role: 'model', parts: result.parts.length ? result.parts : [{ text: '…' }] })
      if (!calls.length) return { usage }

      const responses: Part[] = []
      for (const { functionCall: call } of calls) {
        if (!call) continue
        let output: string
        let isError = false
        if (req.signal.aborted) {
          output = 'Stopped by the user.'
          isError = true
        } else {
          const input = call.args && typeof call.args === 'object' && !Array.isArray(call.args) ? call.args : {}
          req.onAction(req.tools.describe(call.name, input))
          const r = await req.tools.run(call.name, input)
          output = r.content
          isError = !!r.isError
        }
        responses.push({
          functionResponse: {
            ...(call.id ? { id: call.id } : {}),
            name: call.name,
            response: isError ? { error: output } : { output }
          }
        })
      }
      this.contents.push({ role: 'user', parts: responses })
      // Separate the text written before and after browser actions.
      req.onDelta('\n')
    }

    req.onDelta(`\n\n_(I stopped after ${MAX_STEPS} steps. Tell me if I should keep going.)_`)
    return { usage }
  }

  /** Adds the user's message, first dropping the oldest half of the turns when memory is full. */
  private beginTurn(text: string, memory: number): void {
    const isTurnStart = (c: Content): boolean => c.role === 'user' && c.parts.some((p) => p.text !== undefined)
    if (memory > 0) {
      const maxTurns = Math.max(1, Math.ceil(memory / 2))
      const starts = this.contents.flatMap((c, i) => (isTurnStart(c) ? [i] : []))
      if (starts.length >= maxTurns) {
        const keep = Math.max(1, Math.floor(maxTurns / 2))
        this.contents = this.contents.slice(starts[starts.length - keep])
      }
    }
    const last = this.contents.at(-1)
    // A turn stopped mid-task ends on function responses: add the text to that same user message.
    if (last?.role === 'user') last.parts.push({ text })
    else this.contents.push({ role: 'user', parts: [{ text }] })
  }
}

/**
 * Gemini takes an OpenAPI-style subset of JSON Schema: no additionalProperties,
 * and a tool without parameters leaves them out entirely.
 */
function declaration(t: ToolDef): Record<string, unknown> {
  const { additionalProperties: _ignored, ...schema } = t.input_schema
  const hasParams = Object.keys(schema.properties).length > 0
  return { name: t.name, description: t.description, ...(hasParams ? { parameters: schema } : {}) }
}

/** Reads the SSE stream: text goes to onDelta as it arrives; parts are merged for the history. */
async function readStream(
  body: ReadableStream<Uint8Array>,
  onDelta: (t: string) => void,
  signal: AbortSignal
): Promise<{ parts: Part[]; finish?: string; blocked: boolean; usage?: Chunk['usageMetadata'] }> {
  const out: { parts: Part[]; finish?: string; blocked: boolean; usage?: Chunk['usageMetadata'] } = { parts: [], blocked: false }
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const handle = (chunk: Chunk): void => {
    if (chunk.usageMetadata) out.usage = chunk.usageMetadata
    if (chunk.promptFeedback?.blockReason) out.blocked = true
    const candidate = chunk.candidates?.[0]
    if (!candidate) return
    if (candidate.finishReason) {
      out.finish = candidate.finishReason
      if (/SAFETY|PROHIBITED|BLOCKLIST|SPII|RECITATION/.test(candidate.finishReason)) out.blocked = true
    }
    for (const part of candidate.content?.parts ?? []) {
      const last = out.parts.at(-1)
      if (part.text !== undefined && !part.functionCall) {
        if (!part.thought) onDelta(part.text)
        // Consecutive text pieces become one part; a signature on any piece is kept.
        if (last && last.text !== undefined && !last.functionCall && !!last.thought === !!part.thought) {
          last.text += part.text
          if (part.thoughtSignature) last.thoughtSignature = part.thoughtSignature
          continue
        }
      }
      out.parts.push({ ...part })
    }
  }
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let nl: number
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim()
        buffer = buffer.slice(nl + 1)
        if (!line.startsWith('data:')) continue
        try {
          handle(JSON.parse(line.slice(5).trim()) as Chunk)
        } catch {
          /* ignore a malformed event */
        }
      }
    }
  } catch (err) {
    if (!signal.aborted) throw err
  }
  return out
}

async function errorMessage(res: Response): Promise<string> {
  let detail = ''
  let reason = ''
  try {
    const body = (await res.json()) as { error?: { message?: string; status?: string; details?: { reason?: string }[] } }
    detail = body.error?.message ?? ''
    reason = body.error?.details?.find((d) => d.reason)?.reason ?? body.error?.status ?? ''
  } catch {
    /* no JSON body */
  }
  if (res.status === 401 || res.status === 403 || /API_KEY_INVALID|UNAUTHENTICATED|ACCESS_TOKEN_TYPE_UNSUPPORTED/.test(reason))
    return `Google rejected the Gemini API key${detail ? ` (${detail})` : ''}. Check it in Settings → AI, or create a new one at aistudio.google.com.`
  if (res.status === 404) return `Gemini doesn't know the model you picked${detail ? ` (${detail})` : ''}. Choose another one in Settings → AI.`
  if (res.status === 429) return 'Gemini quota or rate limit reached. Try again in a moment, or check your plan in Google AI Studio.'
  if (res.status >= 500) return `Gemini is having problems right now (${res.status}). Try again later.`
  return `Gemini error (${res.status})${detail ? `: ${detail}` : ''}`
}
