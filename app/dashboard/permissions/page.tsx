import type { Metadata } from "next";
import { PermissionManager } from "@/components/permission-manager";

export const metadata: Metadata = {
  title: "Permissions | AgentGuard",
  description:
    "Create local demo permission profiles. These settings are not enforced on-chain.",
};

export default function PermissionsPage() {
  return <PermissionManager />;
}
