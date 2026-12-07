
"use client";

import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Fingerprint,
  LoaderCircle,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { useAccount } from "wagmi";
import {
  AGENT_ID_CHAIN_ID,
  AGENT_ID_DOCUMENTATION_URL,
  AGENT_ID_VERIFICATION_URL,
} from "@/lib/agent-id";
import { useAgentIdVerification } from "@/hooks/use-agent-id-verification";

const statusContent = {
  "not-connected": {
    label: "Not connected",
    description: "Connect a wallet to check Agent ID ownership.",
    icon: Wallet,
  },
  "unsupported-network": {
    label: "Network unsupported",
    description:
      "Switch to BNB Smart Chain Mainnet (56) to verify Agent ID ownership.",
    icon: AlertCircle,
  },
  checking: {
    label: "Checking ownership",
    description:
      "Reading the Agent ID registry on BNB Smart Chain Mainnet (56).",
    icon: LoaderCircle,
  },
  detected: {
    label: "Agent ID detected",
    description: "This wallet holds an Agent ID token. No name is inferred.",
    icon: CheckCircle2,
  },
  "not-detected": {
    label: "No Agent ID detected",
    description: "The registry returned a zero token balance for this wallet.",
    icon: Fingerprint,
  },
  unavailable: {
    label: "Verification unavailable",
    description: "The registry could not be read. Check your connection and retry.",
    icon: AlertCircle,
  },
} as const;

function shortenAddress(address: string) {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function AgentIdentityCard() {
  const { address, chainId, status, error, isRefetching, retry } =
    useAgentIdVerification();
  const content = statusContent[status];
  const StatusIcon = content.icon;
  const network =
    chainId === AGENT_ID_CHAIN_ID
      ? `BNB Smart Chain Mainnet · ${chainId}`
      : chainId
        ? `Chain ID ${chainId} · Unsupported for verification`
        : status === "not-connected"
          ? "Unavailable until wallet connects"
          : "Network unavailable";

  return (
    <section
      className="dashboard-card identity-card"
      id="identity"
      aria-labelledby="identity-title"
    >
      <div className="dashboard-card-top">
        <div className="dashboard-card-heading">
          <div className="dashboard-card-heading-icon">
            <Fingerprint size={17} strokeWidth={1.7} />
          </div>
          <div>
            <p className="dashboard-card-eyebrow">Identity</p>
            <h2 id="identity-title">Agent identity</h2>
          </div>
        </div>
        <span className="live-read-tag"><span /> On-chain read</span>
      </div>

      <div className={`identity-empty identity-state-${status}`} aria-live="polite">
        <div className="identity-emblem">
          <StatusIcon
            className={status === "checking" ? "verification-spinner" : ""}
            size={27}
            strokeWidth={1.5}
          />
        </div>
        <div className="identity-copy">
          <h3>{content.label}</h3>
          <p>{content.description}</p>
        </div>
        {status === "unavailable" && (
          <button
            className="verification-retry"
            type="button"
            aria-label="Retry Agent ID ownership check"
            disabled={isRefetching}
            onClick={() => void retry()}
          >
            <RefreshCw size={14} className={isRefetching ? "verification-spinner" : ""} />
            Retry
          </button>
        )}
      </div>

      <div className="identity-details">
        <div className="identity-detail">
          <span className="detail-label">Wallet address</span>
          <span className={`detail-value${address ? " detail-connected" : " detail-unavailable"}`}>
            <span className="status-dot" />
            {address ? (
              <span title={address}>{shortenAddress(address)}</span>
            ) : (
              "Not connected"
            )}
          </span>
        </div>
        <div className="identity-detail">
          <span className="detail-label">Network</span>
          <span className={`detail-value${chainId === AGENT_ID_CHAIN_ID ? " detail-connected" : " detail-unavailable"}`}>
            <span className="status-dot" />
            {network}
          </span>
        </div>
      </div>

      {status === "unavailable" && error && (
        <p className="verification-error" role="status">
          Ownership status is unknown because the registry read failed. Retry when your RPC connection is available.
        </p>
      )}
      <p className="card-footnote">
        Read-only ERC-721 balance check against the official Agent ID registry
        on BNB Smart Chain Mainnet (56). Vault permissions and execution operate
        separately on BNB Smart Chain Testnet (97); the Testnet vault does not
        enforce Mainnet Agent ID ownership. Ownership indicates identity only;
        it does not authorize vault access, prove trust, or establish reputation.
      </p>
      <div className="identity-source-links">
        <a href={AGENT_ID_DOCUMENTATION_URL} target="_blank" rel="noreferrer">
          Official guide <ExternalLink size={11} />
        </a>
        <a href={AGENT_ID_VERIFICATION_URL} target="_blank" rel="noreferrer">
          Verified ABI <ExternalLink size={11} />
        </a>
      </div>
    </section>
  );
}

export function WalletStatusCard() {
  const { address, chainId, isConnected } = useAccount();
  const networkName =
    chainId === AGENT_ID_CHAIN_ID
      ? "BNB Smart Chain Mainnet"
      : chainId === 97
        ? "BNB Smart Chain Testnet"
        : chainId
          ? `Unsupported network · Chain ${chainId}`
          : isConnected
            ? "Network unavailable"
            : "Not connected";

  return (
    <section className="dashboard-card wallet-card" aria-labelledby="wallet-title">
      <div className="dashboard-card-heading">
        <div className="dashboard-card-heading-icon">
          <Wallet size={17} strokeWidth={1.7} />
        </div>
        <div>
          <p className="dashboard-card-eyebrow">Connection</p>
          <h2 id="wallet-title">Wallet status</h2>
        </div>
      </div>
      <div className="wallet-status-display">
        <span className={`wallet-status-indicator${isConnected ? " wallet-status-connected" : ""}`} />
        <div>
          <h3>{isConnected ? "Connected" : "Not connected"}</h3>
          <p>{address ? shortenAddress(address) : "Connect from the top navigation to continue."}</p>
        </div>
      </div>
      <div className="wallet-network-detail">
        <ShieldCheck size={14} />
        <span>{networkName}{chainId ? ` · ${chainId}` : ""}</span>
      </div>
    </section>
  );
}
