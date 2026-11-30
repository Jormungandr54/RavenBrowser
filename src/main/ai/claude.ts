import Anthropic from '@anthropic-ai/sdk'
import type { TokenUsage } from '@shared/types'
import { type AIProvider, type ChatRequest, MAX_TOKENS, systemPrompt } from './provider'

export class ClaudeProvider implements AIProvider {
  readonly id = 'claude'
  readonly name = 'Claude (Anthropic)'
  // Haiku is by far the cheapest; Opus is the most capable.
  readonly models = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2']

  async chat(req: ChatRequest, apiKey: string | undefined): Promise<{ text: string; usage?: TokenUsage }> {
    // With no saved key the SDK falls back to ANTHROPIC_API_KEY / `ant auth login`.
    const client = new Anthropic(apiKey ? { apiKey } : {})

    const stream = client.beta.messages.stream(
      {
        model: req.model,
        max_tokens: MAX_TOKENS[req.replyLength],
        system: systemPrompt(req.replyLength, req.customInstructions),
        messages: req.messages.map((m) => ({ role: m.role, content: m.content })),
        // Caches the conversation so far; the next turn re-reads it at ~10% of the price.
        cache_control: { type: 'ephemeral' },
        // Chat replies don't need deep reasoning: fewer thinking tokens.
        output_config: { effort: 'low' },
        // If the model declines for safety reasons, the API retries on a
        // suitable fallback model inside the same request.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default'
      },
      { signal: req.signal }
    )

    stream.on('text', (text) => req.onDelta(text))
    const message = await stream.finalMessage()

    let text = message.content.map((b) => (b.type === 'text' ? b.text : '')).join('')
    const append = (note: string): void => {
      text += note
      req.onDelta(note)
    }
    if (message.stop_reason === 'refusal') append("\n\n_I can't help with that one._")
    else if (message.stop_reason === 'max_tokens')
      append('\n\n_(reply cut off: it hit the length limit. Choose a longer reply length in Settings.)_')

    const u = message.usage
    return {
      text,
      usage: {
        input: u.input_tokens,
        output: u.output_tokens,
        cacheRead: u.cache_read_input_tokens ?? 0,
        cacheWrite: u.cache_creation_input_tokens ?? 0
      }
    }
  }
}
