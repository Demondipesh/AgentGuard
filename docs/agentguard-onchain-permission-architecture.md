# AgentGuard Phase 9.1: On-Chain Permission Enforcement Architecture

**Status:** Architecture reference — the development vault and management UI
have since been implemented, but no deployment has been confirmed and no vault
address is configured in the frontend.  
**Research checked:** 2026-11-27

The design recommendations below describe the intended security boundary and
future considerations; they are not all implemented. The current vault
supports owner authorization, session expiry/revocation, allowlisted ERC-20
transfers, per-token session limits, and session-bound transfers. Agent ID
ownership remains a separate read-only frontend check and is not consumed by
the vault as authorization. Local permission profiles and their policy
simulator remain **DEMO / OFF-CHAIN**. See the [README](../README.md) for
current application behavior and deployment status.

## Executive recommendation

Start with a **non-upgradeable, owner-controlled execution vault** on BNB Smart
Chain. A wallet owner explicitly deposits assets into the vault and grants an
executor a narrowly scoped policy. Every executor action must pass the vault's
on-chain checks; the owner retains a direct withdrawal and policy-revocation
path. For the first release, support only native BNB and allowlisted fungible
tokens through typed transfer methods. Deny arbitrary contract calls and token
approvals by default.

This is the smallest of the candidate designs that can make permission checks
unavoidable for assets actually placed under AgentGuard's control. It does not
and cannot stop an agent from spending assets held in another wallet or from
using another application. Make that custody boundary explicit in the product.
Consider a smart-account authorization module later if users require their
existing account itself to enforce all outgoing operations.

Agent ID ownership is an identity signal, **not** an authorization grant. The
owner must separately authorize a particular executor and policy. AgentGuard's
existing local permission profiles and policy evaluator are simulations, not
on-chain enforcement.

## Verified existing functionality vs. proposed functionality

### Verified from official documentation and repository integration

- The [official SPACE ID Agent ID guide](https://docs.space.id/agent-id.md)
  identifies BNB Smart Chain Mainnet (chain ID `56`) and registry
  `0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F`. It describes Agent IDs as
  handles represented by ERC-721 tokens and documents `ownerOfHandle`,
  `handleOf`, and standard ERC-721 `ownerOf`.
- The guide documents the token ID as `uint256(keccak256(bytes(handle)))` and
  describes Agent IDs as soulbound and permanent. The registry ABI published
  by [Sourcify](https://sourcify.dev/server/v2/contract/56/0x60b9262456de011f7d15a54cdd8c48baaa8b022f?fields=abi,metadata,creationMatch,runtimeMatch)
  reports exact creation and runtime matches. Its verified ABI includes
  `balanceOf`, `ownerOf`, `ownerOfHandle`, `handleOf`, and standard ERC-721
  interfaces; it contains no AgentGuard grant, permission, session, spending
  limit, or revocation interface.
- The current integration in [lib/agent-id.ts](../lib/agent-id.ts) uses chain
  ID `56`, that registry address, and only the
  `balanceOf(address)` ABI fragment. The
  [verification hook](../hooks/use-agent-id-verification.ts) checks whether
  the connected wallet has a nonzero token balance. That check detects
  ownership; it does not identify an executor, prove an agent-to-ID
  association, or authorize a transaction.
- The current permission profiles are browser-local, and the policy engine
  evaluates supplied values without tracking or enforcing spending on-chain;
  see [permission-profile.ts](../lib/permission-profile.ts) and
  [policy-engine.ts](../lib/policy-engine.ts). The
  [README](../README.md) also labels them demo-only.

The proposal below therefore treats SPACE ID as a read-only identity registry.
It does not assume or require changes to that contract.

## Architecture comparison

| Option | Enforcement and custody | Advantages | Main drawbacks | Recommendation |
|---|---|---|---|---|
| **Execution vault** | Assets are deposited into a contract; the vault checks every agent-initiated operation. | Small, explicit trust boundary; per-vault policy and spending state; direct owner escape hatch; no dependency on account-abstraction infrastructure. | Users must move assets into the vault; token and interaction support must be conservative. Does not govern assets outside it. | **Recommended MVP.** |
| **Smart account + authorization module** | A smart account owns assets and validates all operations through a policy module. | Can make policy enforcement the account's default execution path; supports richer account UX and potentially session keys. | More complex account lifecycle, module removal/upgrade and recovery risks; bundler/EntryPoint support on BNB must be independently verified. An owner escape path can bypass the module unless the account is deliberately designed to prevent that. | Possible later architecture; first verify the chosen account's BNB deployment and security model. |
| **Controlled transaction gateway** | A backend or relayer screens and submits transactions. | Familiar UX, centralized monitoring and batching. | Off-chain screening cannot prevent direct wallet transactions. Custodial signing adds key, availability and operator risks. A relayer is not enforcement unless the destination contract itself checks policy. | Transport/monitoring only; **not** a standalone permission boundary. |

BNB Smart Chain is EVM-based, and the existing app already reads its registry
using viem/wagmi. This establishes compatibility for the current read, not
deployment, audit, gas, or account-abstraction compatibility of proposed
contracts. Do not assume ERC-4337 infrastructure is available for the selected
account implementation until EntryPoint, bundler, paymaster (if any), and
wallet support on BNB are verified.

## Proposed contract components

### 1. `AgentGuardVault` — policy and asset boundary

Deploy one non-upgradeable vault per owner initially (a factory can be added
only if it materially improves deployment UX). The vault stores its immutable
owner and the immutable Agent ID registry address. It holds deposited BNB and
supported fungible tokens. There is no generic `call`, `delegatecall`, fallback
execution, or user-supplied target/calldata path.

Expose narrowly typed operations, for example:

- Owner-only deposit-independent policy creation, update, and revocation.
- Agent/executor-only
  `transferToken(token, recipient, amount, expectedSessionId)` and, if
  deliberately supported, a bounded native-BNB transfer. The contract must
  reject a transfer whose expected session ID is not the current session ID,
  so a transaction queued before revocation cannot become valid again after
  reauthorization.
- Owner-only direct withdrawal to an owner-selected address, independent of
  an agent policy.
- Owner-only emergency pause. Pausing must not prevent the owner's recovery
  withdrawal.

These are proposed behaviors, not existing contract functions.

### 2. Agent ID ownership check

At policy activation and on each agent execution, verify the current registry
owner for the policy's Agent ID. The official guide documents deriving the ERC-
721 token ID from the normalized handle and reading `ownerOf(tokenId)`, or
resolving the handle with `ownerOfHandle(handle)`. A compact policy can store
the derived token ID and use the documented `ownerOf(uint256)` view; handle
normalization and the derivation must match the official guide exactly.

Treat a zero owner, missing token/reverting lookup, or RPC-independent
on-chain check failure as denial. Never accept a client-side ownership result
as execution authority. Re-checking the live owner means a future ownership
change invalidates the grant automatically, even though the official guide
currently describes the IDs as soulbound. Do not add a registry setter that
lets an operator substitute a different contract.

### 3. Policy data

For each active policy, store at minimum:

- Agent ID token ID and expected current owner.
- Authorized executor address (or a small, explicit set of executor keys).
- Enabled action flags; default all to false.
- Allowed token addresses and, if required, allowed recipient addresses.
- Per-transaction maximum and cumulative spending cap(s).
- Creation time, expiry time, revocation state/version, and replay nonce.

Keep the policy scoped to a vault and chain. Do not interpret the existing
demo's decimal spending-limit string as an on-chain token amount or USD value
without a product decision defining units and conversion rules.

## Owner authorization and transaction flow

1. **Connect and verify.** The app reads the Agent ID on BNB Chain for display.
   The user selects an ID and a wallet to act as the vault owner. The contract,
   not the browser, is authoritative for ownership.
2. **Fund deliberately.** The owner deploys/initializes the vault and deposits
   only the assets intended for agent access. Depositing is a separate,
   explicit transaction with the destination and amount shown.
3. **Grant explicitly.** The current Agent ID owner, who must also control the
   vault, submits a policy transaction binding the Agent ID, vault, executor,
   asset/recipient scope, action flags, limit, and expiry. This is the MVP
   authorization: an on-chain owner transaction, not a balance check or a
   signature silently inferred from identity ownership.
4. **Submit an action.** The executor calls a typed vault method. The vault
   checks caller authorization, policy status, current Agent ID owner,
   timestamp, token/recipient allowlists, action flag, per-transaction cap,
   cumulative cap, and nonce/operation replay protection.
5. **Account before effects.** The vault records the spending and consumes the
   operation nonce before transferring. A failed transfer reverts the entire
   transaction, including the accounting update.
6. **Revoke or exit.** The owner can revoke the policy or pause execution
   directly. The owner can withdraw supported assets without agent approval.
   Revocation takes effect once its transaction is included; it cannot cancel
   an already executed transaction.

An optional later UX may accept an EIP-712 typed-data grant and have a
permissionless relayer submit it. Bind the signature to chain ID, verifying
vault, owner, Agent ID, executor, complete policy hash, expiry and a
single-use nonce. Verify contract-wallet owners using ERC-1271 where supported.
An EIP-712 signature alone does not provide replay protection; the contract
must consume the nonce and reject expired or cross-chain/cross-vault
signatures. See [EIP-712](https://eips.ethereum.org/EIPS/eip-712) and
[ERC-1271](https://eips.ethereum.org/EIPS/eip-1271).

## Transfers, approvals, and spending limits

### Token transfers

For the first version, permit only allowlisted ERC-20 tokens and validate
`amount > 0`, `amount <= perTxLimit`, allowed recipient, and policy action flag
inside the vault. The vault—not an off-chain gateway—executes the transfer.
Consider BNB support separately with an explicit bounded native transfer.
Initially reject fee-on-transfer, rebasing, callback-heavy, or otherwise
non-standard tokens unless their semantics are specifically supported and
tested. Use audited safe-transfer handling and reentrancy protection.

### Token approvals

**Default to no approvals and no arbitrary contract-interaction permission.**
An ERC-20 allowance can remain spendable after the AgentGuard session expires;
an expiry in AgentGuard does not expire an allowance already granted to a
spender.

If a later swap use case requires approval, do not expose generic `approve`.
Use an audited, allowlisted adapter and known router selector, approve only the
exact amount immediately before the atomic operation, constrain recipient,
input, minimum output and deadline, then reset allowance to zero in the same
transaction (including handling tokens that require zero-before-nonzero).
Revert the entire operation if allowance cleanup fails. Never grant unlimited
allowance. This is a separate, higher-risk milestone.

### Cumulative spending

Use integer token base units on-chain. For MVP, make caps **per token**, not an
ambiguous portfolio-wide decimal or USD amount. Track spending by
`(policy, token, window)` and optionally a per-transaction maximum. Before
execution, enforce:

`spentInWindow + requestedAmount <= windowLimit`

with checked arithmetic, then increase `spentInWindow` before the external
token transfer. Define the window precisely (for example, fixed UTC-day
windows based on `block.timestamp`) and define whether expiry resets or
revocation permanently disables the policy. A rolling window is more complex
and should not be implied by a calendar-window implementation.

If product requirements demand a shared USD cap across tokens, add a
separately reviewed oracle design: trusted feed allowlist, decimals, freshness,
round validity, outage behavior and price-manipulation protection. Until then,
do not claim a cross-token USD limit. Each token's raw-unit cap should be
displayed with its verified decimals and symbol, with explicit warning that
token value can fluctuate.

## Session expiry, revocation, and replay protection

- Store an absolute `expiresAt`; reject when `block.timestamp >= expiresAt`.
  Expiry is enforced by every execution, not by a frontend timer.
- Owner revocation sets a persistent revoked flag and increments a policy
  version/nonce. Policy edits should also invalidate outstanding signed grants
  and queued operations.
- Bind any signed execution request to chain ID, vault, policy ID/version,
  executor, token, recipient, amount, operation nonce and deadline. Consume
  the nonce before external calls. Reject duplicate nonces and stale versions.
- Verify current Agent ID ownership on every execution and fail closed if the
  registry lookup fails.
- A pause or revocation prevents future calls; it cannot reverse a confirmed
  transfer or reliably invalidate a third-party allowance already granted.

## Preventing bypass and preserving owner control

Enforcement applies only to assets in the vault. An agent holding a separate
EOA key can still spend assets sent directly to that EOA, use another protocol,
or submit a direct transaction from its own wallet. A gateway cannot prevent
this. Product UX should state that AgentGuard limits vault-mediated actions,
not the agent's entire on-chain activity.

For covered assets, do not expose an alternate agent execution route, generic
call primitive, upgrade key, or operator withdrawal. The owner remains the
asset controller through direct withdrawals, deposit choice, policy updates,
and revocation. Keep emergency recovery owner-only; do not make a relayer,
AgentGuard service, or Agent ID registry operator a custodian or recovery
authority. If the owner key is lost or compromised, recovery is a separate
wallet-level problem and must be designed explicitly rather than assumed.

## Security risks and mitigations

| Risk | Mitigation |
|---|---|
| Agent ID ownership mistaken for consent | Require explicit owner policy grant; bind grant to executor and vault; verify live registry owner on-chain. |
| Arbitrary call or malicious adapter drains assets | Deny generic calls and `delegatecall`; allow only typed operations in MVP; later adapters are narrow, reviewed, and constrained. |
| Executor bypasses controls using its own wallet | Keep managed assets in the vault; document the enforcement boundary. A vault cannot police assets outside it. |
| Reentrancy or malicious token behavior | Checks-effects-interactions, reentrancy guard, token allowlist, safe transfer handling, and adversarial token tests. |
| Unlimited/stale approvals | No approvals by default; exact temporary allowances only in atomic adapter flows; clear allowance and revert on cleanup failure. |
| Spend cap reset or rounding bypass | Use raw integer units, per-token independent counters, explicit windows and boundary tests, checked arithmetic, and state updates before transfer. |
| Replay or cross-chain/cross-contract signatures | EIP-712 domain separation plus chain/vault/policy binding, deadline, consumed nonce and policy version; ERC-1271 validation for contract owners. |
| Stale or spoofed identity data | Read the fixed registry from the contract on every execution; fail closed on missing ID or failed call; never trust API/frontend data for authorization. |
| Owner cannot recover assets | Owner-only withdrawal remains independent of executor permissions; test recovery under pause/revocation and token failure cases. |
| Upgrade/admin compromise | MVP contracts should be non-upgradeable and have no privileged asset-moving administrator. If upgrades are later required, treat them as a new threat model with explicit delay, disclosure and owner exit. |

Arbitrary smart-contract interactions are especially dangerous because a
successful call may transfer assets, create persistent approvals, invoke
callbacks, reenter the vault, or change protocol state in ways a generic
permission evaluator cannot inspect. Checking only target address or calldata
selector is not enough to prove the effects are safe.

## Development milestones

1. **Specify policy semantics:** define what “agent” means (executor key,
   smart account, or relayed signer), how it is bound to an Agent ID, token
   allowlist/recipient policy, exact window rules, and owner recovery UX.
2. **Threat model and contract design:** finalize custody boundary, owner
   control, policy state transitions, typed calls, nonce model, and supported
   token behavior. Confirm deployment and source-verification procedures for
   BNB testnet/mainnet.
3. **Vault MVP:** implement isolated vaults with explicit deposit/withdraw,
   current Agent ID ownership check, typed token transfer, per-token caps,
   expiry, revocation, pause, and events. Keep approvals and arbitrary calls
   disabled.
4. **Independent validation:** complete unit, invariant, fuzz and static
   analysis; commission an independent smart-contract security review; fix
   findings before testnet exposure.
5. **Testnet integration:** connect the Next.js UI to deploy/grant/revoke/
   execute flows, show exact typed transaction details, handle failed RPC or
   registry reads as errors, and test with testnet tokens.
6. **Optional integrations:** separately assess ERC-1271 grant signatures,
   relayers, smart-account modules, and narrowly scoped swap adapters. Each
   adds independent trust and attack surface.
7. **Mainnet readiness:** only after audit, testnet exercises, reproducible
   builds, verified source, monitoring/incident process, and explicit user
   review of asset custody and recovery assumptions. This proposal authorizes
   no deployment.

## Test strategy

- **Unit tests:** owner-only policy operations; allow/deny flags; recipient and
  token allowlists; exact cap boundary (`limit`, `limit + 1`); cumulative
  same-window spending; new-window behavior; expiry boundary; revoked,
  restricted, paused and invalid policies; current owner mismatch; nonexistent
  Agent ID; registry revert; owner withdrawal and pause recovery.
- **Adversarial token tests:** false-returning, reverting, fee-on-transfer,
  reentrant, rebasing and approval-reset edge cases. Unsupported behaviors
  must be rejected or handled as specified.
- **Signature/replay tests (if implemented):** EOA and ERC-1271 owner; wrong
  chain/vault/policy/executor; expired grant; duplicate nonce; stale policy
  version; malformed signature; revocation after signature.
- **Fuzz/property tests:** arbitrary amounts, decimals, operation order,
  multiple executors, policy edits, boundary timestamps and token addresses.
  Assert no executor action exceeds policy and no rejected action changes
  balances, allowance or spending state.
- **Invariant tests:** executor cannot withdraw; only the owner withdraws;
  cumulative spending never exceeds cap; revoked/expired policies never
  execute; all agent transfers pass the same checks; the owner can recover
  assets even when agent execution is paused or revoked.
- **Integration/fork tests:** read the exact BNB Chain 56 registry and verify
  known live ID behavior at a pinned block; test registry ownership and
  executor mismatch. Use a fork or a testnet deployment for realistic token
  and gas behavior; do not treat mocks as proof of production registry
  behavior.
- **Operational checks:** compile with pinned compiler/dependencies, run
  static analyzers, inspect storage and external-call surfaces, reproduce
  verified bytecode, and review emitted events/indexing and RPC failure
  handling.

## References

- [SPACE ID Agent ID official guide](https://docs.space.id/agent-id.md)
- [Sourcify verified BNB Chain registry ABI and match status](https://sourcify.dev/server/v2/contract/56/0x60b9262456de011f7d15a54cdd8c48baaa8b022f?fields=abi,metadata,creationMatch,runtimeMatch)
- [EIP-712: Typed structured data hashing and signing](https://eips.ethereum.org/EIPS/eip-712)
- [ERC-1271: Contract signature validation](https://eips.ethereum.org/EIPS/eip-1271)
- [ERC-4337: Account abstraction using alt mempool](https://eips.ethereum.org/EIPS/eip-4337)
