# Security & Publishing Notes

This repository is prepared for portfolio / product showcase use.

Do **not** commit:

- Apple Developer certificates or provisioning files
- Windows signing certificates
- Private keys, `.env` files, API keys, tokens, or notarization credentials
- Local runtime configuration from `~/Library/Application Support/...`
- Author-only draft configuration or debug logs
- Generated installers such as `.dmg`, `.exe`, `.msi`, `.zip`

Installers should be uploaded to **GitHub Releases**, not committed into the source repository.
