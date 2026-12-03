import { webFrame } from 'electron'

/**
 * Google asks for a passkey or security key first when the browser says it supports them,
 * and Raven can't complete that step reliably. On Google's sign-in pages only, say they
 * aren't supported, so Google offers the password instead. Google may still ask for its
 * usual second step (phone prompt, code).
 */
export function hidePasskeysOnGoogleSignIn(): void {
  if (location.hostname !== 'accounts.google.com') return
  // The page's own world: the preload's isolated world has a separate `window`.
  void webFrame.executeJavaScript('delete window.PublicKeyCredential')
}
