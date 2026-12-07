# AgentGuard architecture

This document describes the current repository implementation. It does not
describe a proposed smart-contract design. In particular, Agent ID is not a
contract authorization mechanism in this version.

## System components

| Component | Responsibility |
| --- | --- |
| Next.js frontend | Landing page and dashboard routes for identity, local profiles, vault management, agent transfers, activity, and settings. |
| wagmi / viem wallet integration | Connects injected EVM wallets after user action; reads and writes configured contracts on supported chains. Connection alone requests no signature. |
| Agent ID integration | Reads `balanceOf(address)` from the Agent ID registry on BNB Smart Chain Mainnet (chain ID 56), for the connected address or an independently entered public address. |
| Local policy engine | Evaluates browser-local profiles for token transfer, token approval, and smart-contract interaction actions. Transfer evaluation uses the profile's limit and a caller-supplied previous-spending value. |
| Browser profile storage | Stores local demo profiles in `localStorage`, scoped by lowercased connected wallet address. It is editable client data, not trusted authorization state. |
| `AgentGuardExecutionVault` | Deployed and configured on BNB Smart Chain Testnet (chain ID 97). It enforces owner and agent permissions, token allowlisting, session expiry, and cumulative per-token spending limits. |
| ERC-20 token | Token assets held by the vault and transferred to recipients after contract checks pass. The contract does not handle native BNB, approvals, or arbitrary calls. |

The app's dashboard routes are `/dashboard`,
`/dashboard/permissions`, `/dashboard/activity`, and
`/dashboard/settings`. Vault state and writes depend on
`AGENT_GUARD_VAULT_ADDRESS` in `lib/agentguard-vault.ts`, configured to
`0x9c683ffE210A302fd5c095a52a82Bb9d1532d420`. The vault is deployed on BNB
Smart Chain Testnet (chain ID 97); its flows are Testnet-only. See the
[BscScan address page](https://testnet.bscscan.com/address/0x9c683ffE210A302fd5c095a52a82Bb9d1532d420)
and [recorded deployment transaction](https://testnet.bscscan.com/tx/0x51f51476fba4c69f6deb0dc5a4e132eca50072052516dfde0863a2e9ca8463e5).

## Component and network view

```mermaid
flowchart LR
  subgraph Browser["Browser"]
    UI["Next.js dashboard"]
    Wallet["Injected wallet"]
    Policy["Policy engine"]
    Storage["localStorage profile data"]
    UI -->|"evaluate demo profile"| Policy
    Policy --> Storage
    UI -->|"explicit connect or transaction request"| Wallet
  end

  Registry["Agent ID ERC-721 registry<br/>BNB Mainnet · chain 56"]
  Vault["AgentGuardExecutionVault<br/>BNB Testnet · chain 97"]
  ERC20["ERC-20 token"]

  UI -->|"read balanceOf; no authorization link"| Registry
  Wallet -->|"owner management or authorized-agent transfer"| Vault
  Vault -->|"SafeERC20 transfer"| ERC20
```

Agent ID registry reads and vault operations are deliberately separate. The
contract has no Agent ID registry dependency and does not verify whether an
authorized address owns an Agent ID.

Identity verification currently reads Agent ID ownership on BNB Smart Chain
Mainnet (56). Vault permission reads and writes operate on BNB Smart Chain
Testnet (97). A positive Mainnet ownership result is not passed to, required by,
or enforced by the Testnet vault.

## Owner and agent roles

### Owner

The immutable `owner` set at contract construction is the only address allowed
to:

- Set or change a token's allowlist state.
- Configure a nonzero per-token spending limit.
- Configure a future session expiration.
- Authorize an agent when no active permission exists and the configured
  expiration is in the future.
- Revoke or emergency-revoke the current permission.
- Recover ERC-20 tokens held by the vault.

The owner configures the expiration separately from authorization; each is a
separate wallet-confirmed transaction in the UI. Owner recovery is not blocked
by session expiry or revocation.

### Agent

The owner authorizes an EVM address as `authorizedAgent`. An Agent ID is not
required by the contract and is not bound to that address. The authorized
address can call only the contract's ERC-20 transfer function, subject to all
on-chain checks. The dashboard uses one connected wallet account at a time;
the owner and agent are not connected in parallel.

Owner privileges alone do not authorize a transfer. The connected address
must match `authorizedAgent`; if the owner address is also explicitly
authorized as the agent, that same address satisfies both roles.

## Agent ID verification flow

1. The connected-wallet card checks that the active chain is BNB Smart Chain
   Mainnet (56), then reads `balanceOf(connectedAddress)` from the configured
   registry.
2. The independent lookup accepts a public EVM address and reads its registry
   balance on Mainnet without connecting that address or replacing the current
   wallet.
3. A positive balance is displayed as Agent ID detected. A zero balance,
   unsupported connected-wallet network, or registry read error is reported
   separately.
4. This read is identity information only. It does not prove trust or
   reputation and does not grant vault owner or agent permissions.

## Contract authorization and transfer flow

```mermaid
sequenceDiagram
  actor Owner
  actor Agent
  participant UI as AgentGuard UI
  participant Wallet as Injected wallet
  participant Vault as Execution vault
  participant Token as ERC-20 token

  Owner->>UI: Configure future expiry and token policy
  UI->>Wallet: Request owner transactions separately
  Wallet->>Vault: Confirm configuration and authorize agent
  Agent->>UI: Enter token, recipient, and amount
  UI->>Vault: Read session, allowlist, limit, and spending
  UI->>Agent: Show transfer preview and session ID
  Agent->>Wallet: Review and confirm exact transfer request
  Wallet->>Vault: Call transferToken with expected session ID
  Vault->>Vault: Enforce agent, session, expiry, token, amount, and limit
  Vault->>Token: SafeERC20 transfer
  Vault-->>UI: Transaction receipt and emitted event
```

The UI requires BNB Smart Chain Testnet and the connected agent address to
match the on-chain authorized address. It fetches fresh preflight values,
including the latest block time and the selected token's decimals, and creates
a preview with the token, recipient, amount in raw units, and expected session
ID. The preview is advisory and may become stale. Before submission, the UI
revalidates transaction context and checks that pending submission/receipt
state permits another request. The wallet request is explicit; there is no
automatic network switching or automatic transaction.

At execution, the contract checks:

1. Caller equals `authorizedAgent`.
2. Supplied `expectedSessionId` equals the current `sessionId`.
3. Permission is active and the current block time is before
   `permissionExpiresAt`.
4. Token, recipient, and amount are nonzero.
5. Token is allowlisted and has a nonzero configured limit.
6. Existing spending plus the requested amount does not exceed that token's
   limit for this session.

The contract updates the session spending counter and transfers with
OpenZeppelin `SafeERC20`, under `ReentrancyGuard`. Contract reverts prevent
the transfer from completing. Spending counters are keyed by session ID and
token: reauthorization increments the session ID and starts new counters.
Changing a token's limit does not reset current-session spending.

## Session, revocation, and spending-limit semantics

- Expiration is a Unix timestamp in seconds and must be in the future when
  configured. Transfers fail when the block timestamp reaches or passes it.
- The owner cannot authorize a second agent while `permissionActive` is true.
  The current permission must be revoked before reauthorization.
- `revokeAgent()` and `emergencyRevokeAgent()` both set
  `permissionActive` to false immediately. The emitted `AgentRevoked` event
  distinguishes the emergency method with a boolean; it does not add a separate
  pause system.
- Revocation does not erase the configured authorized-agent address or change
  the session ID. A later authorization increments the session ID.
- A spending limit is specific to one ERC-20 token and expressed in that
  token's raw base units. Limits are not USD-based and are not combined across
  tokens.
- The contract emits events for authorization, revocation, expiry
  configuration, allowlist and limit changes, transfers, and owner
  withdrawals. The application does not currently index these events.

## Transaction results and activity

The vault management flows distinguish wallet confirmation, submitted
transactions, confirmed receipts, reverted receipts, unknown receipt status,
and read-refresh failures. If a submission has no confirmed receipt, the UI
keeps writes disabled until the receipt can be checked; users should not retry
an unresolved transaction. The agent panel also persists pending-transfer
markers in browser storage as an operational safeguard. These client-side
markers do not enforce permissions on-chain.

There is no configured local activity log or on-chain event indexer. The
Activity page intentionally shows no sample or inferred transactions. A
transaction's status is shown beside the relevant control if that flow is
available; it is not listed in a transaction explorer.

## Security boundaries

| Boundary | What it does | What it does not do |
| --- | --- | --- |
| Agent ID read | Reports current ERC-721 balance for an address on BNB Mainnet. | Does not authorize the vault, identify trustworthiness, or link identity to a session. |
| Local policy engine | Evaluates local demo profiles and explicit simulator inputs. | Does not track actual spending, control wallet transactions, or enforce contract permissions. |
| Frontend preflight | Checks chain, connected role, current vault/token reads, amount precision, session, and limit before presenting a transaction. | Is not authoritative and can become stale or be bypassed. |
| Wallet confirmation | Requires the connected wallet to approve an explicit transaction request. | Does not guarantee the request is safe; the user must inspect the destination and arguments. |
| Solidity vault | Enforces owner/agent authorization and transfer restrictions at the configured Testnet deployment. | Does not verify Agent ID ownership or protect assets transferred outside the vault. |
| Activity view | Reports no activity until a source exists. | Does not provide indexed history or a complete event timeline. |

## Known limitations and deployment status

- The contract is unaudited; no independent security audit is claimed.
- The contract is deployed and configured on BNB Smart Chain Testnet (chain
  ID 97). Source verification is not automated by the current Hardhat
  configuration.
- Agent ID verification runs on BNB Mainnet (chain ID 56), while the deployed
  vault is Testnet-only. Registry identity and vault authorization are separate.
- The app supports one currently connected injected-wallet account, not
  simultaneous owner and agent accounts.
- Local policy profiles and pending-transaction markers use browser storage;
  they are not secure or shared authorization state.
- No event indexer or application activity log is configured.
- The vault supports only ERC-20 transfers and owner ERC-20 recovery. It does
  not support native BNB, token approvals, or arbitrary contract interactions.
- The configured Testnet vault enables wallet confirmation and receipt
  handling; use only Testnet assets and accounts.

For commands and Testnet deployment safety checks, see the root
[README](../README.md) and [contract notes](../contracts/README.md).
