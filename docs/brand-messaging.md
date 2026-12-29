# Cirkit brand messaging and product experience

## Phase 3 decision

Cirkit is the browser-based electronics workbench for makers, students and hobbyists who want to understand a circuit before building it with physical components. The promise is **Prototype before you build.** The name, Circuit Interlock mark and PCB Emerald palette from Phases 1–2 remain unchanged.

| Element | Approved working direction |
| --- | --- |
| Category | Online circuit simulator and electronics design workbench |
| Homepage headline | Build circuits. Test them live. |
| Primary conversion | Create free account |
| Lower-commitment action | Try the demo |
| Returning user action | Open workspace |
| Social/SEO description | Use BRAND_DESCRIPTION in src/lib/brand.ts |
| Tagline | Prototype before you build. |

## Audience and message pillars

- Makers: assemble a circuit, experiment with component values and inspect modeled results before buying or wiring parts.
- Students: connect theory with virtual measurements, starter circuits and tutorials.
- Firmware developers: explore supported microcontroller boards and firmware workflows. Peripheral and compiler support vary by board and deployment; do not claim complete hardware equivalence.

Three pillars: **Build** (visual wiring and component library), **Simulate** (modeled behavior, readings and warnings), **Understand** (schematics, parts lists, tutorials and revisiting saved projects).

## Voice and terminology

Precise, approachable, practical; never patronizing or hype-driven. Use short sentences and direct verbs. Use sentence case in buttons. Prefer "component", "circuit", "project", "workspace", "schematic", "simulation" and "template" over inconsistent synonyms. Use "sign in" as a verb and "sign-in" as a noun or adjective. Use "Create free account" for public signup actions and "Create account" for the form submission; do not imply the demo requires registration.

| Situation | Preferred | Avoid |
| --- | --- | --- |
| Public CTA | Create free account | Start building free / Join the bench |
| First project | Build your first circuit | Nothing here |
| Authentication | Check your inbox / Sign in to Cirkit | Verify your pass |
| Simulation | Simulation warnings | Guaranteed safety / exact physical behavior |
| Failure | What could not load, what to do next | Blame, technical jargon or unverified cause |

## Product experience

Visitor -> interactive demo or public tutorial -> account creation -> workspace -> blank project or template -> wire components -> simulate -> inspect schematic/parts -> revisit or share deliberately. The public demo is a demonstration, not a guest project editor. Signed-in project state and permissions are unchanged by this phase. Preserve actual alerts, error references, and potential unsaved-change warnings.

## Claim boundaries

Component count and available starter examples are derived from current registries. Screenshots and interactive examples illustrate functionality, not customer adoption. Do not imply complete peripheral support, safety certification, exact hardware reproduction, unlimited service, or simulated measurement guarantees. Avoid fabricated testimonials, usage numbers, competitors' claims, or a founder story. Keep pricing claims limited to existing account signup; no unsupported commercial guarantees.

## Conversion evaluation (not measured yet)

Keep the organic title and canonical/indexing behavior unchanged. When traffic is sufficient, compare the current headline with:
- Outcome: "Prototype before you build." Hypothesis: clearer connection to the user's ultimate task.
- Specificity: "Design and simulate circuits online." Hypothesis: clearer category for first-time visitors.
- Experimentation: "Test your circuit before wiring it." Hypothesis: helps visitors understand the value immediately.

Test one change at a time using comparable traffic. Track demo engagement, signup completion, creation of first project, and first simulation start. No experiment or new tracking has been installed; the figures must come from future opt-in measurement, not estimates. Judge conversion using actual completed actions rather than page clicks alone.

## Implementation

Homepage and scroll story, public demo CTA, About and tutorial CTA, SEO description, auth and first-project states, error recovery copy, and brand consistency tests. No changes to simulator engines, account flows, privacy settings or existing routes beyond sending signed-out story readers to the public tutorial path.
