import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Blocks,
  Fingerprint,
  LockKeyhole,
  ScanLine,
  ShieldCheck,
  WalletCards,
} from "lucide-react";
import { MobileMenu } from "@/components/mobile-menu";
import Link from "next/link";

const capabilities = [
  {
    icon: Fingerprint,
    number: "01",
    title: "Identity, established",
    description:
      "Use an on-chain Agent ID as an identity anchor. Ownership is a starting point for access—not a claim about trust or reputation.",
  },
  {
    icon: LockKeyhole,
    number: "02",
    title: "Permissions, scoped",
    description:
      "Shape access around an application and the actions it needs. Keep authorization specific, understandable, and revocable.",
  },
  {
    icon: ScanLine,
    number: "03",
    title: "Activity, visible",
    description:
      "Give people a clear view of permission changes and the on-chain evidence behind them, when live integrations are available.",
  },
];

const steps = [
  {
    number: "01",
    title: "Connect your wallet",
    description:
      "Start with the wallet that controls the Agent ID. Your wallet remains in your control.",
  },
  {
    number: "02",
    title: "Confirm the identity",
    description:
      "Check ownership against the official Agent ID contract interface before relying on an identity.",
  },
  {
    number: "03",
    title: "Set the boundaries",
    description:
      "Create app-specific permissions with clear limits, then review or revoke them when you choose.",
  },
];

function Wordmark() {
  return (
    <a className="wordmark" href="#top" aria-label="AgentGuard home">
      <span className="brand-mark" aria-hidden="true">
        <ShieldCheck size={19} strokeWidth={1.8} />
      </span>
      <span>agent<span className="wordmark-light">guard</span></span>
    </a>
  );
}

function Header() {
  return (
    <header className="site-header">
      <div className="header-inner page-shell">
        <Wordmark />
        <nav className="desktop-nav" aria-label="Main navigation">
          <a href="#approach">Approach</a>
          <a href="#how-it-works">How it works</a>
          <a href="#principles">Principles</a>
          <Link href="/dashboard">Dashboard</Link>
        </nav>
        <Link className="header-cta" href="/dashboard">
          Dashboard preview <ArrowUpRight size={15} />
        </Link>
        <MobileMenu />
      </div>
    </header>
  );
}

function Hero() {
  return (
    <section className="hero page-shell" id="top">
      <div className="hero-copy">
        <div className="eyebrow">
          <span className="eyebrow-line" />
          Identity-based access, thoughtfully designed
        </div>
        <h1>
          Your Agent ID.
          <br />
          Your <span className="gold-text">permissions.</span>
          <br />
          Your control.
        </h1>
        <p className="hero-description">
          A clearer way to manage what AI agents can do across decentralized
          applications—grounded in identity, bounded by permission, and always
          in your hands.
        </p>
        <div className="hero-actions">
          <a className="button button-primary" href="#how-it-works">
            See how it works <ArrowRight size={16} />
          </a>
          <a className="text-link" href="#approach">
            Our approach <ArrowDown size={15} />
          </a>
        </div>
        <div className="hero-note">
          <span className="note-dot" />
          Frontend preview · No wallet connection or on-chain actions
        </div>
      </div>

      <div className="hero-visual" aria-label="Illustrative permission model">
        <div className="visual-topline">
          <span>AGENTGUARD / MODEL</span>
          <span>01 — 03</span>
        </div>
        <div className="orbit orbit-outer" />
        <div className="orbit orbit-inner" />
        <div className="identity-node">
          <div className="node-icon"><Fingerprint size={29} strokeWidth={1.4} /></div>
          <span className="node-label">IDENTITY</span>
          <span className="node-value">Agent ID</span>
        </div>
        <div className="connector connector-left" />
        <div className="connector connector-right" />
        <div className="concept-node node-left">
          <span className="concept-node-icon"><WalletCards size={16} /></span>
          <span>OWNER</span>
        </div>
        <div className="concept-node node-right">
          <span className="concept-node-icon"><Blocks size={16} /></span>
          <span>APPLICATION</span>
        </div>
        <div className="visual-caption">
          <span className="caption-mark" />
          <span>Illustrative model <span className="caption-divider">/</span> Not live contract data</span>
        </div>
      </div>
    </section>
  );
}

function Approach() {
  return (
    <section className="approach-section section-shell" id="approach">
      <div className="section-heading">
        <p className="section-kicker">The idea</p>
        <h2>Identity is the beginning.<br /><span>Permission is the boundary.</span></h2>
        <p className="section-intro">
          AgentGuard is being designed to connect an Agent ID to explicit,
          application-specific access—so people can understand and manage the
          scope they authorize.
        </p>
      </div>
      <div className="capability-grid">
        {capabilities.map(({ icon: Icon, number, title, description }) => (
          <article className="capability-card" key={number}>
            <div className="card-topline">
              <span className="card-icon"><Icon size={19} strokeWidth={1.7} /></span>
              <span className="card-number">{number}</span>
            </div>
            <h3>{title}</h3>
            <p>{description}</p>
            <span className="card-rule" />
          </article>
        ))}
      </div>
    </section>
  );
}

function HowItWorks() {
  return (
    <section className="how-section" id="how-it-works">
      <div className="section-shell how-inner">
        <div className="how-heading">
          <p className="section-kicker">A considered flow</p>
          <h2>From identity<br />to <span className="gold-text">intent.</span></h2>
          <p>
            A simple mental model for safer delegation. Each step should be
            explicit, verifiable, and under the owner&apos;s control.
          </p>
          <span className="how-disclaimer">
            Product concept only. Verification and permission features are not
            connected yet.
          </span>
        </div>
        <div className="steps-list">
          {steps.map((step) => (
            <article className="step-row" key={step.number}>
              <span className="step-number">{step.number}</span>
              <div>
                <h3>{step.title}</h3>
                <p>{step.description}</p>
              </div>
              <ArrowUpRight className="step-arrow" size={17} />
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

function Principles() {
  return (
    <section className="principles-section section-shell" id="principles">
      <div className="principles-mark"><ShieldCheck size={23} strokeWidth={1.5} /></div>
      <div className="principles-copy">
        <p className="section-kicker">Built around agency</p>
        <h2>Permission should be<br />clear. Control should be yours.</h2>
      </div>
      <p className="principles-note">
        An Agent ID can help establish identity. It does not establish
        trustworthiness. AgentGuard is designed to keep that distinction—and
        your approval—front and center.
      </p>
    </section>
  );
}

function Footer() {
  return (
    <footer className="site-footer">
      <div className="footer-inner page-shell">
        <Wordmark />
        <p>Your Agent ID. Your Permissions. Your Control.</p>
        <span className="footer-status"><span /> Frontend preview</span>
        <span className="footer-copyright">© 2026 AgentGuard</span>
      </div>
    </footer>
  );
}

export default function Home() {
  return (
    <>
      <Header />
      <main>
        <Hero />
        <Approach />
        <HowItWorks />
        <Principles />
      </main>
      <Footer />
    </>
  );
}
