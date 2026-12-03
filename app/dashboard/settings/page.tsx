import type { Metadata } from "next";
import { DashboardShell } from "@/components/dashboard-shell";
import { SettingsStatus } from "@/components/settings-status";

export const metadata: Metadata = {
  title: "Settings | AgentGuard",
  description:
    "View current AgentGuard wallet, network, and feature availability status.",
};

export default function SettingsPage() {
  return (
    <DashboardShell>
      <SettingsStatus />
    </DashboardShell>
  );
}
