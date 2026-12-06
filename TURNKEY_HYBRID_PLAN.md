# Turnkey hybrid wallet integration — implementation plan

## Status

Design-only branch. No production code, Supabase functions, secrets, wallet keys, or transactions have been changed.

Target Coinbase EOA (Base Mainnet, chain ID 8453):
`0x49730Bde4D92d24C7b25Fb03bcB47c6593605789`

Parent Turnkey organization:
`efca9736-cee8-46d6-a90d-a8e7c8338c9f`

## Required architecture

Use a dedicated Turnkey sub-organization for the wallet owner. The parent organization provisions the sub-org; the sub-org root user is controlled by the user's passkey. Do not create a fresh wallet as part of sub-org creation: the create-sub-organization request must omit the optional `parameters.wallet` object / use no wallet accounts. Import the existing Coinbase key only afterward through Turnkey's supported encrypted import flow, with the user present in their own browser.

After import, verify the derived Base EOA address against the target above. Stop on any mismatch. Do not retire or disconnect Coinbase Wallet until the address has been verified and the user has independently confirmed access.

## Hybrid signing model

1. **Human root authority:** one user-controlled passkey in the sub-org root quorum. Keep root credentials offline/secure and use them only for recovery and policy changes.
2. **Automation actor:** create a separate non-root user inside the sub-org, with a distinct API key generated for that actor. Never reuse the parent organization API private key as the routine signer.
3. **Policy before credential:** create and test explicit policies before issuing the automation credential. Default deny. Do not allow arbitrary signing, arbitrary contract calls, arbitrary destinations, token approvals, wallet exports, key exports, policy changes, authenticator changes, or root quorum changes.
4. **Narrow transaction scope:** initially permit only the minimum reviewed Morpho/Spark actions on Base Mainnet, with exact contract addresses, function selectors, token/asset constraints, and conservative per-transaction and daily limits. Any recipient, spender, contract, selector, asset, or limit not explicitly allowlisted must be denied.
5. **No automatic production activation:** use simulation/read-only checks first. Require a separate human approval to enable any transaction execution, token approval, deposit, withdrawal, or recurring automation.
6. **Monitoring and stop controls:** log activity IDs and outcomes (never secrets); alert on rejected requests, policy changes, unexpected addresses, and limit hits. Provide an immediate disable/rotation procedure for the automation API key.

## Credential handling

- Parent API key private material must never be committed to Git, served to browsers, or placed in frontend environment variables.
- Store credentials only in Supabase Edge Function secrets after the exact server-side implementation and permission scope are reviewed.
- Never transmit API private keys, Coinbase seed phrases, or wallet private keys through chat, logs, issue comments, browser local storage, or repository files.
- The public API key is not sufficient to authenticate requests; the corresponding private key signs Turnkey requests.
- The user's downloaded Turnkey JSON remains local until a backend function and exact secret names are finalized.

## Provisioning sequence

1. Implement a server-side provisioning endpoint with JWT authentication and strict owner authorization.
2. Use the parent API key only to create the sub-org and root user bootstrap request; no wallet object in the create request.
3. Have the browser create/pass the user's WebAuthn passkey attestation for the sub-org root user; don't substitute a parent-team User ID.
4. Return only non-secret sub-org metadata to the authenticated browser.
5. User completes the official Turnkey encrypted key-import flow from their browser. No seed phrase/private key is sent to the application server.
6. Verify the imported address and chain/account derivation against the expected EOA. Stop if mismatch.
7. Add a separate non-root automation user and policy set, only after a reviewed policy matrix is approved.
8. Test against a non-production/test wallet and read-only/simulation mode before any live signing.

## Current state and blockers

- Existing checker is a static HTML page and contains no Turnkey SDK integration.
- Existing Supabase Edge Functions are read-only or existing financial webhook logic; do not overwrite them.
- No Turnkey sub-org exists yet.
- No import bundle/session has been generated.
- No wallet has been imported.
- No automation user, policy, signer, token approval, or transaction executor exists.
- The exact Morpho/Spark contract methods and safe policy predicates must be independently verified against the deployed contracts and the user's intended actions before writing live transaction code.

## References

- Turnkey create-sub-organization API: https://docs.turnkey.com/api-reference/activities/create-sub-organization
- Turnkey non-custodial sub-organizations: https://docs.turnkey.com/embedded-wallets/sub-organizations-as-wallets
- Turnkey migration overview: https://www.turnkey.com/migration
- Turnkey user management / root quorum: https://www.turnkey.com/user-management
- Supabase Edge Function secrets: https://supabase.com/docs/guides/functions/secrets

## Explicit non-goals for this branch

- No new wallet generation.
- No automatic seed phrase or private-key handling by this app.
- No production signing or transaction submission.
- No token approvals, transfers, deposits, withdrawals, or DeFi position changes.
- No change to the existing main branch or deployed Supabase functions.
