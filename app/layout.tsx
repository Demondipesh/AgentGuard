import type { Metadata } from "next";
import { Web3Provider } from "@/components/web3-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: "AgentGuard — Your Agent ID. Your Permissions. Your Control.",
  description:
    "A considered approach to identity-based permissions for AI agents and decentralized applications.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        <Web3Provider>{children}</Web3Provider>
      </body>
    </html>
  );
}
