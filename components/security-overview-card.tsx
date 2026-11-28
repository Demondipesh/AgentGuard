"use client";

import { Fingerprint, LockKeyhole, ShieldAlert, Wallet } from "lucide-react";
import { useAccount } from "wagmi";
import { useAgentIdVerification } from "@/hooks/use-agent-id-verification";

const verificationLabels = {
  "not-connected": "Not checked",
  "unsupported-network": "Unsupported network",
  checking: "Checking",
  detected: "Agent ID detected",
  "not-detected": "No Agent ID detected",
  unavailable: "Unavailable",
} as const;

export function SecurityOverviewCard() {
  const { isConnected } = useAccount();
  const { status } = useAgentIdVerification();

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
        Identity status is read live. Permission controls remain a non-enforced demo.
      </p>
      <ul className="security-list">
        <li><span className="security-list-icon"><Wallet size={14} /></span><span>Wallet connection</span><strong>{isConnected ? "Connected" : "Not connected"}</strong></li>
        <li><span className="security-list-icon"><Fingerprint size={14} /></span><span>Agent ID ownership</span><strong>{verificationLabels[status]}</strong></li>
        <li><span className="security-list-icon"><LockKeyhole size={14} /></span><span>Permission enforcement</span><strong>Not active</strong></li>
      </ul>
    </section>
  );
}
