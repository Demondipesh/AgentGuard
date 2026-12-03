"use client";

import { LayoutDashboard, Network, Shield, Wallet } from "lucide-react";
import Link from "next/link";
import { useAccount } from "wagmi";
import {
  AGENT_GUARD_VAULT_ADDRESS,
  AGENT_GUARD_VAULT_CHAIN_ID,
} from "@/lib/agentguard-vault";
import { AGENT_ID_CHAIN_ID } from "@/lib/agent-id";

function getNetworkLabel(chainId: number | undefined, isConnected: boolean) {
  if (chainId === AGENT_ID_CHAIN_ID) return `BNB Smart Chain Mainnet · ${chainId}`;
  if (chainId === AGENT_GUARD_VAULT_CHAIN_ID) {
    return `BNB Smart Chain Testnet · ${chainId}`;
  }
  if (chainId) return `Unsupported network · Chain ${chainId}`;
  return isConnected ? "Network unavailable" : "Not connected";
}

function shortenAddress(address: string) {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function SettingsStatus() {
  const { address, chainId, isConnected } = useAccount();
  const networkLabel = getNetworkLabel(chainId, isConnected);

  return (
    <main className="dashboard-content status-page-content">
      <div className="dashboard-welcome">
        <div>
          <p className="dashboard-eyebrow">PREFERENCES <span>/</span> STATUS</p>
          <h1>Settings</h1>
          <p className="welcome-subtitle">
            Current connection and feature availability. No hidden network
            switching or signing controls.
          </p>
        </div>
      </div>

      <section className="dashboard-card settings-status-card" aria-labelledby="settings-connection-title">
        <div className="dashboard-card-top">
          <div className="dashboard-card-heading">
            <div className="dashboard-card-heading-icon"><Wallet size={17} /></div>
            <div>
              <p className="dashboard-card-eyebrow">Wallet</p>
              <h2 id="settings-connection-title">Connection status</h2>
            </div>
          </div>
          <span className={`settings-status-badge${isConnected ? " settings-status-connected" : ""}`}>
            {isConnected ? "Connected" : "Not connected"}
          </span>
        </div>
        <dl className="settings-details">
          <div>
            <dt>Account</dt>
            <dd>{address ? <span title={address}>{shortenAddress(address)}</span> : "No wallet connected"}</dd>
          </div>
          <div>
            <dt>Wallet network</dt>
            <dd>{networkLabel}</dd>
          </div>
          <div>
            <dt>Connection control</dt>
            <dd>Use the top-bar Connect or Disconnect button.</dd>
          </div>
        </dl>
        <p className="settings-safety-note">
          Connecting reveals the selected public account only. AgentGuard does
          not request a signature or transaction to connect.
        </p>
      </section>

      <section className="dashboard-card settings-status-card" aria-labelledby="settings-networks-title">
        <div className="dashboard-card-heading">
          <div className="dashboard-card-heading-icon"><Network size={17} /></div>
          <div>
            <p className="dashboard-card-eyebrow">Network scope</p>
            <h2 id="settings-networks-title">Feature availability</h2>
          </div>
        </div>
        <dl className="settings-details">
          <div>
            <dt>Agent ID ownership check</dt>
            <dd>BNB Smart Chain Mainnet · Read-only</dd>
          </div>
          <div>
            <dt>Execution Vault</dt>
            <dd>
              {AGENT_GUARD_VAULT_ADDRESS
                ? `BNB Smart Chain Testnet · Chain ${AGENT_GUARD_VAULT_CHAIN_ID}`
                : "Unavailable · No vault address configured"}
            </dd>
          </div>
          <div>
            <dt>Local permission profiles</dt>
            <dd>Browser-only demo · Not on-chain enforcement</dd>
          </div>
        </dl>
        <div className="settings-links">
          <Link href="/dashboard/permissions">
            <Shield size={14} /> Open demo permission profiles
          </Link>
          <Link href="/dashboard">
            <LayoutDashboard size={14} /> Return to dashboard
          </Link>
        </div>
      </section>
    </main>
  );
}
