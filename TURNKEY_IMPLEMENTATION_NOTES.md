# Turnkey implementation notes — verified API flow

## Scope and safety
This branch remains isolated from `main`. This file records verified integration requirements; it does not provision resources, import a key, create a signer, deploy code, or submit transactions.

Target EOA: `0x49730Bde4D92d24C7b25Fb03bcB47c6593605789`  
Network: Base Mainnet (chain ID 8453)  
Parent organization: `efca9736-cee8-46d6-a90d-a8e7c8338c9f`

## Verified import requirements
Turnkey's current migration guide specifies this sequence for a user-controlled (non-custodial) import:

1. The user's sub-organization must exist before import.
2. The user must be present in their browser for the import; it is one import per key and cannot be performed on their behalf.
3. The import iframe at `import.turnkey.com` handles the secret-entry and encryption flow. The raw key must never pass through our application server, logs, local storage, GitHub, or ChatGPT.
4. For a raw Ethereum-compatible private key, use `CURVE_SECP256K1` and `ADDRESS_FORMAT_ETHEREUM`.
5. Verify the returned imported address exactly matches the target EOA before any existing wallet is retired or any transaction feature is enabled.

Official flow: https://docs.turnkey.com/reference/migration-guide

## Exact raw-private-key import activities
The current API has two distinct activities:

- `ACTIVITY_TYPE_INIT_IMPORT_PRIVATE_KEY` with the target sub-org's `organizationId` and the importing user's `userId`. It returns a one-time `importBundle`.
- The browser/iframe securely encrypts the key against that bundle. The resulting ciphertext is submitted using `ACTIVITY_TYPE_IMPORT_PRIVATE_KEY`, with `userId`, `privateKeyName`, `encryptedBundle`, `curve: CURVE_SECP256K1`, and `addressFormats: [ADDRESS_FORMAT_ETHEREUM]`.

Official references:
- https://docs.turnkey.com/api-reference/activities/init-import-private-key
- https://docs.turnkey.com/api-reference/activities/import-private-key
- https://github.com/tkhq/sdk/blob/main/packages/iframe-stamper/src/index.ts

## Important architecture decision — do not use the wrong bootstrap pattern
Turnkey's migration guide also documents a server-side batch-migration pattern where the parent API key is registered as a root user's API key in the new sub-org. That pattern is not the intended user-controlled passkey-root design here: a root-quorum credential can bypass policy restrictions.

For this project, do not copy that batch-migration example into production. The implementation must use a supported passkey-first sub-org onboarding flow and verify the root user's authenticator/quorum before importing the key. The parent API key may only perform the narrowly scoped parent-org provisioning operation from a trusted backend; it must not become the routine signer or an automation credential in the wallet sub-org.

The documented `create_sub_organization` V8 request supports root-user authenticators with WebAuthn attestation. The browser-side attestation/challenge lifecycle and exact SDK method signatures still need to be wired against the current Turnkey SDK before any provisioning code is written. Do not substitute the parent Team User ID for the new sub-org root user's ID.

Official reference: https://docs.turnkey.com/api-reference/activities/create-sub-organization

## Hybrid policy model
Turnkey's current policy-engine overview describes default-deny evaluation and transaction-level EVM conditions, including destination and contract-function constraints. Policies should be tested before issuing any automation credential.

The eventual automation actor must be a separate non-root user. Do not issue it credentials until the policy matrix has been reviewed and tested. Root quorum remains human-controlled and reserved for recovery/policy administration.

Policy engine overview: https://www.turnkey.com/policy-engine

## Next engineering gates
- [ ] Select and implement the supported passkey-first onboarding method (React Wallet Kit or the documented lower-level WebAuthn flow) in a separate app surface; do not modify the existing read-only checker.
- [ ] Add a trusted server-side provisioning endpoint with verified owner authentication and strict request validation.
- [ ] Store the parent API key only as server-side secrets after the endpoint and exact secret names are finalized.
- [ ] Create the sub-org only after the user explicitly approves that live provisioning action.
- [ ] Complete the encrypted import in the user's browser only after the sub-org/root authenticator is verified.
- [ ] Compare imported address byte-for-byte (case-insensitive EVM comparison) with the target address and stop on mismatch.
- [ ] Review exact Morpho/Spark Base contract addresses, selectors, assets, spend limits, and policy predicates before creating any automation user.
- [ ] Test with a separate test wallet and read-only/simulation first. No live signing or recurring automation until separately approved.


## Current SDK verification (December 2026)
The official Turnkey SDK source confirms that the browser passkey helper is exported as `getWebAuthnAttestation` from `@turnkey/http`. It accepts standard WebAuthn `CredentialCreationOptions` and returns Turnkey's normalized attestation fields. Turnkey's own SDK example generates a cryptographically random challenge and authenticator user ID, then supplies an RP ID, RP name, ES256 credential parameters, and resident-key settings.

References:
- https://github.com/tkhq/sdk/blob/main/packages/http/src/webauthn.ts
- https://github.com/tkhq/sdk/blob/main/examples/authentication/with-wallet-stamper/src/lib/turnkey.ts
- https://docs-six-beta.vercel.app/embedded-wallets/sub-organizations-as-wallets

The V8 create-sub-organization API requires a rootUsers array, including authenticator attestation, and allows the wallet object to be omitted. Therefore the correct intended request creates a passkey-rooted sub-org without creating a replacement wallet. The initial create-sub-org activity still must be stamped by a parent-organization API credential on a trusted server.

## Why no runnable passkey page or Edge Function is committed yet
A WebAuthn attestation is cryptographically bound to the website's relying-party ID (RP ID) and origin. We must select the exact production app origin/RP ID and ensure it is supported/configured in Turnkey before generating a passkey. The current repository's existing page is a read-only checker, not an authenticated application; adding a passkey button to it without a real, owner-authenticated provisioning endpoint would produce an attestation that cannot safely complete onboarding.

The backend also needs an authenticated owner identity and a server-only parent API private key. The user has not supplied a verified app origin/RP ID or configured the private key in a server-side secret store. The private key must not be sent in chat or committed to GitHub. No credentials are requested by this file.

**Required before coding the live onboarding surface:**
1. Confirm the production origin and RP ID to bind the passkey to.
2. Establish how the owner is authenticated to the provisioning endpoint (existing Supabase Auth identity or a separately designed secure owner-auth mechanism). Do not treat a public page or an unverified request as owner authorization.
3. Only after the endpoint is implemented and reviewed, add the parent Turnkey API key as a server-side secret with an exact documented secret name.
4. Build the browser passkey ceremony and backend request against the same RP ID; return only sub-org metadata.
5. Test the full flow in a non-production Turnkey organization before using the real parent organization.

These are hard prerequisites, not optional polish. A static mock button or frontend-only implementation would falsely imply that a sub-org can be created and would not securely preserve your passkey-root authority.

## Security invariants
- Never ask the user to paste or upload a private key, seed phrase, recovery phrase, or API private key.
- Never commit credentials or secrets to this repository.
- Never put Turnkey API private keys in browser code or `NEXT_PUBLIC_*` variables.
- Never enable arbitrary signing, arbitrary calldata, unrestricted approvals, exports, root changes, or policy changes for the automation actor.
- No live transaction, approval, deposit, withdrawal, or recurring execution is authorized by this implementation work.


## Owner sign-in surface added (December 6, 2026)
A separate static page now exists at `turnkey-setup/index.html` on the isolated feature branch. It uses the Supabase project's public publishable key and pinned `@supabase/supabase-js@2.95.0` browser client to request email OTP sign-in with `shouldCreateUser: false`, then calls `auth.getUser()` to display the verified account UUID. The page does not create Turnkey resources, invoke provisioning, request wallet access, or handle private keys.

Configured browser origin and WebAuthn RP ID:
- Production GitHub Pages origin: `https://msalmon2022.github.io`
- RP ID: `msalmon2022.github.io`
- Page path after publication: `/base-account-connect-check/turnkey-setup/`

Before this page can be used:
1. The draft feature branch must be reviewed and deliberately merged/published; it is not live on GitHub Pages while it remains an unmerged draft PR.
2. Add the exact page URL to Supabase Auth's allowed redirect URLs and confirm email OTP is enabled and SMTP delivery works.
3. Owner must sign in and verify the displayed Supabase Auth user UUID. The backend must enforce that exact UUID using a server-only allowlist (for example `TURNKEY_OWNER_USER_ID`); email text supplied by the browser is never an authorization factor.
4. Keep the provisioning Edge Function JWT verification enabled. It must independently validate the caller's user token and compare the verified `sub`/user ID to the owner allowlist before it can call Turnkey.
5. Implement and test the Turnkey API request/attestation lifecycle before adding a live create-sub-org button. Do not configure Turnkey secrets or create the sub-org until the endpoint is reviewed and the user explicitly authorizes that creation.

Supabase docs used for the auth boundary:
- https://supabase.com/docs/guides/functions/auth-headers
- https://supabase.com/docs/guides/functions/auth-legacy-jwt

The Supabase Edge Functions JWT platform check accepts a valid Supabase user JWT in `Authorization: Bearer ...`; a publishable key belongs in `apikey`, not in the bearer header. The function must keep `verify_jwt: true`. The function handler should also call Auth `getUser(token)` and compare the verified user ID against the server-side owner allowlist as defense in depth.
