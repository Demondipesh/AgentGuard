# AgentGuard V2 Mainnet Architecture Specification

**Status:** Agreed target architecture. A V2 Solidity source implementation
and local Hardhat tests now exist, but V2 is not deployed, Mainnet-fork tested,
independently audited, or approved for real funds. This specification is not
approval to use real funds.
**Version date:** 2026-12-04

This document defines the intended V2 design, not current V1 behavior. V1
remains a separate BNB Smart Chain Testnet project; this specification does
not modify V1 code or documentation. See [the current V1 architecture](docs/ARCHITECTURE.md)
for the repository's existing implementation.

Labels used below:

- **Agreed decision** — an accepted V2 architecture requirement.
- **Proposed implementation detail** — a suggested way to implement a
  decision; it is not represented as implemented or independently approved.
- **Unresolved** — a decision or operational detail still requiring closure.

## 1. Product objectives

### Agreed decisions

AgentGuard V2 will provide an owner-controlled execution vault on BNB Smart
Chain Mainnet (chain ID `56`). An agent may execute only narrowly scoped ERC-20
transfers when it has a current Agent ID, an active unexpired session, and
approval under the vault's token, spending, and recipient policies.

The official SPACE ID Agent ID registry is
`0x60b9262456de011f7d15a54cdd8c48baaa8b022f`. Any valid Agent ID qualifies;
there is no requirement for a particular `.ai` name or token ID. Agent ID
eligibility is an execution prerequisite, not spending authorization.

The vault is owned by a Safe Smart Account with a default 2-of-3 multisig
configuration. The Safe controls all privileged configuration, authorization,
revocation, and recovery operations. AgentGuard will not implement its own
multisig.

### Scope boundaries

The vault does not provide a price oracle, USD valuation, cross-token
aggregate spending calculation, arbitrary contract execution, agent token
approvals, or unrestricted native BNB transfers. It cannot govern an agent's
assets outside the vault or the Safe's separate assets.

This is a target specification. Source implementation and local tests do not
establish Mainnet deployment, Safe configuration, audit, or release readiness.

## 2. Architecture and components

### Target component model

```mermaid
flowchart LR
  Safe["Safe Smart Account<br/>Vault owner · default 2-of-3"]
  Agent["Authorized agent address"]
  Vault["AgentGuard V2 vault<br/>BNB Smart Chain Mainnet · 56"]
  Registry["SPACE ID Agent ID registry<br/>0x60b9262456de011f7d15a54cdd8c48baaa8b022f"]
  Token["Safe-approved conventional ERC-20"]
  UI["AgentGuard client<br/>Untrusted display and preflight"]
  Monitor["Optional off-chain monitoring"]

  Safe -->|"Safe-executed policy and recovery"| Vault
  Agent -->|"restricted ERC-20 transfer"| Vault
  Vault -->|"balanceOf(agent) checks"| Registry
  Vault -->|"SafeERC20 transfer after checks"| Token
  UI -.->|"display and advisory preflight"| Vault
  Monitor -.->|"alerts only; no enforcement authority"| Vault
```

### Components

- **Safe owner:** the Safe contract address is the vault owner. Safe owners and
  threshold are managed through Safe's own security mechanisms.
- **AgentGuard vault:** on-chain enforcement for authorization, session
  validity, Agent ID checks, token allowlists, recipient allowlists, per-token
  session limits, transfers, and Safe-only recovery.
- **SPACE ID registry:** read directly by the vault on chain 56 to determine
  whether the exact authorized agent address currently has at least one valid
  Agent ID.
- **Agent:** the exact address stored as authorized agent. It has no policy
  administration or recovery permissions.
- **ERC-20 tokens:** assets the Safe explicitly approves for vault-mediated
  transfers.
- **Frontend and monitoring:** presentation, transaction preparation, and
  alerts only. Neither can replace Solidity checks.

## 3. Trust boundaries

1. **Solidity vault:** authoritative for whether an agent transfer may occur.
2. **Safe:** trusted administrator for all owner-only actions. Control depends
   on Safe signer security and the Safe's own threshold and recovery
   mechanisms.
3. **Agent address:** treated as potentially compromised. Its authority is
   bounded by current Agent ID eligibility, session status, expiry, token
   allowlisting, recipient approval, and spending limits.
4. **Agent ID registry:** an external dependency. Its address, code, ABI, and
   `balanceOf` semantics must be verified before deployment. Registry failure
   must fail closed for agent authorization and execution.
5. **Tokens:** owner-approved contracts may still be malicious, upgraded, or
   incompatible. Allowlisting is not a safety certification.
6. **Client, RPC, and monitor:** untrusted for authorization. A manipulated
   client or stale monitor must not bypass contract checks.

The vault does not secure assets held directly by the Safe, agent, or other
contracts. It cannot guarantee token value, liquidity, or recipient receipt of
the requested amount.

## 4. Agent ID authorization and invalidation

### Agreed authorization rule

- Use BNB Smart Chain Mainnet, chain ID `56`, and registry
  `0x60b9262456de011f7d15a54cdd8c48baaa8b022f`.
- Any valid Agent ID qualifies. No particular `.ai` name or token ID is
  required.
- During authorization, the contract checks
  `balanceOf(exactAuthorizedAgentAddress) > 0`.
- Every agent transfer independently checks the current
  `balanceOf(exactAuthorizedAgentAddress) > 0` before transferring tokens.
- A zero balance or registry failure blocks authorization or execution, as
  applicable. Agent ID ownership alone never authorizes spending; Safe
  authorization is also required.

### Agreed loss and invalidation policy

- Anyone may call the permissionless `invalidateAgentSession()` operation.
- The operation reads the current authorized agent's balance directly from
  the registry and may invalidate only when that balance is zero.
- Once recorded, invalidation permanently invalidates the existing session.
  Regaining an Agent ID never restores it automatically.
- Only the Safe may authorize a replacement session. That authorization must
  recheck Agent ID eligibility and create a fresh session ID and expiry within
  the 90-day maximum.
- An invalidation operation must not revert after it has successfully
  recorded invalidation; a subsequent revert would roll back the state change.
- Registry call failure is not proof of a zero balance. It blocks the
  operation without being treated as confirmed identity loss.

These are agreed architecture decisions and are implemented in the V2 source.
The contract rejects invalidation if there is no active session, if the
registry call fails, or if the agent still has an Agent ID. On successful
invalidation it advances the session generation, clears the active agent and
expiry, and emits the invalidation event without making any further external
call. Repeated invalidation is rejected. Registry failure never counts as
confirmed identity loss.

### Unavoidable historical-loss limitation

An external registry ownership change does not automatically notify the
vault. If Agent ID ownership is lost and then restored before
`invalidateAgentSession()` records invalidation, `balanceOf()` reports only
the current positive balance and cannot prove that the historical loss
occurred. Therefore balance checks alone cannot detect every loss-and-regain
interval, and the old session may not have been invalidated in that case.
Monitoring may help someone trigger invalidation promptly, but monitoring is
not an on-chain security guarantee. This limitation must not be described as
automatic historical loss detection.

## 5. Safe ownership and custody

### Agreed decisions

- The Safe Smart Account is the vault owner.
- The default Safe configuration is 2-of-3.
- All privileged configuration, agent authorization, revocation, and ERC-20
  recovery require Safe execution.
- Safe owners and threshold are managed through Safe's own security
  mechanisms. AgentGuard contains no custom multisig.

The V2 constructor requires a contract exposing Safe-compatible owner and
threshold getters. This alone does not prove that the address is an authentic
Safe or configured 2-of-3; deployment verification must confirm both.

The Safe contract address, rather than an individual signer EOA, is the
owner identity recognized by the vault. Signer EOAs do not individually gain
vault-owner authority. The V2 client and operational workflow must use Safe
transaction execution; a standard single-wallet transaction is not an
equivalent owner action.

The Safe has privileged custody powers: it may change policy, revoke agents,
and recover vault ERC-20s outside the agent's spending limits. Loss of Safe
access or inability to meet its threshold can result in loss of vault control
and inaccessible assets. No AgentGuard backdoor or independent recovery
administrator is assumed.

**Unresolved:** Safe address, signer identities and independence, Safe
deployment, enabled modules/guards, and the supported Safe transaction
interface. The 2-of-3 threshold is a default, not evidence that a Safe has
been configured.

## 6. Session lifecycle

### Authorization

1. The Safe chooses the exact agent address and expiry.
2. The contract checks `balanceOf(agent) > 0` directly against the specified
   registry and verifies that the expiry is in the future and no more than
   90 days from the current block timestamp.
3. Successful authorization creates a new session with a fresh,
   monotonically increasing session ID.

### Execution, expiry, and invalidation

- Every transfer supplies the expected session ID and checks it against the
  current session.
- A transfer is valid only while the session is active, the ID matches,
  `block.timestamp < expiry`, and the current Agent ID check succeeds.
- Agent ID invalidation and Safe revocation permanently invalidate the old
  session. Regaining an Agent ID does not restore it.
- Anyone may record zero-balance invalidation through
  `invalidateAgentSession()`. Only the Safe may authorize a fresh session.
- The maximum session duration is 90 days and must be enforced in Solidity,
  not only in the frontend.
- Session expiry is fixed when authorization occurs. Changing expiry requires
  Safe revocation followed by fresh authorization, including a new Agent ID
  check, session ID, and expiry.

Reauthorization starts a fresh per-session spending scope. Previous session
spending and session-specific permissions do not silently carry forward.
Vault-level token, recipient, and limit settings are distinct from a session.
The current implementation keeps those Safe-controlled settings in force
across reauthorization; only spending usage is session-scoped. The Safe
workflow must review those global settings before authorizing a new session.
This is an implementation assumption, not an on-chain reapproval gate, and
must be confirmed before release.

The current implementation uses a monotonically increasing session generation
for authorization and invalidation. Checked arithmetic makes counter overflow
fail before any session state changes. Revocation makes the current session
inactive; the next authorization receives a new generation.

## 7. Spending and recipient policy

### Spending limits — agreed decisions

- Limits are cumulative per ERC-20 token and per session.
- Agent session spending records the measured reduction in the vault's token
  balance for each successful transfer. A transfer reverts if that debit would
  exceed the remaining session limit or if the recipient receives less than the
  requested amount.
- Values use raw ERC-20 base units. Limits are not USD-denominated and are
  not aggregated across tokens.
- V2 initially has no price oracle or cross-token aggregate calculation.
- Changing a spending limit during a session must not reset or erase usage
  already recorded in that session.
- Reauthorization creates a fresh session accounting scope.
- Transaction amounts must not use JavaScript floating-point arithmetic.
  Client-side parsing and formatting must preserve exact integer precision;
  on-chain values remain integer raw units.

The Safe controls limits. The exact policy for how Safe-approved token and
limit settings are reviewed when creating a fresh session must be specified
without silently restoring prior session permissions.

### Recipient allowlist — agreed decisions

- The vault has an on-chain recipient allowlist controlled only by the Safe.
- An agent transfer may go only to a currently approved recipient.
- Reject the zero address, the vault address, and invalid recipient addresses.
- Removing a recipient blocks future transfers to that address immediately.
- Recipient eligibility is checked by the vault for every transfer; frontend
  validation is advisory.

The recipient allowlist starts empty in the current implementation, so the
Safe must explicitly add a recipient before any agent transfer can use it.
Safe UX for recipient changes remains to be specified.

## 8. Token compatibility

### Agreed decisions

- Only conventional ERC-20 tokens explicitly approved by the Safe may be used
  for agent transfers.
- Fee-on-transfer, rebasing, reflection, and tokens with incompatible
  nonstandard transfer behavior are unsupported.
- Use OpenZeppelin `SafeERC20` for ERC-20 calls and `ReentrancyGuard` around
  external token transfers.
- Removing a token from the allowlist immediately blocks future agent
  transfers using it.
- Agents cannot add or remove tokens, configure token limits, approve token
  spenders, or call arbitrary contracts.
- The vault has no unrestricted native BNB transfer operation.

Contract code cannot universally guarantee the behavior or safety of every
token. SafeERC20 handles common ERC-20 return-value conventions; it does not
make a malicious token safe or guarantee that a recipient receives the
nominal amount. The Safe must approve only reviewed tokens, and unsupported
behavior must fail closed where detectable.

The vault has no native BNB receive or recovery operation. BNB forcibly sent
to the contract may be unrecoverable; it cannot be transferred through the
agent execution path.

**Unresolved:** the concrete approved token list and review process for
upgradeable, pausable, blacklistable, callback-capable, or otherwise unusual
tokens not explicitly covered above.

## 9. Recovery and emergency behavior

- ERC-20 recovery is a privileged Safe-controlled vault operation.
- Recovery bypasses agent session spending limits, but requires Safe
  authorization and the vault's on-chain owner check.
- Agents have no recovery privileges.
- Safe revocation blocks the agent session. Token disabling and recipient
  removal take effect immediately for future transfers; spending-limit changes
  do not reset current-session usage.
- Agent ID invalidation blocks the old session permanently once the
  permissionless invalidation is recorded. Reauthorization requires a new
  Safe action, a valid Agent ID balance, a fresh session ID, and a new expiry
  within 90 days.
- Registry failure blocks agent authorization and execution but must not
  prevent Safe revocation or recovery.

The Safe is a privileged custodian of assets in the vault, not merely a
configuration interface. Recovery destinations must be independently
verified. If Safe access or threshold is lost, AgentGuard provides no bypass;
vault control may be lost.

**Unresolved:** incident contacts, recovery address policy, operational
response targets, and handling of a recovery request when a token itself is
malicious or nonfunctional.

## 10. Threat model

### Threats in scope

- A compromised agent attempting unauthorized recipients, tokens, amounts,
  or stale-session replays.
- Agent ID eligibility becoming zero; session revocation and regain after
  recorded invalidation.
- Registry outage or revert.
- Malicious, incompatible, or unexpectedly upgraded tokens.
- A compromised or misleading frontend, RPC provider, or monitoring service.
- Loss or compromise of Safe signer keys or Safe threshold availability.
- Wrong-chain, wrong-registry, wrong-Safe, wrong-parameter, or wrong-bytecode
  deployment.

### Security assumptions and limitations

- The official registry address and behavior are verified and trusted.
- Safe signer and threshold security are maintained through Safe's own
  controls.
- Solidity enforcement, not the client or monitor, is authoritative.
- The vault restricts only transfers made through it; it does not constrain
  agent actions using assets outside the vault.
- A non-upgradeable initial deployment avoids an upgrade administrator but
  cannot be patched in place. A material defect may require Safe recovery
  where possible and a new deployment.
- `balanceOf()` cannot reveal historical loss followed by restoration before
  invalidation is recorded.
- Token value, liquidity, exact recipient receipt, and behavior of unsupported
  assets are not guaranteed.

## 11. Events and monitoring

### Required event categories

V2 must emit events sufficient to index and reconcile:

- agent authorization, including agent and fresh session ID;
- Safe revocation and emergency revocation;
- permissionless Agent ID session invalidation;
- successful agent transfers, including agent, token, approved recipient,
  requested amount, session ID, and cumulative actual vault debit. In
  `AgentTransferExecuted`, `amount` is the requested amount and `totalSpent` is
  cumulative actual vault debit for that token and session;
- token allowlist additions and removals;
- spending-limit creation and changes;
- recipient allowlist additions and removals; and
- Safe-controlled ERC-20 recovery.

The V2 source declares events for these categories. Event indexing and
monitoring are not implemented. The current event names and indexed fields
are implementation details and remain subject to ABI review.

### Monitoring

Monitoring may alert on eligibility changes, invalidation calls, revocations,
policy changes, transfers, and recovery. It is an operational aid only.
Monitoring is not a substitute for per-execution registry checks or
permissionless on-chain invalidation, and it cannot guarantee detection of a
loss-and-regain interval before invalidation is recorded.

## 12. Deployment and audit requirements

### Agreed release gates

- Keep V1 Testnet and V2 Mainnet configurations, deployment records, and
  environment variables separate.
- Verify chain ID `56`, the official registry address and deployed code, the
  Safe owner, constructor parameters, and deployed vault bytecode.
- Verify published contract source against the exact release build and
  constructor configuration.
- Require comprehensive unit, integration, invariant/fuzz, Safe-flow, and
  Mainnet-fork tests before real funds. Fork tests must not send transactions
  to Mainnet.
- Require an independent security audit of the final contracts and relevant
  deployment/security boundaries before real funds. Resolve findings and
  assess the exact release candidate.
- The initial V2 vault should be non-upgradeable. Any upgrade architecture
  requires separate design review and approval.
- Do not deploy V2 to Mainnet or enable real-fund use until every release gate
  passes.

Mainnet and Testnet keys, RPC credentials, Safe signer material, and recovery
information must remain separate and must not be committed or included in
frontend bundles. No Mainnet environment values, deployment address,
verification, fork-test result, or audit result is asserted here. Local
Hardhat tests do not satisfy the Mainnet release gates.

**Proposed implementation detail:** use distinct chain-specific record
directories and explicit network/chain metadata even if a common record
format is retained.

## 13. V1-to-V2 migration

1. Treat V1 Testnet and V2 Mainnet as separate deployments, configurations,
   records, and security boundaries. Do not repurpose the V1 address or
   describe Testnet success as proof of Mainnet safety.
2. Do not copy V1 authorization, session IDs, spending usage, browser-local
   permission profiles, or pending UI markers as V2 authority.
3. Deploy V2 only after all Mainnet release and audit gates pass. Verify the
   deployed bytecode, registry, Safe owner, and constructor parameters
   independently before enabling the V2 client.
4. Begin V2 with no agent authorization. The Safe must explicitly set the
   approved token and recipient policies and limits, then authorize each
   eligible agent afresh.
5. Do not bridge or move Testnet assets as part of this migration. Any
   movement of real assets requires a separately approved plan and
   independent address verification.
6. Keep V1 documentation and records intact. Label V2 as Mainnet only after
   deployment and verification are actually complete.

## 14. Known limitations and unresolved implementation details

### Agreed limitation: historical Agent ID loss

If the agent loses and restores its Agent ID before
`invalidateAgentSession()` records the zero balance, `balanceOf()` alone
cannot prove that the historical loss occurred. Current eligibility checks
will see the restored positive balance. Do not imply callbacks, automatic
historical detection, or a monitoring guarantee.

### Unresolved implementation details

These details do not change the agreed architecture decisions above, but must
be settled and tested before Mainnet release:

1. Which Safe deployment, signers, Safe-native recovery mechanisms, modules,
   guards, and Safe transaction interface will be used? The agreed default
   threshold is 2-of-3; no Safe or signer set is specified here.
2. What is the reviewed list of conventional ERC-20 assets, and what process
   governs tokens with unusual behaviors not explicitly classified above?
3. What monitoring provider, alert thresholds, and incident response
   objectives will be used? The current event ABI still requires review.
4. What exact Mainnet RPC, environment variable names, record paths, source
   verification workflow, and release approvals will be configured?
5. Will the Safe workflow require a separate explicit review or transaction
   for persistent token, recipient, and spending-limit settings before every
   new authorization? The current implementation keeps these global settings
   active across sessions; only spending usage resets.

## Decision summary

| Area | Agreed decision | Status or unresolved detail |
| --- | --- | --- |
| Network | BNB Smart Chain Mainnet, chain ID 56 | No Mainnet deployment/configuration is asserted |
| Identity | Any valid ID; `balanceOf(exactAgent) > 0` at authorization and every transfer | Registry address/code verification remains a release gate |
| Invalidation | Anyone may call `invalidateAgentSession()` at zero balance; recorded invalidation is permanent; Safe must reauthorize | A loss-and-regain before recording cannot be proven by `balanceOf()` |
| Owner | Safe Smart Account, default 2-of-3; all privileged operations use Safe execution | Safe address and signer setup are unspecified |
| Session | 90-day maximum enforced in Solidity; reauthorization gets fresh ID and expiry | Local source implementation exists; no deployment or audit is claimed |
| Spending | Cumulative per-token, per-session raw units; no USD oracle or cross-token aggregation; cap changes do not reset usage | Final review of persistent Safe policy settings is required |
| Recipients | On-chain Safe-controlled allowlist; zero, vault, invalid, or unapproved recipients rejected | Initial list and event ABI require release review |
| Tokens | Safe-approved conventional ERC-20 only; named unsupported classes excluded | Concrete allowlist and edge-token review process remain open |
| Release | Separate V1/V2 configuration; verify deployment; comprehensive tests and independent audit before funds | No deployment or audit result is claimed |
