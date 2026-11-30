import type { Cookie, Session } from 'electron'
import type { AccountsInfo, SignedInAccount } from '@shared/types'

/**
 * Which accounts the user is signed in to, read from the browser's own login
 * cookies. Nothing is sent anywhere, except asking Google itself which Google
 * accounts are signed in (the same request Chrome makes) to show the email.
 */
interface Service {
  name: string
  domain: string
  url: string
  /** Signed in when any of these cookies is present on the domain. */
  cookies: string[]
  /** Optional: read the user name from a cookie. */
  userCookie?: string
}

const SERVICES: Service[] = [
  { name: 'Google', domain: 'google.com', url: 'https://myaccount.google.com/', cookies: ['__Secure-1PSID', 'SID', '__Secure-3PSID'] },
  { name: 'GitHub', domain: 'github.com', url: 'https://github.com/', cookies: ['user_session', 'logged_in'], userCookie: 'dotcom_user' },
  { name: 'Microsoft', domain: 'live.com', url: 'https://account.microsoft.com/', cookies: ['__Host-MSAAUTH', 'MSPAuth', 'ESTSAUTHPERSISTENT'] },
  { name: 'Microsoft (work/school)', domain: 'microsoftonline.com', url: 'https://myaccount.microsoft.com/', cookies: ['ESTSAUTHPERSISTENT', 'ESTSAUTH'] },
  { name: 'Apple', domain: 'apple.com', url: 'https://account.apple.com/', cookies: ['myacinfo'] },
  { name: 'Facebook', domain: 'facebook.com', url: 'https://www.facebook.com/', cookies: ['c_user'] },
  { name: 'Instagram', domain: 'instagram.com', url: 'https://www.instagram.com/', cookies: ['sessionid'] },
  { name: 'X (Twitter)', domain: 'x.com', url: 'https://x.com/', cookies: ['auth_token'] },
  { name: 'Reddit', domain: 'reddit.com', url: 'https://www.reddit.com/', cookies: ['reddit_session', 'token_v2'] },
  { name: 'LinkedIn', domain: 'linkedin.com', url: 'https://www.linkedin.com/', cookies: ['li_at'] },
  { name: 'Amazon', domain: 'amazon.com', url: 'https://www.amazon.com/', cookies: ['at-main', 'x-main'] },
  { name: 'Amazon España', domain: 'amazon.es', url: 'https://www.amazon.es/', cookies: ['at-acbes', 'x-acbes'] },
  { name: 'Notion', domain: 'notion.so', url: 'https://www.notion.so/', cookies: ['token_v2'] },
  { name: 'Twitch', domain: 'twitch.tv', url: 'https://www.twitch.tv/', cookies: ['auth-token'], userCookie: 'login' },
  { name: 'Anthropic Console', domain: 'anthropic.com', url: 'https://console.anthropic.com/', cookies: ['sessionKey'] },
  { name: 'Claude', domain: 'claude.ai', url: 'https://claude.ai/', cookies: ['sessionKey'] }
]

/** "accounts.google.com" -> "google.com" (good enough for grouping; handles co.uk-style suffixes). */
export function siteOf(host: string): string {
  const parts = host.replace(/^\./, '').split('.')
  if (parts.length <= 2) return parts.join('.')
  const sld = parts[parts.length - 2]
  const twoLevel = sld.length <= 3 && ['co', 'com', 'org', 'net', 'gov', 'edu', 'ac'].includes(sld)
  return parts.slice(twoLevel ? -3 : -2).join('.')
}

export async function listAccounts(ses: Session): Promise<AccountsInfo> {
  const all = await ses.cookies.get({})
  const bySite = new Map<string, Cookie[]>()
  for (const c of all) {
    const site = siteOf(c.domain ?? '')
    if (!site) continue
    bySite.set(site, [...(bySite.get(site) ?? []), c])
  }

  const signedIn: SignedInAccount[] = []
  const known = new Set<string>()
  for (const service of SERVICES) {
    const cookies = bySite.get(service.domain) ?? []
    const hit = cookies.some((c) => service.cookies.includes(c.name) && c.value && c.value !== 'no')
    if (!hit) continue
    known.add(service.domain)
    const user = service.userCookie ? cookies.find((c) => c.name === service.userCookie)?.value : undefined
    signedIn.push({ service: service.name, domain: service.domain, url: service.url, user: user ? decodeURIComponent(user) : undefined })
  }

  const google = signedIn.find((a) => a.domain === 'google.com')
  if (google) google.user = await googleAccounts(ses)

  const others = [...bySite.entries()]
    .filter(([site]) => !known.has(site))
    .map(([domain, cookies]) => ({ domain, cookies: cookies.length }))
    .sort((a, b) => b.cookies - a.cookies)

  return { signedIn, others }
}

/** Emails of the signed-in Google accounts (Google's own account list endpoint). */
async function googleAccounts(ses: Session): Promise<string | undefined> {
  try {
    const res = await ses.fetch('https://accounts.google.com/ListAccounts?gpsia=1&source=ChromiumBrowser&json=standard', {
      method: 'POST',
      credentials: 'include'
    })
    const data = (await res.json()) as [string, unknown[][]]
    const emails = (data[1] ?? []).map((a) => a[3]).filter((e): e is string => typeof e === 'string' && e.includes('@'))
    return emails.length ? emails.join(', ') : undefined
  } catch {
    return undefined
  }
}

/** Sign out of a site by deleting its cookies and stored data (all subdomains). */
export async function signOut(ses: Session, site: string): Promise<void> {
  const all = await ses.cookies.get({})
  await Promise.all(
    all
      .filter((c) => siteOf(c.domain ?? '') === site)
      .map((c) => {
        const host = (c.domain ?? '').replace(/^\./, '')
        const url = `${c.secure ? 'https' : 'http'}://${host}${c.path ?? '/'}`
        return ses.cookies.remove(url, c.name).catch(() => undefined)
      })
  )
  for (const origin of [`https://${site}`, `https://www.${site}`]) {
    await ses.clearStorageData({ origin, storages: ['localstorage', 'indexdb', 'serviceworkers', 'cachestorage'] }).catch(() => undefined)
  }
}
