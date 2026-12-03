"use client";

import { Fingerprint, LockKeyhole, ShieldAlert, Wallet } from "lucide-react";
import { useAccount } from "wagmi";
import { useAgentIdVerification } from "@/hooks/use-agent-id-verification";
import { useAgentGuardVault } from "@/hooks/use-agentguard-vault";
import {
  getVaultSessionStatus,
  type VaultSessionStatus,
} from "@/lib/vault-session-management";

const verificationLabels = {
  "not-connected": "Not checked",
  "unsupported-network": "Unsupported network",
  checking: "Checking",
  detected: "Agent ID detected",
  "not-detected": "No Agent ID detected",
  unavailable: "Unavailable",
} as const;

const sessionLabels: Record<VaultSessionStatus, string> = {
  "not-authorized": "No agent authorized",
  active: "Active",
  expired: "Expired",
  revoked: "Revoked",
  unknown: "Status unavailable",
};

export function SecurityOverviewCard() {
  const { isConnected } = useAccount();
  const { status } = useAgentIdVerification();
  const vault = useAgentGuardVault();
  const vaultSessionStatus =
    vault.status === "ready"
      ? getVaultSessionStatus({
          authorizedAgent: vault.authorizedAgent,
          permissionActive: vault.permissionActive,
          permissionExpiresAt: vault.permissionExpiresAt,
          onChainTimestamp: vault.blockTimestamp,
        })
      : undefined;
  const vaultEnforcementStatus =
    vault.status === "not-configured"
      ? "Not configured"
      : vault.status === "disconnected"
        ? "Connect wallet"
        : vault.status === "unsupported-network"
          ? "Testnet only"
          : vault.status === "checking"
            ? "Checking"
            : vault.status === "read-error"
              ? "Read unavailable"
              : sessionLabels[vaultSessionStatus ?? "unknown"];

  return (
    <section className="dashboard-card security-card" aria-labelledby="security-title">
      <div className="dashboard-card-top">
        <div className="dashboard-card-heading">
          <div className="dashboard-card-heading-icon"><ShieldAlert size={17} strokeWidth={1.7} /></div>
          <div>
            <p className="dashboard-card-eyebrow">Readiness</p>
            <h2 id="security-title">Security overview</h2>
          </div>
        </div>
        <span className="security-neutral">Read-only</span>
      </div>
      <p className="card-description">
        Agent ID ownership is a read-only identity check. Local profiles are
        simulations; vault status is read when a wallet is connected on Testnet
        and a vault address is configured.
      </p>
      <ul className="security-list">
        <li><span className="security-list-icon"><Wallet size={14} /></span><span>Wallet connection</span><strong>{isConnected ? "Connected" : "Not connected"}</strong></li>
        <li><span className="security-list-icon"><Fingerprint size={14} /></span><span>Agent ID ownership</span><strong>{verificationLabels[status]}</strong></li>
        <li><span className="security-list-icon"><LockKeyhole size={14} /></span><span>Testnet vault permission</span><strong>{vaultEnforcementStatus}</strong></li>
      </ul>
    </section>
  );
}
