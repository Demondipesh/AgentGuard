# AgentGuard — Your Agent ID. Your Permissions. Your Control.

Autonomous agents need explicit, owner-controlled limits rather than
unrestricted wallet access. AgentGuard separates identity from authority:
Agent ID can identify an address, while an owner-controlled execution vault
defines what an authorized address may execute.

> **Current status:** `AgentGuardExecutionVault` is deployed on BNB Smart
> Chain Testnet (chain ID 97), and the frontend is configured to use it.
> Vault interactions require a wallet on Testnet. The Agent ID check and local
> permission-profile demo are separate features. The contract and deployment
> tooling are unaudited and are for development and testing only.

## Product and intended users

AgentGuard is a development dashboard for people building or operating
autonomous agents that need bounded access to ERC-20 assets. It demonstrates
separate identity information, local policy prototyping, and owner-controlled
on-chain transfer permissions. It is not a custodial wallet, a production
agent platform, or a security certification.

- **Owner:** The vault's immutable owner address manages token allowlisting,
  per-token spending limits, session expiry, agent authorization and
  revocation, and ERC-20 recovery.
- **Agent:** The currently authorized EVM address can request only the vault's
  constrained ERC-20 transfer operation while its session is active and
  unexpired and the token is allowed and within its limit.
- **Agent ID:** A read-only ERC-721 ownership check on BNB Smart Chain Mainnet
  (chain ID 56) provides identity information. It does not grant vault access.
- **Execution Vault:** The deployed `AgentGuardExecutionVault` on BNB Smart
  Chain Testnet (chain ID 97) independently enforces the owner/agent roles and
  transfer rules. It does not check Mainnet Agent ID ownership.

The dashboard uses one connected wallet account at a time. If the owner
address is not also explicitly authorized as the agent, agent execution
requires connecting the authorized agent account separately.

## Project and Testnet deployment links

- **Source repository:** [Demondipesh/AgentGuard](https://github.com/Demondipesh/AgentGuard)
- **Hosted application:** No hosted demo URL is configured in this repository;
  run the app locally using the instructions below.
- **Network:** BNB Smart Chain Testnet, chain ID 97
- **Vault address:** [`0x9c683ffE210A302fd5c095a52a82Bb9d1532d420`](https://testnet.bscscan.com/address/0x9c683ffE210A302fd5c095a52a82Bb9d1532d420)
- **BscScan contract page:** [View address and contract details](https://testnet.bscscan.com/address/0x9c683ffE210A302fd5c095a52a82Bb9d1532d420#code)
- **Recorded deployment transaction:** [View on BscScan](https://testnet.bscscan.com/tx/0x51f51476fba4c69f6deb0dc5a4e132eca50072052516dfde0863a2e9ca8463e5)

The available local deployment record reports receipt status 1 on chain 97.
The project does not automate source verification, and these links are not an
independent security review.

## What is implemented

- **Agent ID ownership verification:** A read-only ERC-721 `balanceOf` check
  against the Agent ID registry on BNB Smart Chain Mainnet (chain ID 56).
- **Independent public-address lookup:** Check a public EVM address without
  connecting that wallet or replacing the currently connected wallet.
- **Owner-controlled token allowlisting and per-token spending limits:** The
  deployed vault and Testnet management UI support these controls. The
  frontend is configured with the deployed address; the owner wallet must be
  connected on Testnet. Limits are denominated in each token's raw ERC-20
  units, not USD, and are not aggregated across tokens.
- **Agent session authorization and expiry:** The owner can set an expiry and
  authorize an agent address. Authorization and expiry are separate
  owner-confirmed transactions.
- **Revocation and emergency revocation:** Both contract methods immediately
  deactivate the current permission; the event records whether the emergency
  method was used.
- **Agent token execution:** An authorized agent can request only an ERC-20
  transfer through the vault, subject to the contract's session and spending
  checks. The agent cannot update owner settings, approve tokens, transfer
  native BNB, or call arbitrary contracts.
- **Owner token recovery:** The owner can recover ERC-20 tokens held by the
  vault, including after agent revocation or expiry.
- **Transaction preflight and receipt handling:** The UI prepares and rechecks
  transfer details before wallet confirmation, distinguishes confirmed,
  reverted, and unknown receipts, and prevents retries while a submitted
  transaction's receipt is unresolved. This flow targets the configured BNB
  Smart Chain Testnet vault.
- **Local policy-profile demo:** `/dashboard/permissions` saves
  wallet-scoped profiles in browser `localStorage` and evaluates transfers,
  approvals, and contract interactions in a local simulator. This is
  illustrative only; it is editable client data and does not authorize or
  submit transactions.

Agent ID ownership is not used by the vault as authorization. The contract
does not call the Agent ID registry or bind an Agent ID token to an agent
address. The vault owner explicitly authorizes an address independently.

## Architecture

```mermaid
flowchart LR
  Browser["Next.js dashboard"]
  Profiles["Local policy engine and browser storage"]
  Wallet["Injected EVM wallet"]
  Registry["Agent ID registry on BNB Mainnet"]
  Vault["AgentGuardExecutionVault on BNB Testnet"]
  Token["ERC-20 token"]

  Browser -->|"read balanceOf"| Registry
  Browser -->|"local-only profile evaluation"| Profiles
  Browser -->|"explicit wallet confirmation"| Wallet
  Wallet -->|"owner management or agent transfer"| Vault
  Vault -->|"checked ERC-20 transfer"| Token
```

The browser reads Agent ID ownership from the registry on BNB Mainnet. The
separate vault is deployed on BNB Smart Chain Testnet (chain ID 97) at the
address listed above. Wallet connection requests no signature; a write
requires an explicit wallet request and confirmation. Frontend preflight is a
convenience check, not an authorization boundary. The deployed contract
enforces its own rules when a transaction reaches it.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for component and transaction
flows, roles, boundaries, and limitations.

## Security model and limitations

- **On-chain enforcement:** `AgentGuardExecutionVault.sol` restricts owner
  methods to its immutable owner and agent transfers to the authorized agent,
  an active unexpired session, the current session ID, an allowlisted token,
  and remaining per-token session spending capacity. Transfers use
  OpenZeppelin `SafeERC20` and the contract uses `ReentrancyGuard`.
- **Frontend checks:** Wallet/network checks, previews, preflight reads, and
  transaction state help prevent mistakes but can be stale or bypassed. The
  deployed contract is the final enforcement boundary for vault transactions.
- **Local-only data:** Permission profiles and their policy simulator are
  browser-local, editable demo data. They are separate from contract state and
  do not restrict wallet activity or authorize vault transactions.
- **Identity:** A positive Agent ID balance establishes only that the checked
  address held at least one token when the registry read was made. It does not
  prove trust, reputation, vault ownership, or spending authority.
- **No event indexer:** The Activity page does not index vault events or keep a
  local activity log. It shows an empty state rather than invented activity.
- **Unaudited:** No independent security audit is claimed. The vault is
  deployed and configured on BNB Smart Chain Testnet. Do not use this project
  with production assets.
- **Scope:** The vault handles ERC-20 transfers only. It has no native BNB
  transfer, token approval, or arbitrary-call support.

Additional details and known limitations are in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Technology stack

- Next.js 16 App Router, React 19, and TypeScript
- Tailwind CSS 4
- wagmi and viem for EVM wallet and contract interactions; TanStack Query for
  read state
- Solidity 0.8.24 and OpenZeppelin Contracts 5
- Hardhat for local contract tests and the guarded BNB Testnet deployment
  workflow
- `tsx` for application unit tests and ESLint for linting

The Solidity optimizer is enabled for 200 runs in `hardhat.config.cjs`.

## Local development

Requirements: Node.js and npm installed. The repository does not pin a Node.js
version. Use the supported Node.js version for the installed Next.js release.

```bash
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The dashboard is at
`/dashboard`; its sub-pages are `/dashboard/permissions`,
`/dashboard/activity`, and `/dashboard/settings`.

The application uses injected EVM wallets. Connecting only exposes the public
account and requests no signature. Agent ID verification requires BNB Smart
Chain Mainnet. Vault controls require BNB Smart Chain Testnet and the connected
wallet to match the relevant owner or authorized-agent role. The vault address
is configured in the frontend; no automatic network switching is performed.

## Environment configuration

The frontend does not read a vault address from an environment variable. The
established configuration is `AGENT_GUARD_VAULT_ADDRESS` in
`lib/agentguard-vault.ts`, set to the deployed Testnet vault address
`0x9c683ffE210A302fd5c095a52a82Bb9d1532d420`. The frontend chain is
`AGENT_GUARD_VAULT_CHAIN_ID` (`97`, BNB Smart Chain Testnet). Deployment
environment values do not configure the frontend. A `.env` file is not
required to run the frontend locally; it is only used by the optional
deployment tooling.

For the optional BNB Testnet deployment tooling, copy `.env.example` to the
project-root `.env` and set values locally:

```dotenv
BSC_TESTNET_RPC_URL=https://bsc-testnet-dataseed.bnbchain.org
BSC_TESTNET_DEPLOYER_PRIVATE_KEY=
AGENTGUARD_VAULT_OWNER_ADDRESS=
BSCSCAN_API_KEY=
```

Use a testnet-only deployer key. The owner must be a nonzero EVM address and
must differ from the deployer. `BSCSCAN_API_KEY` is reserved for a possible
future verification integration; the current deployment scripts do not use
it. Never put secrets in source control, screenshots, recordings, or chat.
`.gitignore` ignores `.env` files except `.env.example`.

## Tests and checks

```bash
npm test
npm run test:contracts
npm run lint
npm run build
npx tsc --noEmit
```

`npm test` runs the application policy, token amount, token management, session
management, and agent-execution tests. `npm run test:contracts` runs the
Hardhat suite on its local in-memory network; it does not deploy to a
blockchain.

## Repository map

- `app/` - landing page and dashboard routes.
- `components/` - dashboard, wallet, Agent ID, permission, and vault UI.
- `hooks/` - wallet-scoped profile persistence and contract/registry reads.
- `lib/` - Agent ID and vault configuration, policy logic, and transaction
  helpers.
- `contracts/` - Solidity execution vault and contract notes.
- `contract-tests/` and `tests/` - Hardhat contract/deployment-safety tests and
  application unit tests.
- `scripts/` - guarded BNB Testnet preflight and deployment tooling.
- `docs/` - demo script, architecture, and submission checklist.

## BNB Smart Chain Testnet deployment

The repository includes an optional, guarded Testnet-only deployment workflow.
There is no Mainnet deployment configuration. The recorded deployment is on
BNB Smart Chain Testnet (chain ID 97); its frontend address is configured.

1. Review the contract, deployment scripts, constructor owner, and current
   Testnet network settings. Use a testnet-only deployer key and a separately
   controlled owner address.
2. Fill the project-root `.env` locally. The RPC URL must exactly match the
   approved HTTPS BNB Testnet endpoint shown in `.env.example`.
3. Run `npm run preflight:bsc-testnet`. This validates local configuration;
   it does not contact the RPC endpoint and does not deploy.
4. Only after explicit deployment approval and independent review, run
   `npm run deploy:bsc-testnet` from an interactive terminal. The script checks
   the Hardhat network name, RPC-reported chain ID 97, deployer key/address,
   and owner configuration, then requires the exact phrase
   `DEPLOY TO BNB SMART CHAIN TESTNET 97` before broadcasting.
5. After a successful deployment, independently verify its receipt and
   contract details. Contract source verification is not currently automated.
   A new deployment address must be reviewed and configured separately before
   the dashboard can read or write to it.

Deployment outcomes are recorded under the ignored `deployment-records/`
directory. A successful local test or preflight is not evidence of deployment.
See [contracts/README.md](contracts/README.md) for detailed safety checks and
verification constraints.

## Documentation

- [Demo script](docs/DEMO.md) - a judge-friendly 4-5 minute walkthrough that
  separates the available local demo from deployment-dependent steps.
- [Architecture](docs/ARCHITECTURE.md) - components, data flows, roles, and
  security boundaries.
- [Submission checklist](docs/SUBMISSION-CHECKLIST.md) - evidence and official
  hackathon requirements to verify manually.
