import Anthropic from '@anthropic-ai/sdk'
import { type AIProvider, type ChatRequest, systemPrompt } from './provider'

export class ClaudeProvider implements AIProvider {
  readonly id = 'claude'
  readonly name = 'Claude (Anthropic)'
  readonly models = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2']

  async chat(req: ChatRequest, apiKey: string | undefined): Promise<void> {
    // With no saved key the SDK falls back to ANTHROPIC_API_KEY / `ant auth login`.
    const client = new Anthropic(apiKey ? { apiKey } : {})

    const stream = client.beta.messages.stream(
      {
        model: req.model,
        max_tokens: 16000,
        system: systemPrompt(req.page, req.customInstructions),
        messages: req.messages.map((m) => ({ role: m.role, content: m.content })),
        // Chat replies don't need deep reasoning; keeps the bubble snappy.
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

    if (message.stop_reason === 'refusal') {
      req.onDelta("\n\n_I can't help with that one._")
    } else if (message.stop_reason === 'max_tokens') {
      req.onDelta('\n\n_(reply cut off — it hit the length limit)_')
    }
  }
}
