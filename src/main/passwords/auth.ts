import { execFile } from 'node:child_process'
import { BrowserWindow, dialog, systemPreferences } from 'electron'

/**
 * Asks the person at the keyboard to prove it before a saved password is shown
 * or copied. Without this, anyone who walks up to an unlocked browser, or any
 * flaw in Raven's own pages, could read every saved password in one click.
 *
 * - Windows: Windows Hello (face, fingerprint or PIN).
 * - macOS: Touch ID, or the account password.
 * - Otherwise (Linux, or no sign-in method set up): a confirmation dialog. That
 *   only stops accidental or scripted requests, not a person sitting there, and
 *   says so in the dialog.
 */

/** After a successful check, further requests within this time don't ask again. */
const GRACE_MS = 60_000
let verifiedAt = 0

// Runs in Windows PowerShell 5.1, which can call the Windows Runtime. The reason
// text arrives in an environment variable, never inside the script text.
const HELLO_SCRIPT = `
$ErrorActionPreference = 'Stop'
try {
  [void][Windows.Security.Credentials.UI.UserConsentVerifier,Windows.Security.Credentials.UI,ContentType=WindowsRuntime]
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
  $await = { param($op, $type) $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); [void]$t.Wait(-1); $t.Result }
  $ui = [Windows.Security.Credentials.UI.UserConsentVerifier]
  $avail = & $await $ui::CheckAvailabilityAsync() ([Windows.Security.Credentials.UI.UserConsentVerifierAvailability])
  if ($avail.ToString() -ne 'Available') { 'unavailable'; exit }
  $result = & $await $ui::RequestVerificationAsync($env:RAVEN_REASON) ([Windows.Security.Credentials.UI.UserConsentVerificationResult])
  $result.ToString()
} catch { 'unavailable' }
`

type Outcome = 'ok' | 'denied' | 'unavailable'

function windowsHello(reason: string): Promise<Outcome> {
  const encoded = Buffer.from(HELLO_SCRIPT, 'utf16le').toString('base64')
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { windowsHide: true, timeout: 120_000, env: { ...process.env, RAVEN_REASON: reason } },
      (err, stdout) => {
        const answer = String(stdout).trim().split(/\r?\n/).pop() ?? ''
        if (answer === 'Verified') resolve('ok')
        else if (answer === 'unavailable' || (err && !answer)) resolve('unavailable')
        else resolve('denied') // Canceled, RetriesExhausted, DeviceBusy...
      }
    )
  })
}

async function touchId(reason: string): Promise<Outcome> {
  if (!systemPreferences.canPromptTouchID()) return 'unavailable'
  try {
    await systemPreferences.promptTouchID(reason)
    return 'ok'
  } catch {
    return 'denied'
  }
}

async function confirmDialog(reason: string): Promise<boolean> {
  const options = {
    type: 'question' as const,
    title: 'Raven',
    message: reason,
    detail:
      'Raven can’t ask for your fingerprint, face or PIN on this computer, so this only confirms the request. ' +
      'Set up Windows Hello, Touch ID or a keychain unlock to protect your passwords better.',
    buttons: ['Cancel', 'Show password'],
    defaultId: 0,
    cancelId: 0,
    noLink: true
  }
  const win = BrowserWindow.getFocusedWindow()
  const { response } = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options)
  return response === 1
}

/** True when the person passed the check (or recently did). */
export async function confirmIdentity(reason: string): Promise<boolean> {
  if (Date.now() - verifiedAt < GRACE_MS) return true
  const outcome =
    process.platform === 'win32' ? await windowsHello(reason) : process.platform === 'darwin' ? await touchId(reason) : 'unavailable'
  if (outcome === 'ok') {
    verifiedAt = Date.now()
    return true
  }
  if (outcome === 'denied') return false
  return confirmDialog(reason) // no stronger check available: no grace period either
}
