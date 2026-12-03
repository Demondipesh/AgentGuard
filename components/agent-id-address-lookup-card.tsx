
"use client";

import { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Fingerprint,
  LoaderCircle,
  RefreshCw,
  Search,
} from "lucide-react";
import { useAgentIdAddressLookup } from "@/hooks/use-agent-id-address-lookup";

function shortenAddress(address: string) {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function AgentIdAddressLookupCard() {
  const [input, setInput] = useState("");
  const [submittedAddress, setSubmittedAddress] = useState("");

  const lookup = useAgentIdAddressLookup(submittedAddress);

  function verifyAddress() {
    setSubmittedAddress(input.trim());
  }

  const statusContent = {
    idle: {
      label: "Address not submitted",
      description: "Enter a public wallet address to check Agent ID ownership.",
      icon: Search,
    },
    invalid: {
      label: "Invalid address",
      description: "Enter a valid EVM wallet address.",
      icon: AlertCircle,
    },
    checking: {
      label: "Checking ownership",
      description: "Reading the official Agent ID registry on BNB Mainnet.",
      icon: LoaderCircle,
    },
    detected: {
      label: "Agent ID detected",
      description: "This address holds at least one Agent ID token.",
      icon: CheckCircle2,
    },
    "not-detected": {
      label: "No Agent ID detected",
      description: "The registry returned a zero token balance for this address.",
      icon: Fingerprint,
    },
    unavailable: {
      label: "Verification unavailable",
      description: "The registry could not be read. Check the connection and retry.",
      icon: AlertCircle,
    },
  } as const;

  const content = statusContent[lookup.status];
  const StatusIcon = content.icon;

  return (
    <section
      className="dashboard-card identity-card"
      aria-labelledby="address-lookup-title"
    >
      <div className="dashboard-card-top">
        <div className="dashboard-card-heading">
          <div className="dashboard-card-heading-icon">
            <Search size={17} strokeWidth={1.7} />
          </div>
          <div>
            <p className="dashboard-card-eyebrow">Independent lookup</p>
            <h2 id="address-lookup-title">Agent ID address check</h2>
          </div>
        </div>
        <span className="live-read-tag"><span /> Read-only</span>
      </div>

      <p className="card-footnote">
        Check another public wallet address without connecting it or changing
        your currently connected wallet.
      </p>

      <label className="detail-label" htmlFor="agent-id-lookup-address">
        Public wallet address
      </label>

      <div className="agent-id-lookup-input">
        <input
          id="agent-id-lookup-address"
          type="text"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="0x..."
          autoComplete="off"
          spellCheck={false}
        />
        <button
          type="button"
          onClick={verifyAddress}
          disabled={!input.trim() || lookup.status === "checking"}
        >
          <Search size={14} />
          Verify
        </button>
      </div>

      {submittedAddress && (
        <div className={`identity-empty identity-state-${lookup.status}`} aria-live="polite">
          <div className="identity-emblem">
            <StatusIcon
              className={lookup.status === "checking" ? "verification-spinner" : ""}
              size={25}
              strokeWidth={1.5}
            />
          </div>
          <div className="identity-copy">
            <h3>{content.label}</h3>
            <p>{content.description}</p>
          </div>

          {lookup.status === "unavailable" && (
            <button
              className="verification-retry"
              type="button"
              disabled={lookup.isRefetching}
              onClick={() => void lookup.retry()}
            >
              <RefreshCw
                size={14}
                className={lookup.isRefetching ? "verification-spinner" : ""}
              />
              Retry
            </button>
          )}
        </div>
      )}

      {submittedAddress && lookup.status !== "invalid" && (
        <div className="identity-details">
          <div className="identity-detail">
            <span className="detail-label">Checked address</span>
            <span className="detail-value detail-connected" title={submittedAddress}>
              {shortenAddress(submittedAddress)}
            </span>
          </div>
          <div className="identity-detail">
            <span className="detail-label">Network</span>
            <span className="detail-value detail-connected">
              BNB Smart Chain Mainnet · 56
            </span>
          </div>
          {lookup.balance !== undefined && (
            <div className="identity-detail">
              <span className="detail-label">Token balance</span>
              <span className="detail-value detail-connected">
                {lookup.balance.toString()}
              </span>
            </div>
          )}
        </div>
      )}

      <p className="card-footnote">
        Ownership verification only. This lookup does not establish trust,
        reputation, spending authority, or vault ownership.
      </p>
    </section>
  );
}
