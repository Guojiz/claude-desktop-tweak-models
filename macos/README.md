# macOS support

The macOS helper creates a separate managed copy at
`~/Applications/Claude Tweak Models.app`. It does **not** modify the official
`/Applications/Claude.app` bundle.

It currently performs four coordinated changes:

1. patches the Gateway / Mantle model-ID validation in `ion-dist`;
2. patches the same validation inside `app.asar` without changing archive offsets;
3. recalculates the affected ASAR file-integrity blocks and the
   `ElectronAsarIntegrity` header hash;
4. ad-hoc signs the managed app copy with minimal Electron runtime entitlements.
   Anthropic Team-ID, application-identifier, shared-Keychain, and other
   restricted entitlements are intentionally removed because an ad-hoc
   signature cannot satisfy them.

## Requirements

- macOS with Claude Desktop installed in `/Applications/Claude.app`;
- Developer Mode enabled inside Claude Desktop;
- Node.js 20 or newer.

## Detect compatibility

```bash
node macos/claude-tweak-models.mjs detect
```

Detection is read-only. A compatible unpatched build reports non-zero
`asarMatches` and `frontendMatches`, plus valid ASAR-header and code-signature
checks.

## Install the managed copy

```bash
node macos/claude-tweak-models.mjs install
```

Or double-click `macos/Patch-Claude-ThirdParty-Models.command` after cloning the
repository. The installer refuses to replace an existing target automatically.
If Claude updates, move the old managed copy somewhere recoverable and run the
installer again from the new official build.

## Verify

```bash
node macos/claude-tweak-models.mjs verify
```

Verification checks every packed file's ASAR integrity metadata, the macOS
header hash, the remaining validation patterns, and the app bundle signature.

## Current boundary

The helper does not copy, request, print, or change API keys and provider
credentials. Local patch and signature verification do not prove that a chosen
third-party provider accepts requests; that final test still depends on the
provider configuration and account.

The managed copy cannot inherit Anthropic-only shared Keychain groups or other
Team-ID-bound capabilities. Existing Chromium profile state may still work, but
authentication or features that require those restricted capabilities must be
tested separately on each Claude Desktop release.
