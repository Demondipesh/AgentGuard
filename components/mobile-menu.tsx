"use client";

import { ArrowUpRight, Menu, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

const links = [
  { href: "#approach", label: "Approach" },
  { href: "#how-it-works", label: "How it works" },
  { href: "#principles", label: "Principles" },
  { href: "/dashboard/permissions", label: "Permissions" },
];

export function MobileMenu() {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="mobile-menu">
      <button
        type="button"
        className="mobile-menu-toggle"
        aria-label={isOpen ? "Close navigation menu" : "Open navigation menu"}
        aria-expanded={isOpen}
        aria-controls="mobile-navigation"
        onClick={() => setIsOpen((open) => !open)}
      >
        {isOpen ? <X size={20} /> : <Menu size={20} />}
      </button>
      {isOpen && (
        <nav className="mobile-nav" id="mobile-navigation" aria-label="Mobile navigation">
          {links.map((link) => {
            if (link.href.startsWith("/")) {
              return (
                <Link key={link.href} href={link.href} onClick={() => setIsOpen(false)}>
                  {link.label}
                </Link>
              );
            }

            return (
              <a key={link.href} href={link.href} onClick={() => setIsOpen(false)}>
                {link.label}
              </a>
            );
          })}
          <Link href="/dashboard" onClick={() => setIsOpen(false)}>
            Dashboard preview <ArrowUpRight size={15} />
          </Link>
        </nav>
      )}
    </div>
  );
}
