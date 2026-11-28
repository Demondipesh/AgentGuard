# AgentGuard

The current project includes a responsive landing page and dashboard. It
supports explicit injected-wallet connections and performs a read-only
Agent ID ownership check on BNB Smart Chain Mainnet. The Execution Vault
management interface is restricted to BNB Smart Chain Testnet, but its
deployment address is unset, so vault reads and writes are disabled.

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Create a production build
with `npm run build`, then serve it with `npm start`.
Run application unit tests, including vault session and agent preflight checks,
with `npm test`.
Run the local Solidity vault tests with `npm run test:contracts`.

## Project structure

- `app/` — Next.js App Router page, document metadata, and global styles.
- `app/dashboard/` — dashboard preview route.
- `app/dashboard/permissions/` — local, demo-only permission profile editor.
- `components/` — reusable interactive UI, including mobile navigation and the
  dashboard shell, wallet provider, identity/security cards, permission
  profile manager, owner-only vault management panels, and agent execution panel.
- `hooks/` — Agent ID verification and read-only vault state hooks.
- `lib/agent-id.ts` — verified registry address, ABI fragment, and source links.
- `lib/agentguard-vault.ts` — vault ABI, BNB Smart Chain Testnet configuration, and
  intentionally unset deployment address.
- `lib/vault-token-config.ts` — token-specific vault policy model and exact
  decimal/raw-unit conversion utilities.
- `package.json` — scripts and dependencies.
- `postcss.config.mjs` — Tailwind CSS v4 integration.
- `tsconfig.json` — strict TypeScript configuration.

## Current scope

The landing page introduces the identity, permissions, and activity concepts.
The dashboard can connect an injected EVM wallet after a user action and read
the connected address's ERC-721 `balanceOf` on BNB Smart Chain Mainnet. Agent
ID ownership is identity information only and does not authorize spending.
The Execution Vault configuration targets BNB Smart Chain Testnet (chain ID
`97`); `AGENT_GUARD_VAULT_ADDRESS` remains unset, so vault reads and writes are
disabled. The owner token/session panels and agent execution panel remain
unavailable until a vault address is configured. If enabled later, owner
management requires the connected vault owner, while execution requires the
connected address to match the on-chain authorized agent. Both use chain ID
97, explicit previews, and wallet confirmation; the interface does not switch
networks or submit transactions automatically. The dashboard shares one
currently connected injected-wallet account across panels, so owner and agent
accounts are not connected in parallel. No Mainnet vault write path exists.

Permission profiles at `/dashboard/permissions` are saved in browser
`localStorage`, scoped to the connected wallet address, and restored after a
refresh. They remain client-side demo data, are not secure enforcement, and
disappear if local browser storage is cleared or reset. Saving or revoking a
profile makes no wallet request and has no on-chain effect. Disconnecting hides
all profile data until a wallet is connected again; profiles for another
address are not displayed.

The permissions page includes a DEMO / OFF-CHAIN Policy Simulator backed by
`lib/policy-engine.ts`. It evaluates token transfers, token approvals, and
smart contract interactions against saved profiles for the connected wallet.
Token-transfer checks accept decimal-string amounts and caller-supplied
previous session spending, then compare them with the profile limit using
`bigint` arithmetic. The engine does not track spending itself, execute
transactions, or enforce permissions on-chain.

Local permission profiles remain **DEMO / OFF-CHAIN**. The separate
`VaultTokenConfiguration` model describes intended **ON-CHAIN** per-token
policy configuration: token address and display metadata, token decimals,
allowlist state, and a spending limit in both human-readable and raw ERC-20
units. Raw-unit limits are token-specific, are not USD-based, and are not a
cross-token aggregate. Conversion utilities use `bigint` and reject invalid
precision rather than rounding. This model is separate from local profiles.
The dashboard's Testnet-only owner management controls configure a deployed
vault using explicit owner-confirmed transactions. The separate agent panel
can request only the vault's ERC-20 transfer function after on-chain
authorization, session, allowlist, and spending preflight checks. The Solidity
vault—not the frontend policy evaluator—is the final enforcement boundary.
The vault and deployment tooling are unaudited and intended for
development/testing only.

## Agent ID verification research

- Official SPACE ID guide: <https://docs.space.id/agent-id.md>
- Official guide lists BNB Smart Chain Mainnet (chain ID `56`), the registry
  address, and describes Agent IDs as ERC-721 tokens.
- Sourcify verification record:
  <https://sourcify.dev/server/v2/contract/56/0x60b9262456de011f7d15a54cdd8c48baaa8b022f?fields=abi,metadata,creationMatch,runtimeMatch>
- Sourcify reports exact creation and runtime matches. The verified Solidity
  source inherits OpenZeppelin `ERC721`, and its ABI includes the `view`
  function `balanceOf(address) returns (uint256)`.
- The BscScan page is linked by the official guide; it may be unavailable to
  automated clients. Sourcify's chain-56 record and the official documentation
  were used to confirm the interface and network.
