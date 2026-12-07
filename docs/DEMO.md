# AgentGuard demo script

**Target length:** 4-5 minutes  
**Current configuration:** The frontend points to the recorded
`AgentGuardExecutionVault` deployment on BNB Smart Chain Testnet (chain ID 97).
Agent ID ownership checks read BNB Smart Chain Mainnet (chain ID 56). No hosted
demo URL, screenshots, or demo video are included in this repository.

## Presenter setup

1. Install dependencies with `npm ci`; start the app with `npm run dev` and
   open `http://localhost:3000/dashboard`.
2. Use only test wallets and never expose seed phrases or private keys. Wallet
   connection reveals the selected public address and requests no signature.
3. Switch networks manually: use BNB Smart Chain Mainnet (56) for connected
   wallet Agent ID verification and BNB Smart Chain Testnet (97) for vault
   reads and controls. The app does not switch networks automatically.
4. The dashboard uses one connected account at a time. Owner controls require
   the on-chain owner address; transfer execution requires the address currently
   authorized as agent. Usually this means switching to a separate agent wallet.
   The owner address can also serve as agent only if it was explicitly
   authorized on-chain.
5. Token inputs start empty. Use an ERC-20 contract address on Testnet, not a
   wallet or vault address. Do not assume a token, authorization, or successful
   transaction that has not been verified on-chain.

## Read-only run of show

### 0:00-0:35 - The problem and product

**Show:** Landing page.

**Say:** "Autonomous agents need explicit, owner-controlled limits rather than
unrestricted wallet access. AgentGuard separates identity from authority: an
Agent ID can help identify an address, while a Testnet execution vault
independently enforces permissions for an authorized wallet."

### 0:35-1:00 - Connect and explain network scope

**Show:** Dashboard wallet status and Execution Vault card.

**Do:** Connect a test wallet. Show its current network and configured vault
address. Explain that a connected wallet is not automatically the vault owner
or authorized agent. No signature or transaction is requested just to connect.

**Say:** "Agent ID is checked on Mainnet, while vault permissions and execution
run on Testnet. The application uses one connected wallet account at a time."

### 1:00-1:40 - Check Agent ID identity

**Show:** Agent identity card and independent public-address lookup.

**Do:** For the connected-wallet card, switch to BNB Smart Chain Mainnet (56)
and report the actual status. The independent lookup accepts a public address
and reads the Mainnet registry without connecting that address. Do not enter
an address without permission to check it.

**Say:** "This is a read-only ERC-721 balance check against the Agent ID
registry on BNB Smart Chain Mainnet (56). A positive balance reports identity
information only; the Testnet vault does not check or enforce Agent ID
ownership."

### 1:40-2:20 - Explore the local permission profile

**Show:** `/dashboard/permissions`.

**Do:** If useful, create a temporary demo profile and run the local simulator
using its displayed inputs. Avoid real credentials or sensitive personal data.

**Say:** "Profiles are editable browser-local data scoped to a wallet address.
The simulator evaluates the profile and user-supplied previous spending. It
does not track actual on-chain spending, control wallet transactions, or
authorize the Testnet vault."

### 2:20-3:05 - Review owner controls and session state

**Show:** The Execution Vault card, token manager, and session manager.

**Do:** On Testnet, report the deployment and owner/session state actually
shown. Owner controls require the configured owner wallet. Explain token
allowlisting, per-token raw-unit limits, session expiry, authorization, and
revocation without claiming a write occurred. Any write requires a separate
wallet confirmation.

**Say:** "The owner manages vault policy and explicitly authorizes an agent
address. Agent ID ownership is not part of that authorization. Permission
profiles on the other page are separate local demos."

### 3:05-4:05 - Explain the agent workflow

**Show:** Agent execution panel and its current status.

**Do:** Explain that the connected address must match the on-chain authorized
agent, the wallet must be on Testnet, and an ERC-20 token, recipient, and amount
must be supplied before a transfer can be reviewed. Normally switch to the
separately authorized agent wallet; the owner role alone does not permit agent
execution. The contract also enforces session ID, active/non-expired session,
allowlisting, and the token-specific spending limit.

Do not submit a transaction as part of this read-only walkthrough. If a
presenter separately chooses to demonstrate a live Testnet write, use only
verified test assets, inspect the exact wallet prompt, and report only the
actual transaction and receipt result. An unknown receipt must be checked
before any retry.

### 4:05-4:40 - Activity and close

**Show:** `/dashboard/activity`.

**Say:** "This page does not yet index historical on-chain events or keep a
local activity log, so it shows no fabricated or inferred records. Transaction
status appears beside the relevant control. AgentGuard demonstrates three
separate concepts: Mainnet identity lookup, local policy prototyping, and
independent Testnet vault enforcement."
