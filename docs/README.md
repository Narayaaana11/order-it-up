# Order It Up Documentation Index

Welcome to the internal engineering documentation for **Order It Up**. This directory houses architecture specifications, operational runbooks, and design audits.

---

## 🧭 Core Documentation

- **[Architecture & Team Developer Guide](ARCHITECTURE_AND_TEAM_GUIDE.md)**: **START HERE.** The comprehensive guide for engineering teammates covering system architecture, multi-port topology (`:3001`, `:3002`, `:3003`), database migration invariants (`v1` → `v101`), multi-agent restaurant workflows, offline-first sync engine, local development, and testing conventions.
- **[Production Status](PRODUCTION_STATUS.md)**: Status of production environments, components, and health gates.
- **[Production Readiness Master Plan](PRODUCTION_READINESS_MASTER_PLAN.md)**: Master roadmap covering testing, security, performance, and scaling milestones.
- **[Production Release Runbook](PRODUCTION_RELEASE_RUNBOOK.md)**: Deployment steps, pre-flight checklists, release commands, and rollback procedures.
- **[Product Surface Audit & Acceptance](PRODUCT_SURFACE_AUDIT_AND_ACCEPTANCE.md)**: Comprehensive surface audit of POS, KDS, Cloud Portal, and Mobile companions.
- **[Security Bootstrap & Webhooks](SECURITY_BOOTSTRAP_AND_WEBHOOKS.md)**: Security specifications for tokens, secret keys, webhook signatures, and aggregator auth.
- **[Cloud D1 Baseline Reconciliation](CLOUD_D1_BASELINE_RECONCILIATION.md)**: Cloudflare D1 schema migrations, synthetic baseline testing, and rehearsal checks.
- **[Cloud Platform Admin & Subscriptions](CLOUD_PLATFORM_ADMIN_AND_SUBSCRIPTIONS.md)**: SaaS tenancy, subscription payment verification, and billing tiers.
- **[Mobile & Cloud Surface Matrix](MOBILE_CLOUD_SURFACE_MATRIX.md)**: Feature parity matrix across Desktop Electron, Web Cloud, Flutter Mobile, and Capacitor Tablet.
- **[User Access Guide](user-access-guide.md)**: Seed credentials, operator personas, and PIN authentication rules (also see [users.md](../users.md)).
- **[End-to-End free-for.dev Toolkit](FREE_FOR_DEV_TOOLKIT.md)**: Curated catalog of free-tier cloud, CI/CD, security, observability, mobile, AI, and support services mapped to Order It Up's architecture and production blockers.
- **[Free-Tier Setup Runbook](FREE_TIER_SETUP_RUNBOOK.md)**: Step-by-step guide for configuring Resend/Brevo, R2/B2 backups, Healthchecks.io, Sentry/GlitchTip, Aptabase/PostHog, GrowthBook, Langfuse, and Codemagic/Semgrep CI.

---

## 🏛️ Invariant Documents & Rules

- **[Developer Guide & Safety Invariants](../AGENTS.md)**: Working rules, code conventions, PR practices, and quality standards.
- **[Multi-Agent Operational Specifications](../agents.md)**: Six operational restaurant personas and device flows.
- **[Order It Up AI — Repository Mapping & Implementation Spec](AI_REPOSITORY_MAPPING.md)**: Feature-by-feature mapping of Modules A–N and Super Admin HQ (`HQ01`–`HQ24`) to endpoints, SQLite/D1 schemas, UI, and tests.
