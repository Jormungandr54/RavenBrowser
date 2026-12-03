import Anthropic from '@anthropic-ai/sdk'
import type { AIProviderInfo, TokenUsage } from '@shared/types'
import { settingsStore } from '../settings/store'
import { ClaudeProvider } from './claude'
import { DeepSeekProvider } from './deepseek'
import { GeminiProvider } from './gemini'
import type { AIProvider, ChatRequest } from './provider'
import { t } from '../i18n'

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
  if (!provider) throw new Error(t('ai.unknownProvider', { provider: providerId }))
  try {
    return await provider.chat(req, settingsStore().getApiKey(provider.id))
  } catch (err) {
    throw new Error(friendlyError(err))
  }
}

function friendlyError(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError)
    return t('ai.keyRejected')
  if (err instanceof Anthropic.RateLimitError) return t('ai.rateLimited')
  if (err instanceof Anthropic.APIConnectionError) return t('ai.unreachable')
  if (err instanceof Anthropic.APIError) return t('ai.providerError', { status: String(err.status ?? '?'), message: err.message })
  // The Anthropic SDK's message when no key was given at all.
  if (err instanceof Error && /could not resolve authentication method/i.test(err.message))
    return t('ai.noKey', { provider: 'Anthropic' })
  return err instanceof Error ? err.message : String(err)
}
