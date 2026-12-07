# Hackathon submission checklist

This is a readiness tracker, not a claim that any unchecked submission
requirement has been satisfied. Add evidence links only after checking them.
AgentGuard is a development/Testnet project, not audited production software.

## Project links and setup

- [x] Source repository: [Demondipesh/AgentGuard](https://github.com/Demondipesh/AgentGuard)
- [ ] Hosted application URL: none is configured in this repository; do not
      invent or imply a live hosted demo.
- [x] Testnet contract address, BscScan address page, and recorded deployment
      transaction are linked in the [README](../README.md).
- [ ] Open the BscScan links and independently confirm current explorer data,
      deployment receipt, and contract source-verification status.
- [x] Local setup instructions documented: `npm ci`, then `npm run dev`.
- [ ] Verify setup and dashboard routes from a clean checkout/install.

## Automated validation

- [x] `npm test` — 74 tests passed (2026-12-04).
- [x] `npm run test:contracts` — 37 local Hardhat tests passed (2026-12-04).
- [x] `npm run lint` passed (2026-12-04).
- [x] `npm run build` and `npx tsc --noEmit` passed (2026-12-04).
- [ ] Evidence / notes:

## Product behavior and role checks

- [ ] Verify injected-wallet connect/disconnect; connecting must not be
      described as a signature or authorization.
- [ ] Verify connected-wallet Agent ID status on BNB Smart Chain Mainnet (56)
      and the independent public-address lookup; report the actual results.
- [ ] Verify local permission profile creation, wallet scoping, persistence,
      simulator outcomes, and reset behavior. Label all of these local demo
      behavior, not on-chain enforcement.
- [ ] On BNB Smart Chain Testnet (97), verify the configured vault reads and
      owner controls with the actual owner wallet.
- [ ] Verify the separately authorized agent wallet can review an eligible
      transfer; do not imply owner privileges alone authorize agent execution.
- [ ] Confirm the Testnet vault does not enforce Mainnet Agent ID ownership.
- [ ] Review contract and UI restrictions against the README and architecture
      documentation.
- [ ] Evidence / notes:

## Agent ID integration

- [ ] Recheck the official Agent ID documentation and registry details linked
      from the app.
- [ ] Verify the Mainnet chain, registry read, and zero/nonzero/error cases.
- [ ] Confirm demo wording does not imply Agent ID ownership authorizes the
      vault or proves trust or reputation.
- [ ] Evidence / notes:

## Contract deployment and verification

- [x] The available local deployment record reports chain ID 97, receipt
      status 1, and contract address `0x9c683ffE210A302fd5c095a52a82Bb9d1532d420`;
      that address is configured in the frontend.
- [ ] Independently confirm the BscScan transaction, contract address,
      constructor owner, and current deployment state.
- [ ] Verify deployed source using the exact Solidity compiler and optimizer
      settings. Source verification is not automated by this repository.
- [ ] Confirm the application reads the intended Testnet contract.
- [ ] Keep deployment keys and RPC credentials out of commits, screenshots,
      recordings, and shared logs.
- [ ] Evidence / notes:

## Testnet transaction demonstration

- [ ] If demonstrating writes, use only a test wallet and verified Testnet
      ERC-20 token. No token address is prefilled by the application.
- [ ] Demonstrate owner allowlisting, per-token spending limit, session expiry,
      authorization, and revocation only with actual confirmed transactions.
- [ ] Demonstrate agent transfer preflight and inspect token, recipient,
      amount, raw units, network, vault, and session ID before wallet
      confirmation. Use the authorized agent account separately unless the
      owner address was itself explicitly authorized as agent.
- [ ] Capture actual transaction hashes and receipt outcomes from a trusted
      Testnet source. Never invent or imply success without a successful
      receipt.
- [ ] Show how an unresolved receipt is checked before retrying.
- [ ] Explain that Activity does not index historical events and can remain
      empty even when a real transaction is confirmed.
- [ ] Evidence / notes:

## Screenshots and demo video

- [ ] Capture screenshots of the running project without secrets, unintended
      personal information, or fabricated on-chain status.
- [ ] Record and review a demo video; ensure narration matches the configured
      application and only claims results that were observed.
- [ ] Add final screenshot and video links here or in the submission portal.
- [ ] Evidence / notes:

## Security and production claims

- No independent security audit is documented. Do not claim that the
  contracts or application are audited or production-ready.
- [ ] Use only Testnet accounts and assets; do not present Testnet behavior as
      production deployment.

## Official hackathon eligibility and submission rules

Check these against the organizer's official rules and submission portal. No
eligibility condition, deadline, or deliverable requirement is asserted here.

- [ ] Confirm team/member eligibility and team-size restrictions.
- [ ] Confirm allowed projects, repositories, frameworks, chains, and tools.
- [ ] Confirm submission deadline and required timezone.
- [ ] Confirm required deliverables and formats (repository/project links,
      demo video, screenshots, hosted demo, or transaction evidence).
- [ ] Confirm judging criteria and presentation duration.
- [ ] Confirm open-source, licensing, attribution, and third-party asset rules.
- [ ] Confirm required disclosure of AI assistance, pre-existing work, or
      other declarations.
- [ ] Save the official rules URL, date checked, and organizer clarifications.
- [ ] Evidence / notes:

## Current known gaps

- No hosted demo URL is configured.
- No screenshots or demo video are included in the repository.
- No owner-management or agent-transfer demo evidence is included; the
  deployment transaction is not evidence of those product workflows.
- The BscScan deployment/source-verification status has not been independently
  checked as part of this review.
- No independent security audit is documented.
- Official hackathon eligibility and submission requirements remain unchecked.
