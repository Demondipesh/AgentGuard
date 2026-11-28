import type { Metadata } from "next";
import {
  ArrowDownRight,
  ArrowUpRight,
  Check,
  Clock3,
  FileClock,
  Fingerprint,
  KeyRound,
  LockKeyhole,
  Plus,
  ShieldCheck,
  Sparkles,
  Wallet,
} from "lucide-react";
import type { ComponentType } from "react";
import { AgentIdentityCard, WalletStatusCard } from "@/components/agent-identity-card";
import { DashboardShell } from "@/components/dashboard-shell";
import { ExecutionVaultCard } from "@/components/execution-vault-card";
import { ExecutionVaultAgentPanel } from "@/components/execution-vault-agent-panel";
import { ExecutionVaultSessionManager } from "@/components/execution-vault-session-manager";
import { ExecutionVaultTokenManager } from "@/components/execution-vault-token-manager";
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

const sampleActivity = [
  {
    icon: ShieldCheck,
    title: "Permission profile created",
    detail: "Example application · Read access",
    marker: "SAMPLE",
    tone: "activity-gold",
  },
  {
    icon: ArrowDownRight,
    title: "Execution access revoked",
    detail: "Example application · Illustrative action",
    marker: "SAMPLE",
    tone: "activity-muted",
  },
  {
    icon: Wallet,
    title: "Wallet identity checked",
    detail: "Example event · No address or transaction",
    marker: "SAMPLE",
    tone: "activity-green",
  },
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

function ActivityCard() {
  return (
    <section className="dashboard-card activity-card" id="activity" aria-labelledby="activity-title">
      <div className="dashboard-card-top">
        <CardHeading eyebrow="Monitor" title="Recent activity" icon={FileClock} titleId="activity-title" />
        <span className="activity-sample-notice"><Clock3 size={13} /> Sample entries · not live events</span>
      </div>
      <div className="activity-list">
        {sampleActivity.map(({ icon: Icon, title, detail, marker, tone }) => (
          <article className="activity-row" key={title}>
            <span className={`activity-icon ${tone}`}><Icon size={15} strokeWidth={1.7} /></span>
            <div className="activity-content">
              <h3>{title}</h3>
              <p>{detail}</p>
            </div>
            <span className="activity-marker">{marker}</span>
          </article>
        ))}
      </div>
      <p className="activity-footnote">
        Sample interface content only. No blockchain events, timestamps, or transaction links are shown.
      </p>
    </section>
  );
}

export default function DashboardPage() {
  return (
    <DashboardShell>
      <div className="dashboard-content">
        <div className="dashboard-welcome">
          <div>
            <p className="dashboard-eyebrow">OVERVIEW <span>/</span> CONTROL CENTER</p>
            <h1>Your control room.</h1>
            <p className="welcome-subtitle">A clear view of identity and access—without assumptions.</p>
          </div>
          <div className="preview-notice"><span /> Identity check live <span className="preview-notice-divider">·</span> Permissions and activity are demos</div>
        </div>

        <div className="dashboard-grid">
          <div className="dashboard-column dashboard-primary-column">
            <AgentIdentityCard />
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
          <ActivityCard />
        </div>
        <p className="dashboard-disclaimer">
          Agent ID ownership, when verified, establishes identity only—it is not a measure of trust or reputation.
        </p>
      </div>
    </DashboardShell>
  );
}
