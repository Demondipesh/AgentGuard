import type { Metadata } from "next";
import {
  ArrowUpRight,
  Check,
  Fingerprint,
  KeyRound,
  LockKeyhole,
  Plus,
  Sparkles,
} from "lucide-react";
import type { ComponentType } from "react";
import Link from "next/link";
import { ActivityEmptyState } from "@/components/activity-empty-state";
import { AgentIdAddressLookupCard } from "@/components/agent-id-address-lookup-card";
import { AgentIdentityCard, WalletStatusCard } from "@/components/agent-identity-card";
import { DashboardShell } from "@/components/dashboard-shell";
import { ExecutionVaultCard } from "@/components/execution-vault-card";
import { ExecutionVaultAgentPanel } from "@/components/execution-vault-agent-panel";
import { ExecutionVaultSessionManager } from "@/components/execution-vault-session-manager";
import { ExecutionVaultTokenManager } from "@/components/execution-vault-token-manager";
import { AgentGuardV2StatusPanel } from "@/components/agentguard-v2-status-panel";
import { AgentGuardV2PermissionManagement } from "@/components/agentguard-v2-permission-management";
import { SecurityOverviewCard } from "@/components/security-overview-card";


export const metadata: Metadata = {
  title: "Dashboard | AgentGuard",
  description:
    "AgentGuard dashboard with read-only Agent ID ownership verification and illustrative permission states.",
};

const permissions = [
  { icon: Fingerprint, name: "Read access", state: "Example enabled", style: "permission-demo-on" },
  { icon: ArrowUpRight, name: "Execute actions", state: "Not configured", style: "permission-demo-off" },
  { icon: Plus, name: "Submit requests", state: "Example enabled", style: "permission-demo-on" },
  { icon: KeyRound, name: "Manage permissions", state: "Not configured", style: "permission-demo-off" },
];

function CardHeading({
  eyebrow,
  title,
  icon: Icon,
  titleId,
}: {
  eyebrow?: string;
  title: string;
  icon: ComponentType<{ size?: number; strokeWidth?: number }>;
  titleId?: string;
}) {
  return (
    <div className="dashboard-card-heading">
      <div className="dashboard-card-heading-icon"><Icon size={17} strokeWidth={1.7} /></div>
      <div>
        {eyebrow && <p className="dashboard-card-eyebrow">{eyebrow}</p>}
        <h2 id={titleId}>{title}</h2>
      </div>
    </div>
  );
}

function PermissionCard() {
  return (
    <section className="dashboard-card permission-card" id="permissions" aria-labelledby="permissions-title">
      <div className="dashboard-card-top">
        <CardHeading eyebrow="Access control" title="Permission overview" icon={LockKeyhole} titleId="permissions-title" />
        <span className="sample-label">ILLUSTRATIVE</span>
      </div>
      <p className="card-description">
        Example states only. These permissions are not read from or enforced by a contract.
      </p>
      <ul className="permission-list">
        {permissions.map(({ icon: Icon, name, state, style }) => (
          <li className="permission-row" key={name}>
            <span className="permission-icon"><Icon size={15} strokeWidth={1.7} /></span>
            <span className="permission-name">{name}</span>
            <span className={`permission-state ${style}`}>
              {style === "permission-demo-on" && <Check size={12} />}
              {state}
            </span>
          </li>
        ))}
      </ul>
      <div className="permission-footer">
        <span><Sparkles size={14} /> Demo configuration</span>
        <span>Not enforced</span>
      </div>
    </section>
  );
}

export default function DashboardPage() {
  return (
    <DashboardShell>
      <main className="dashboard-content">
        <div className="dashboard-welcome">
          <div>
            <p className="dashboard-eyebrow">OVERVIEW <span>/</span> CONTROL CENTER</p>
            <h1>Your control room.</h1>
            <p className="welcome-subtitle">
              Connect a wallet to check identity. Agent ID ownership is
              read-only and does not authorize an agent.
            </p>
          </div>
          <div className="preview-notice"><span /> Read-only identity check <span className="preview-notice-divider">·</span> Activity shows recorded events only</div>
        </div>

        <section className="dashboard-start-guide" aria-labelledby="dashboard-start-title">
          <div className="dashboard-start-heading">
            <p className="dashboard-card-eyebrow">FIRST VISIT</p>
            <h2 id="dashboard-start-title">Start with identity; authorization is separate.</h2>
            <p>Use these links to understand the owner and agent steps. Connecting a wallet never authorizes an agent.</p>
          </div>
          <ol className="dashboard-start-links">
            <li><Link href="/dashboard#identity"><span>01</span>Check identity</Link></li>
            <li><Link href="/dashboard#vault-token-manager"><span>02</span>Owner token controls</Link></li>
            <li><Link href="/dashboard#vault-session-manager"><span>03</span>Authorize an agent</Link></li>
            <li><Link href="/dashboard#vault-agent-panel"><span>04</span>Review a transfer</Link></li>
          </ol>
          <p className="dashboard-start-note">
            On BNB Smart Chain Testnet (97), the owner wallet configures tokens,
            limits, and the authorized agent. Owner permissions alone do not
            authorize transfers: the connected wallet must match the on-chain
            authorized agent (including if the owner wallet was separately
            authorized as that agent). Agent ID identity checks run independently
            on BNB Smart Chain Mainnet (56) and are not enforced by the Testnet
            vault. Local permission profiles are demos, not on-chain controls.
          </p>
        </section>

        <div className="dashboard-grid">
          <div className="dashboard-column dashboard-primary-column">
            <AgentIdentityCard />
            <AgentIdAddressLookupCard />
            <ExecutionVaultCard />
            <ExecutionVaultTokenManager />
            <ExecutionVaultSessionManager />
            <ExecutionVaultAgentPanel />
            <PermissionCard />
          </div>
          <div className="dashboard-column dashboard-secondary-column">
            <WalletStatusCard />
            <SecurityOverviewCard />
          </div>
          <ActivityEmptyState />
        </div>
        <AgentGuardV2StatusPanel />
        <AgentGuardV2PermissionManagement />
        <p className="dashboard-disclaimer">
          Agent ID ownership, when verified, establishes identity only—it is not a measure of trust or reputation.
        </p>
      </main>
    </DashboardShell>
  );
}
