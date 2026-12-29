# Cirkit brand rollout and launch pack

Status: local brand rollout complete; production go-live is NOT cleared. Date: 28 December 2026. This document does not authorize production deployment, DNS changes, indexing or sending messages.

## Identity and assets

- Official name: Cirkit; tagline: Prototype before you build.
- Approved Circuit Interlock identity; PCB Emerald palette; Inter and JetBrains Mono.
- Brand source files: design-assets/originals/brand/final/.
- Browser icon: public/favicon.svg; PNG touch and install icons: public/assets/brand/; outlined logo/mark SVGs in the same folder.
- Share cards: /share/home and the 14 public page-specific /share/ routes, generated at 1200 x 630 from real archived product imagery and the approved mark.
- Marketing image: design-assets/originals/brand/launch/social-preview.png is the exact home share image emitted by the local production build. Its embedded editor screenshot predates the rebrand; replace archived showcase originals with new captures from disposable staging projects, then run assets:optimize. Do not invent product screenshots or display personal profiles.
- Legacy CircuitBench storage keys, drag data types and internal button variant names are intentionally not renamed; saved settings and existing interactions depend on them.

## Launch copy (drafts, not published)

### Short product description
Cirkit is a browser-based electronics design and simulation workbench for makers, students and hobbyists. Design circuits, explore modeled behavior, inspect schematics and return to saved projects.

### Launch announcement (LinkedIn/community)
Meet Cirkit — prototype before you build.

Cirkit brings visual circuit wiring, live simulation, schematic inspection, parts lists and guided learning into one browser-based electronics workbench. Start with a simple LED circuit, explore a voltage divider, or build a project of your own.

Try the interactive demo and, once the public release is approved, create an account to save your work.

Intended launch URL: https://cirkit.heymahesh.in

### Short launch caption
Build circuits. Test them live. Cirkit helps you explore electronics in your browser before working with physical components.

### Profile bio
Browser-based electronics design and simulation for makers, students and hobbyists. Prototype before you build.

Use the launch URL only once HTTPS, access and release approval are verified. Disclose that the simulator models behavior and does not certify physical hardware safety; support varies by component and board. Do not announce beta access, pricing, benchmarks, partnerships or user counts without evidence.

## Go/no-go checklist

### Brand and content (local)
- [x] Approved logo, favicon, Apple/PWA assets, maskable icon and color system.
- [x] Primary conversion copy, app onboarding labels, public About page and error recovery.
- [x] Remove the unapproved example domain from visible authentication copy.
- [x] Build 15 branded social share cards and verify PNG dimensions.
- [ ] Capture current editor/schematic/parts/library screenshots with a disposable staging account; optimize and verify images.
- [ ] Confirm trademark/domain rights and asset provenance; the owner chose the name but this audit is not clearance.

### Functionality / accessibility / performance
- [x] Local Webpack production build, TypeScript and static asset check.
- [x] Local HTTP SEO smoke checks in staging-locked and indexing-enabled modes with disposable config.
- [x] Source ESLint completed (0 errors, 1 existing `no-img-element` warning in the circuit 404 view).
- [ ] Test signup, verification email, login, project creation, simulation, save/resume, sharing, export and deletion with two disposable staging accounts; never test with real user data.
- [ ] Inspect current desktop/mobile layouts and keyboard/screen-reader interaction. Isolated headless Chrome could not expose its debug socket in this run.
- [ ] Repeat firmware integration and broad source tests on Linux; Passing tests on the intended deployment toolchain is a release gate.
- [ ] Broad source run on 28 December: 361 passed, 22 failed, 3 skipped (386 total; 63 passing files, 5 failing files). Visible AVR and Pico compiler failures include Windows `Illegal System DLL Relocation`. Review the full failing suites on the intended Linux toolchain; this is not a green release test.
- [ ] Run live Lighthouse on staging and record accessibility, LCP, CLS and lab TBT; do not claim field metrics before measurement.

### Technical and operational blockers
- [ ] Follow launch-readiness.md, production-compiler-isolation.md and wsl-launch-verification.md; confirm actual rootless compiler isolation, schema migration, backup/restore, deployment health, HTTPS and reverse proxy.
- [ ] Refresh dependency audit and address findings with tested updates; this run could not resolve registry.npmjs.org, so the previously recorded audit findings have not been cleared.
- [ ] Confirm privacy, consent, cookie inventory and child privacy review in line with existing launch gates; approve policy text with a qualified reviewer.
- [ ] Confirm actual sending domain, SPF/DKIM/DMARC, support inbox, monitoring alerts, rate limits and incident/rollback ownership.
- [ ] Approve deployment target and version, take/verify backup, execute staging rehearsal, then explicitly approve production publication. Keep indexing disabled until operational/legal approval; verify live canonical and sitemap only after go-live.
- [ ] Verify Search Console access and submit sitemap only after release approval. Do not trigger IndexNow or update external accounts during local smoke tests.
- [ ] Approve privacy-respecting measurement plan; no analytics or trackers were added. Establish baseline and validate events before reporting conversion rates.

## First four weeks after approved launch

| Week | Action | Measure / evidence |
| --- | --- | --- |
| 1 | Verify live HTTPS, sitemap, public/private indexing boundaries, signup email delivery and error reports. | Successful smoke checks; Search Console coverage; actual signup completion. |
| 2 | Publish the launch announcement and one tutorial with a real current product example. | Demo engagement, registrations and completed first projects. |
| 3 | Ask willing makers and students for structured feedback on first-circuit experience; fix the top verified friction. | Documented feedback and first-simulation completion, no invented reviews. |
| 4 | Review consented analytics and Search Console, compare engagement with baseline and prioritize next improvements. | Observed visits, CTA engagement, successful signup, first project and first simulation. |

## Rollback approach

Preserve the previous release image/revision, verify migration compatibility and take an authorized pre-deploy database backup before any production change. If availability or authentication degrades, stop promotion and restore the approved previous application revision using the operator runbook; never roll back database state blindly. Keep DNS and search indexing unchanged while investigating. Record release version, owner, health results and remediation.

Cross-references: docs/brand-messaging.md, docs/launch-readiness.md, docs/seo-launch.md, docs/wsl-launch-verification.md, docs/asset-management.md.

