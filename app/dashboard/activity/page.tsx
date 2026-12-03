import type { Metadata } from "next";
import { ActivityEmptyState } from "@/components/activity-empty-state";
import { DashboardShell } from "@/components/dashboard-shell";

export const metadata: Metadata = {
  title: "Activity | AgentGuard",
  description:
    "Review AgentGuard activity. No local activity log or on-chain event index is currently configured.",
};

export default function ActivityPage() {
  return (
    <DashboardShell>
      <main className="dashboard-content status-page-content">
        <div className="dashboard-welcome">
          <div>
            <p className="dashboard-eyebrow">MONITOR <span>/</span> HISTORY</p>
            <h1>Activity</h1>
            <p className="welcome-subtitle">
              Only recorded events belong here. No sample transactions or
              inferred activity are shown.
            </p>
          </div>
        </div>
        <ActivityEmptyState />
      </main>
    </DashboardShell>
  );
}
