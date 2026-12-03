# Hackathon submission checklist

Use this checklist to gather evidence; an unchecked item is not a claim that
the requirement has been satisfied. Record evidence links, transaction
references, or reviewer initials only after verifying them.

## Project functionality

- [ ] Run the app from a clean install and verify the landing page and dashboard
      routes.
- [ ] Verify injected-wallet connect/disconnect and confirm connection requests
      no signature or transaction.
- [ ] Verify connected-wallet Agent ID status on BNB Mainnet and the independent
      public-address lookup; record the actual results.
- [ ] Verify local permission profile creation, wallet scoping, persistence,
      simulator outcomes, and reset behavior. Label these as local demo
      behavior, not on-chain enforcement.
- [ ] Verify Testnet vault reads and writes using the configured deployment;
      do not describe Testnet behavior as production-ready.
- [ ] Review contract and UI restrictions against the claims in the README and
      architecture documentation.
- [ ] Evidence / notes:

## Agent ID integration

- [ ] Recheck the official Agent ID documentation and registry details linked
      from the app.
- [ ] Verify the chain, registry read, and zero/nonzero/error cases.
- [ ] Confirm demo wording does not imply Agent ID ownership authorizes the
      vault or proves trust or reputation.
- [ ] Evidence / notes:

## Contract deployment and verification

- [ ] Confirm the current deployment status from authoritative Testnet
      evidence; do not rely on local tests or configuration as deployment proof.
- [ ] If deployment is approved, verify the target network is BNB Smart Chain
      Testnet (chain ID 97), the constructor owner, deployer, receipt, and
      contract address independently.
- [ ] Verify the deployed source using the exact Solidity compiler and
      optimizer settings. The current repository does not automate contract
      verification.
- [x] Configure the reviewed BNB Smart Chain Testnet deployment address in the
      frontend.
- [ ] Verify the app reads the intended Testnet contract.
- [ ] Keep deployment keys and RPC credentials out of commits, screenshots,
      recordings, and shared logs.
- [ ] Evidence / notes:

## Testnet transaction demonstration

- [ ] If a Testnet vault is deployed and configured, use only a test wallet and
      approved Testnet ERC-20 token.
- [ ] Demonstrate owner allowlisting, per-token spending limit, session expiry,
      agent authorization, and revocation using actual confirmed transactions.
- [ ] Demonstrate the agent transfer preflight and inspect token, recipient,
      amount, raw units, network, vault, and session ID before wallet
      confirmation.
- [ ] Capture actual transaction hashes and receipt outcomes from a trusted
      Testnet source; never invent or imply a successful transaction without a
      successful receipt.
- [ ] Show how an unresolved receipt is checked before retrying.
- [ ] Explain that the Activity page is not an event indexer and may remain
      empty even when an actual transaction is confirmed.
- [ ] If no vault is deployed, explicitly state that no live Testnet transaction
      is demonstrated.
- [ ] Evidence / notes:

## Documentation and presentation assets

- [ ] Review the [README](../README.md) against the current implementation.
- [ ] Review the [architecture document](ARCHITECTURE.md) against contract and
      frontend behavior.
- [ ] Rehearse the [demo script](DEMO.md), keeping local-only and
      deployment-dependent features distinct.
- [ ] Capture clear screenshots of the running project without secrets,
      unintended personal information, or fabricated on-chain status.
- [ ] Record and review a demo video; confirm the narration matches the
      configured build and actual transaction evidence.
- [ ] Evidence / notes:

## Official hackathon eligibility and submission rules

Manually verify these against the hackathon organizer's official rules and
submission portal. This checklist does not assert any rule, deadline, or
eligibility condition has been met.

- [ ] Confirm team/member eligibility and any team-size restrictions.
- [ ] Confirm eligible project, repository, framework, chain, and tool
      requirements.
- [ ] Confirm submission deadline and required timezone.
- [ ] Confirm required deliverables and formats (for example repository link,
      project description, demo video, screenshots, or live demo link).
- [ ] Confirm judging criteria, presentation duration, and any required
      deployment or transaction evidence.
- [ ] Confirm open-source, licensing, attribution, and third-party asset
      requirements.
- [ ] Confirm disclosure rules for AI assistance, pre-existing work, or other
      required declarations.
- [ ] Confirm privacy, security, and prohibited-content requirements for
      submitted materials.
- [ ] Save the official rules URL, date checked, and any organizer
      clarification.
- [ ] Evidence / notes:

## Current known blockers

- The vault is deployed on BNB Smart Chain Testnet (chain ID 97) and its
  address is configured in the frontend.
- No live Testnet transaction evidence, screenshots, or demo video are included
  with this documentation change.
- No independent security audit is claimed.
- Official hackathon eligibility and submission requirements still need to be
  checked against the organizer's current rules.
