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

## Security invariants
- Never ask the user to paste or upload a private key, seed phrase, recovery phrase, or API private key.
- Never commit credentials or secrets to this repository.
- Never put Turnkey API private keys in browser code or `NEXT_PUBLIC_*` variables.
- Never enable arbitrary signing, arbitrary calldata, unrestricted approvals, exports, root changes, or policy changes for the automation actor.
- No live transaction, approval, deposit, withdrawal, or recurring execution is authorized by this implementation work.
