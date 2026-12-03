# AgentGuard execution vault (development only)

`AgentGuardExecutionVault` is a development/test contract. It has not been
deployed and has not been audited. Do not treat it as production-ready.

The owner must explicitly authorize an executor address. Agent ID ownership is
not checked or treated as authorization: this contract intentionally adds no
Agent ID registry dependency or invented registry methods.

Each owner-allowlisted token has its own spending limit, denominated in that
token's raw ERC-20 base units. The owner configures limits independently with
`configureTokenSpendingLimit(token, newLimit)`; a zero limit is rejected.
Transfers for allowlisted tokens without a configured limit are rejected.
Counters are keyed by session ID and token, so reauthorization begins a fresh
session without relying on clearing an unbounded token list. Updating a limit
does not reset spending. Limits are not USD-based or shared across tokens with
different decimal scales. The contract does not support native BNB, approvals,
or arbitrary contract calls.

Tokens may be sent directly to the vault. The owner can recover tokens through
`withdrawToken`, even after revocation or expiration. The executor can only
make ERC-20 transfers passing the active-session and spending checks.

Run local contract tests with:

```sh
npm run test:contracts
```

Hardhat tests use only its local in-memory network. No deployment to BNB Chain
is part of this setup.

## BNB Smart Chain Testnet deployment tooling

The deployment tooling is restricted to the explicitly configured
`bscTestnet` Hardhat network (chain ID `97`). No BNB Mainnet network is
configured. The script also checks the RPC-reported chain ID before it asks
for confirmation or attempts deployment. A network name or chain ID mismatch
stops execution.

The contract uses Solidity `0.8.24` with the optimizer enabled for `200` runs.
These settings must remain identical when verifying the deployed source.

The deployer account and vault owner are separate concepts. The deployer key
signs and pays for the deployment transaction; the owner address is passed to
the constructor and receives the vault's owner permissions. Confirm the owner
address independently before deployment.

Required local environment variables:

- `BSC_TESTNET_RPC_URL` — must exactly match the approved HTTPS endpoint
  `https://bsc-testnet-dataseed.bnbchain.org`.
- `BSC_TESTNET_DEPLOYER_PRIVATE_KEY` — testnet-only deployer key.
- `AGENTGUARD_VAULT_OWNER_ADDRESS` — nonzero EVM address for the vault owner.
- `BSCSCAN_API_KEY` — reserved for future explorer verification; it is not used
  by the current deployment script.

Copy `.env.example` to the project-root `.env` and fill it locally. The Hardhat
configuration and preflight script load `.env` from the project root; `.env.local`
is not read by these deployment tools. Never commit real values, paste private
keys into chat, or print environment variables. `.gitignore` ignores `.env*`
and explicitly allows only `.env.example`.

To deploy, run `npm run deploy:bsc-testnet` from an interactive terminal. The
script prints the target network, chain ID, deployer address, and owner
address, then requires the exact phrase
`DEPLOY TO BNB SMART CHAIN TESTNET 97` before broadcasting. It waits for one
confirmation and prints the contract address and transaction hash only after
successful confirmation. Missing configuration, a non-Testnet network, a
wrong chain ID, an invalid account, or declining confirmation stops the
deployment. The script does not print the private key or RPC URL.

Contract verification is not currently automated: no Hardhat verification
plugin or verification command is configured. Verification prerequisites are
the exact compiler/optimizer settings above, the verified constructor owner
argument, and a BNB Testnet explorer workflow. `BSCSCAN_API_KEY` is a
placeholder for a future supported verification setup; it is not consumed by
the deploy script.

The deployment script accepts only that exact HTTPS endpoint; other hosts,
ports (including an explicitly specified default port), non-root paths,
queries, fragments, and protocols are rejected. It also checks the
RPC-reported chain ID. This is a provider trust assumption, not
cryptographic authentication of the remote endpoint; independently confirm
any deployment using a separate trusted BNB Testnet source.

The deployment script is tooling only. Running the local test suite does not
deploy to any chain. Do not use real funds or production tokens. The vault
remains unaudited and is for development/testing only.
