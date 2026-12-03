# AgentGuard demo script

**Target length:** 4-5 minutes  
**Current demo mode:** Local frontend and read-only Agent ID lookup, with the
vault deployed and configured on BNB Smart Chain Testnet (chain ID 97). Vault
interactions require a Testnet wallet and explicit wallet confirmation.

## Presenter setup

1. Start the app with `npm run dev` and open `/dashboard`.
2. Use an injected wallet you control. Do not expose a seed phrase or private
   key, and do not use a wallet holding production funds.
3. If demonstrating connected-wallet Agent ID status, use BNB Smart Chain
   Mainnet (chain 56). The independent address lookup reads the Mainnet registry
   regardless of the currently connected wallet's network.
4. Do not describe a local policy profile, contract test, or UI preview as a
   submitted transaction.

## Run of show: current configuration

### 0:00-0:35 - The problem

**Show:** Landing page.

**Say:** "Autonomous agents need explicit, owner-controlled limits rather than
unrestricted wallet access. AgentGuard separates identity from authority: an
Agent ID can help identify an address, but identity alone should not grant
spending power."

### 0:35-1:00 - Connect a wallet

**Show:** Dashboard wallet connection.

**Do:** Connect an injected EVM wallet. Explain that connecting reveals a
public address only; it requests no signature and does not authorize an agent.
Because no vault is deployed, this demo connection does not establish an
on-chain vault-owner role.

**Say:** "The connected address is the wallet currently selected by the
browser. The app does not switch networks or connect an owner and agent
account in parallel."

### 1:00-1:40 - Check Agent ID identity

**Show:** Agent identity card and independent address lookup.

**Do:** Show the connected-wallet result when available. Optionally enter a
public address you are permitted to check in the independent lookup. Report
the actual result, including `No Agent ID detected`, `Unsupported network`, or
`Verification unavailable` if that is what the UI displays.

**Say:** "This is a read-only ERC-721 balance check against the Agent ID
registry on BNB Mainnet. A positive balance means the address held at least one
Agent ID token at the time of the read; it does not prove trust, reputation,
vault ownership, or authorization."

### 1:40-2:20 - Show the local permission profile

**Show:** `/dashboard/permissions`.

**Do:** If useful, create a clearly named temporary demo profile and use the
policy simulator with an action and decimal-string transfer amounts.

**Say:** "These profiles are saved in this browser's local storage, scoped to
the connected wallet. The simulator evaluates local profile settings and
user-supplied previous spending. It does not track chain spending or control
transactions; the profile can be edited in the browser."

### 2:20-3:05 - Owner token controls and session authorization

**Show:** The Execution Vault card, token manager, and session manager on the
dashboard.

**Do:** Point out the visible not-deployed / no-address state. Do not enter a
real token or claim that allowlisting, limits, authorization, expiry, or
revocation succeeded.

**Say:** "The contract and UI include owner-only token allowlisting, per-token
raw-unit spending limits, session expiry, authorization, and revocation. They
are unavailable here because no vault is deployed or configured. Agent ID
verification is separate: the contract authorizes an address only when its
owner explicitly grants a session."

### 3:05-4:05 - Agent transfer review and security restrictions

**Show:** The agent execution panel and its unavailable state. If helpful,
show the contract source or local contract tests without implying a live
transaction.

**Say:** "With a configured Testnet vault, the agent would review an ERC-20
token, recipient, amount, and expected session ID. Fresh on-chain reads check
the authorized address, active and unexpired session, token allowlist, and
cumulative token-specific spending limit. The contract checks these again
when the transfer executes. Today this panel cannot prepare that live review;
the preflight shown in the source is not evidence that a transfer happened."

### 4:05-4:40 - Confirmation, activity, and close

**Show:** The activity page and current empty state.

**Say:** "For an enabled Testnet write, the wallet must separately confirm the
exact action. The UI waits for a receipt, reports success, revert, or unknown
status, and asks the presenter not to retry an unresolved submission. Agent
transaction status appears beside its control, but this Activity page has no
event index or local activity log and therefore remains empty. AgentGuard's
main differentiator is the clear separation of identity, locally simulated
policy, and independently enforced owner authorization."

## Testnet-only extension (not available in the current configuration)

Only use this extension after a Testnet deployment has been deliberately
approved, independently checked, and explicitly configured in the frontend.
The project currently has no such deployment or frontend address.

Use only a test wallet and approved test ERC-20 tokens. On BNB Smart Chain
Testnet, show the owner configuring a token allowlist and per-token limit,
setting an expiry, and authorizing the agent in separate wallet-confirmed
transactions. Connect the authorized agent account, review the live transfer
preview, and confirm only if token, recipient, amount, and session are correct.
Show the actual wallet and receipt result. If the receipt is unknown, check it
before any retry. Do not invent a hash or claim success without a confirmed
receipt. The Activity page still does not index events.
