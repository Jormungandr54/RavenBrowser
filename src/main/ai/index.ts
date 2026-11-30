import Anthropic from '@anthropic-ai/sdk'
import type { AIProviderInfo, TokenUsage } from '@shared/types'
import { settingsStore } from '../settings/store'
import { ClaudeProvider } from './claude'
import { DeepSeekProvider } from './deepseek'
import { GeminiProvider } from './gemini'
import type { AIProvider, ChatRequest } from './provider'

/** Register new AI providers here. */
const providers: AIProvider[] = [new ClaudeProvider(), new DeepSeekProvider(), new GeminiProvider()]

export function listProviders(): AIProviderInfo[] {
  return providers.map((p) => ({
    id: p.id,
    name: p.name,
    models: p.models,
    hasKey: Boolean(settingsStore().getApiKey(p.id)) || p.hasAmbientKey()
  }))
}

export function resetConversations(): void {
  for (const p of providers) p.reset()
}

export async function chat(providerId: string, req: ChatRequest): Promise<{ usage?: TokenUsage }> {
  const provider = providers.find((p) => p.id === providerId)
  if (!provider) throw new Error(`Unknown AI provider "${providerId}"`)
  try {
    return await provider.chat(req, settingsStore().getApiKey(provider.id))
  } catch (err) {
    throw new Error(friendlyError(err))
  }
}

function friendlyError(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError)
    return 'The API key was rejected. Check it in Settings → AI.'
  if (err instanceof Anthropic.RateLimitError) return 'Rate limited by the AI provider. Try again in a moment.'
  if (err instanceof Anthropic.APIConnectionError) return 'Could not reach the AI provider. Check your connection.'
  if (err instanceof Anthropic.APIError) return `AI provider error (${err.status ?? '?'}): ${err.message}`
  // The Anthropic SDK's message when no key was given at all.
  if (err instanceof Error && /could not resolve authentication method/i.test(err.message))
    return 'No Anthropic API key set. Add one in Settings → AI, or paste it in the chat.'
  return err instanceof Error ? err.message : String(err)
}
