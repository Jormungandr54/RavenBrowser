# Security

## Reporting a vulnerability

Please don't open a public issue for a security problem. Use GitHub's private
reporting instead: **Security → Report a vulnerability** on this repository.
Include the version, what you did, and what you expected to happen.

## How releases are protected

- **Updates are verified.** The app only installs an update whose SHA-512
  checksum matches the one in the release's `latest*.yml`
  (see `src/main/updater.ts`).
- **CI never publishes from build code.** The job that builds and packages
  (`.github/workflows/build.yml`) has a read-only token. A separate job, which runs
  no project code, attaches the files to a *draft* release, and a person publishes it.
- **Pinned actions, audited dependencies.** Third-party actions are pinned to a
  commit, installs skip dependency scripts (`npm ci --ignore-scripts`), and the
  build fails on known high-severity vulnerabilities in shipped dependencies.

## Code signing (to set up)

Builds are **not signed yet**. Until they are, an update's integrity depends on
the GitHub account and release process alone, and Windows/macOS will show
"unknown publisher" warnings. To turn signing on:

1. **Windows**: get a code-signing certificate (or Azure Trusted Signing) and add
   the secrets `CSC_LINK` (the `.pfx`, base64) and `CSC_KEY_PASSWORD` to the repository.
   Signing then happens automatically for tag builds. After the first signed
   release, set `win.signtoolOptions.publisherName` in `electron-builder.yml` so the
   updater also checks the publisher. Don't set it earlier: unsigned builds could
   no longer update.
2. **macOS**: an Apple Developer ID certificate in the same two secrets, notarization
   settings, and replace the ad-hoc `identity: '-'` in `electron-builder.yml` with the Developer ID (and turn `hardenedRuntime` back on).

## Repository settings that matter (outside the code)

- Two-factor authentication (ideally a security key) on every account that can
  publish releases.
- Protect the `main` branch and `v*` tags (Settings → Rules) so history and
  release tags can't be rewritten.
- Require approval for workflows from outside contributors, and review any change
  to `.github/workflows/` carefully.
