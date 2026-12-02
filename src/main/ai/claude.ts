import Anthropic from '@anthropic-ai/sdk'
import type { TokenUsage } from '@shared/types'
import { Conversation } from './conversation'
import { type AIProvider, type ChatRequest, MAX_TOKENS, systemPrompt } from './provider'
import { t } from '../i18n'

type BetaMessage = Anthropic.Beta.Messages.BetaMessage
type ToolResultBlock = Anthropic.Beta.Messages.BetaToolResultBlockParam
type ToolUseBlock = Anthropic.Beta.Messages.BetaToolUseBlock

/** Most browser actions in one turn before the assistant stops and reports back. */
const MAX_STEPS = 30

export class ClaudeProvider implements AIProvider {
  readonly id = 'claude'
  readonly name = 'Claude (Anthropic)'
  // Sonnet is the default (price and reliability); Haiku is by far the cheapest; Opus and Fable the most capable.
  readonly models = ['claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-5-5', 'claude-fable-5-2']

  private conversation = new Conversation()

  reset(): void {
    this.conversation.reset()
  }

  hasAmbientKey(): boolean {
    return Boolean(process.env['ANTHROPIC_API_KEY'] || process.env['ANTHROPIC_AUTH_TOKEN'])
  }

  async chat(req: ChatRequest, apiKey: string | undefined): Promise<{ usage?: TokenUsage }> {
    // With no saved key the SDK falls back to ANTHROPIC_API_KEY / `ant auth login`.
    const client = new Anthropic(apiKey ? { apiKey } : {})
    const conv = this.conversation
    const system = systemPrompt(req.replyLength, req.customInstructions)
    conv.beginTurn(req.userText, req.memory, `${req.model}\n${system}`)

    const tools = req.tools.definitions.map((t) => ({ ...t, eager_input_streaming: true }))
    // Haiku has no server-side fallback model, and its docs say not to send the parameter.
    const fallback = !req.model.startsWith('claude-haiku')
    const usage: TokenUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
    let jsonRetries = 0
    let thinkingRetried = false

    for (let step = 0; step < MAX_STEPS; step++) {
      if (req.signal.aborted) return { usage }

      const stream = client.beta.messages.stream(
        {
          model: req.model,
          max_tokens: MAX_TOKENS[req.replyLength],
          system,
          tools,
          messages: conv.messages,
          // Caches tools + system + conversation; the next request re-reads them at ~10% of the price.
          cache_control: { type: 'ephemeral' },
          // Chat and simple browsing don't need deep reasoning: fewer thinking tokens.
          output_config: { effort: 'low' },
          // Page reads are the biggest part of a conversation (up to ~7k tokens each) and are
          // re-sent on every step: once it passes 20k tokens, all but the 2 newest are cleared
          // server-side, in chunks of at least 8k so the cache isn't invalidated every turn.
          context_management: {
            edits: [
              {
                type: 'clear_tool_uses_20250919',
                trigger: { type: 'input_tokens', value: 20_000 },
                keep: { type: 'tool_uses', value: 2 },
                clear_at_least: { type: 'input_tokens', value: 8_000 }
              }
            ]
          },
          // If the model declines for safety reasons, the API retries on a
          // suitable fallback model inside the same request.
          betas: fallback ? ['server-side-fallback-2026-07-01', 'context-management-2025-06-27'] : ['context-management-2025-06-27'],
          ...(fallback ? { fallbacks: 'default' as const } : {})
        },
        { signal: req.signal }
      )
      stream.on('text', (text) => req.onDelta(text))

      let message: BetaMessage
      try {
        message = await stream.finalMessage()
        jsonRetries = 0
      } catch (err) {
        if (req.signal.aborted) return { usage }
        // A thinking block that no longer matches the history: drop them all and retry once.
        if (err instanceof Anthropic.BadRequestError && /signature|thinking/i.test(err.message) && !thinkingRetried) {
          thinkingRetried = true
          conv.stripThinking()
          step--
          continue
        }
        // Unparseable streamed tool input or a dropped connection: re-issue the turn (API errors are real errors).
        if (err instanceof Anthropic.APIError || jsonRetries++ >= 2) throw err
        step--
        continue
      }

      const u = message.usage
      usage.input += u.input_tokens
      usage.output += u.output_tokens
      usage.cacheRead += u.cache_read_input_tokens ?? 0
      usage.cacheWrite += u.cache_creation_input_tokens ?? 0

      const toolUses = message.content.filter((b): b is ToolUseBlock => b.type === 'tool_use')

      if (message.stop_reason === 'pause_turn') {
        conv.append({ role: 'assistant', content: message.content })
        continue
      }
      // A refusal or a cut-off can leave a half-written tool call: never run it.
      if (message.stop_reason === 'refusal' || message.stop_reason === 'max_tokens') {
        const text = message.content.filter((b) => b.type === 'text')
        conv.append({ role: 'assistant', content: text.length ? text : [{ type: 'text', text: '…' }] })
        req.onDelta(
          message.stop_reason === 'refusal'
            ? `\n\n_${t('ai.refusal')}_`
            : `\n\n_(${t('ai.outOfSpace')})_`
        )
        return { usage }
      }

      conv.append({ role: 'assistant', content: message.content })
      if (!toolUses.length) return { usage }

      const results: ToolResultBlock[] = []
      for (const tool of toolUses) {
        if (req.signal.aborted) {
          results.push({ type: 'tool_result', tool_use_id: tool.id, is_error: true, content: 'Stopped by the user.' })
          continue
        }
        const input = (tool.input ?? {}) as Record<string, unknown>
        req.onAction(req.tools.describe(tool.name, input))
        const result = await req.tools.run(tool.name, input)
        results.push({ type: 'tool_result', tool_use_id: tool.id, content: result.content, is_error: result.isError })
      }
      conv.append({ role: 'user', content: results })
      // Separate the text written before and after browser actions.
      req.onDelta('\n')
    }

    req.onDelta(`\n\n_(I stopped after ${MAX_STEPS} steps. Tell me if I should keep going.)_`)
    return { usage }
  }
}
