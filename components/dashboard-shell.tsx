"use client";

import {
  Activity,
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  Fingerprint,
  LayoutDashboard,
  Menu,
  Settings2,
  Shield,
  Wallet,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useAccount, useConnect, useDisconnect } from "wagmi";
import { AGENT_GUARD_VAULT_CHAIN_ID } from "@/lib/agentguard-vault";
import { AGENT_ID_CHAIN_ID } from "@/lib/agent-id";

const navigation = [
  { label: "Overview", href: "/dashboard", icon: LayoutDashboard, activePath: "/dashboard" },
  { label: "Agent Identity", href: "/dashboard#identity", icon: Fingerprint, activePath: "/dashboard", activeHash: "#identity" },
  { label: "Permissions", href: "/dashboard/permissions", icon: Shield, activePath: "/dashboard/permissions" },
  { label: "Activity", href: "/dashboard/activity", icon: Activity, activePath: "/dashboard/activity" },
  { label: "Settings", href: "/dashboard/settings", icon: Settings2, activePath: "/dashboard/settings" },
  { label: "Documentation", href: "/#how-it-works", icon: BookOpen },
];

function subscribeToHashChange(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  window.addEventListener("popstate", onChange);
  return () => {
    window.removeEventListener("hashchange", onChange);
    window.removeEventListener("popstate", onChange);
  };
}

function getCurrentHash() {
  return window.location.hash;
}

function getServerHash() {
  return "";
}

export function DashboardShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const currentHash = useSyncExternalStore(
    subscribeToHashChange,
    getCurrentHash,
    getServerHash,
  );
  const pageTitle =
    pathname === "/dashboard/permissions"
      ? "Permissions"
      : pathname === "/dashboard/activity"
        ? "Activity"
        : pathname === "/dashboard/settings"
          ? "Settings"
          : "Overview";
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [connectionNotice, setConnectionNotice] = useState(false);
  const [connectionMessage, setConnectionMessage] = useState("");
  const [connectorMenuOpen, setConnectorMenuOpen] = useState(false);
  const sidebarRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const sidebarWasOpen = useRef(false);
  const { address, chainId, isConnected } = useAccount();
  const { connectors, connect, isPending, error: connectError } = useConnect();
  const { disconnect, isPending: isDisconnecting } = useDisconnect();

  const closeSidebar = () => setSidebarOpen(false);
  const discoveredConnectors = connectors.filter((connector) => connector.rdns);
  const availableConnectors = discoveredConnectors.length
    ? discoveredConnectors
    : connectors;
  const networkLabel = chainId
    ? `${chainId === AGENT_ID_CHAIN_ID ? "BNB Smart Chain Mainnet" : chainId === AGENT_GUARD_VAULT_CHAIN_ID ? "BNB Smart Chain Testnet" : "Unsupported network"} · ${chainId}`
    : isConnected
      ? "Network unavailable"
      : "Network · Not connected";
  const isSupportedNetwork =
    chainId === AGENT_ID_CHAIN_ID || chainId === AGENT_GUARD_VAULT_CHAIN_ID;

  const connectWallet = (connector: (typeof connectors)[number]) => {
    setConnectionNotice(true);
    setConnectorMenuOpen(false);
    setConnectionMessage("Approve the connection request in your wallet. No signature or transaction is requested.");
    connect({ connector });
  };

  const handleWalletAction = () => {
    if (isConnected) {
      disconnect();
      setConnectionMessage("Wallet disconnected.");
      setConnectionNotice(true);
      setConnectorMenuOpen(false);
    } else if (availableConnectors.length > 1) {
      setConnectorMenuOpen((open) => !open);
    } else if (availableConnectors[0]) {
      connectWallet(availableConnectors[0]);
    } else {
      setConnectionMessage("No compatible injected wallet was found. Install MetaMask or another EVM wallet.");
      setConnectionNotice(true);
    }
  };

  const shortAddress = address
    ? `${address.slice(0, 6)}…${address.slice(-4)}`
    : undefined;

  useEffect(() => {
    if (!sidebarOpen) {
      if (sidebarWasOpen.current) {
        menuButtonRef.current?.focus();
        sidebarWasOpen.current = false;
      }
      return;
    }

    sidebarWasOpen.current = true;
    const sidebar = sidebarRef.current;
    const focusable = sidebar?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled])',
    );
    const focusTimer = window.setTimeout(
      () => sidebar?.querySelector<HTMLElement>(".dashboard-nav-link")?.focus(),
      200,
    );

    const handleSidebarKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSidebarOpen(false);
        return;
      }
      if (event.key !== "Tab" || !focusable?.length) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!sidebar?.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleSidebarKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", handleSidebarKeyDown);
    };
  }, [sidebarOpen]);

  return (
    <div className="dashboard-layout">
      {sidebarOpen && (
        <button
          type="button"
          className="dashboard-sidebar-backdrop"
          aria-label="Close navigation menu"
          onClick={closeSidebar}
        />
      )}
      <aside
        ref={sidebarRef}
        id="dashboard-sidebar"
        aria-label="Dashboard sidebar"
        className={`dashboard-sidebar${sidebarOpen ? " dashboard-sidebar-open" : ""}`}
      >
        <Link className="dashboard-brand" href="/" aria-label="AgentGuard home">
          <span className="dashboard-brand-mark"><Shield size={18} strokeWidth={1.8} /></span>
          <span className="dashboard-brand-name">agent<span>guard</span></span>
        </Link>
        <div className="sidebar-section-label">WORKSPACE</div>
        <nav className="dashboard-nav" aria-label="Dashboard navigation">
          {navigation.map(({ label, href, icon: Icon, activePath, activeHash }) => {
            const active =
              activePath === pathname &&
              (activeHash
                ? currentHash === activeHash
                : activePath !== "/dashboard" || currentHash !== "#identity");
            return (
              <Link
                className={`dashboard-nav-link${active ? " dashboard-nav-active" : ""}`}
                href={href}
                key={label}
                aria-current={
                  active ? (activeHash ? "location" : "page") : undefined
                }
                title={label}
                onClick={closeSidebar}
              >
                <Icon size={17} strokeWidth={1.7} />
                <span>{label}</span>
                {active && <span className="nav-active-mark" />}
              </Link>
            );
          })}
        </nav>
        <div className="sidebar-spacer" />
        <Link className="sidebar-doc-link" href="/#how-it-works" onClick={closeSidebar}>
          <span className="sidebar-doc-icon"><BookOpen size={16} /></span>
          <span><strong>New to AgentGuard?</strong><small>Explore how it works</small></span>
          <ArrowUpRight size={14} />
        </Link>
        <div className="sidebar-footer">
          <span className="sidebar-footer-mark"><Wallet size={15} /></span>
          <span className="sidebar-wallet-copy">
            <strong>Wallet</strong>
            <small>{isConnected && shortAddress ? shortAddress : "Not connected"}</small>
          </span>
          <span className={`sidebar-connection-dot${isConnected ? " sidebar-connected-dot" : ""}`} />
        </div>
      </aside>

      <div className="dashboard-main">
        <header className="dashboard-topbar">
          <div className="dashboard-topbar-title">
            <button
              ref={menuButtonRef}
              type="button"
              className="dashboard-mobile-menu"
              aria-label={sidebarOpen ? "Close navigation menu" : "Open navigation menu"}
              aria-expanded={sidebarOpen}
              aria-controls="dashboard-sidebar"
              onClick={() => setSidebarOpen((open) => !open)}
            >
              {sidebarOpen ? <X size={19} /> : <Menu size={19} />}
            </button>
            <span className="topbar-page-context">Dashboard</span>
            <ChevronRight className="topbar-chevron" size={14} />
            <span className="topbar-page-title">{pageTitle}</span>
          </div>
          <div className="dashboard-topbar-actions">
            <span className={`network-indicator${isConnected && chainId && !isSupportedNetwork ? " network-unsupported" : ""}${isConnected && isSupportedNetwork ? " network-supported" : ""}`}>
              <span className="network-dot" />
              {networkLabel}
              {chainId === AGENT_GUARD_VAULT_CHAIN_ID && (
                <span className="network-unconnected">· Agent ID check on Mainnet</span>
              )}
              {chainId === AGENT_ID_CHAIN_ID && (
                <span className="network-unconnected">· Vault actions on Testnet</span>
              )}
              {chainId && !isSupportedNetwork && (
                <span className="network-unconnected">· App features unavailable</span>
              )}
            </span>
            <button
              type="button"
              className={`dashboard-connect-button${isConnected ? " dashboard-disconnect-button" : ""}`}
              aria-label={isConnected ? `Disconnect wallet ${shortAddress ?? ""}` : "Connect wallet"}
              aria-expanded={connectorMenuOpen}
              aria-controls="wallet-connector-menu"
              onClick={handleWalletAction}
              disabled={isPending || isDisconnecting}
            >
              <Wallet size={15} />
              {isPending ? "Connecting…" : isConnected ? "Disconnect" : "Connect wallet"}
            </button>
            {connectorMenuOpen && (
              <div className="wallet-connector-menu" id="wallet-connector-menu" role="group" aria-label="Choose an injected wallet">
                <p>Choose wallet</p>
                {availableConnectors.map((connector) => (
                  <button
                    key={connector.uid}
                    type="button"
                    onClick={() => connectWallet(connector)}
                  >
                    {connector.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        </header>
        {connectionNotice && (
          <div className="connection-notice" role="status">
            <Wallet size={15} />
            <span>
              {connectError?.message ??
                (isConnected && shortAddress
                  ? `Wallet connected: ${shortAddress}. No signature or transaction was requested.`
                  : connectionMessage)}
            </span>
            <button type="button" aria-label="Dismiss message" onClick={() => setConnectionNotice(false)}><X size={15} /></button>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
