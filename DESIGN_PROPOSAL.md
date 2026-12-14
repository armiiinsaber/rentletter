# Rentletter Design Proposal — "The AI Agent for Rental Realtors"

**Phase A deliverable · audited and amended by founder decisions (2026-07-13).**
Scope: full codebase walk (all pages, components, API layer read-only). Author: lead product design pass, opinionated calls throughout. Not committed to git by design.

## Amendments (founder decisions, 2026-07-13)

1. **Aesthetic direction APPROVED** as proposed (§3): warm paper stays; ink instrument panels; danger red split from brand red; tick motif becomes the score meter.
2. **Design-target demographic updated** to young tech-savvy realtors, 25–45 — CLAUDE.md amended (tension (a) in §6 resolved).
3. **B6 quarantine partially lifted:**
   - **Prompt caching → done in B1.** `cache_control` added to chat.js and both `lib/applicantAnalysis.js` calls. Reality check applied: Sonnet 4.6 caches prefixes ≥2048 tokens, so today only the chat answer call (dashboard prompt ~3.3k tokens) actually caches; the doc-analysis (~1.5k) and insight (~0.5k) markers are free no-ops until those prompts grow. The four remaining call sites (letter, report-text, reasoning, logo) are all below the minimum — markers there would be provable no-ops, deferred. Chat's actual model split (Haiku classifier / Sonnet answers) is now documented in-code; behavior unchanged by request.
   - **Landlord-loop port → new Phase B2.5** (below). The System A/B data-model bridge must be proposed and approved before implementation.
   - Everything else in B6 stays quarantined.
4. **First-run onboarding moved into B2** (§1 issue #2) and is B2's top priority — founder is demoing to first users the week of 2026-07-13; the silent empty dashboard is the most urgent hole. Not trivially separable into B1 (needs the B1 kit), so it leads B2.
5. **The two `&amp;` submit-button fixes → done in B1.** (Finding during fix: only apply/[token].js rendered the literal entity — a JS string literal; upload/[token].js's was JSX text, which React decodes correctly. Both normalized.)

---

## 0. The one-paragraph verdict

Rentletter's backend is already an AI agent — a vision model reads pay stubs, cross-references employers, catches name mismatches, writes OHRC-safe insights, generates logos, and composes landlord messages. The product *hides* almost all of it. The AI lives behind a ghost accordion labeled "Analyze documents," a "?" help bubble that is explicitly firewalled from the realtor's own data (`lib/chatKnowledge.js:198`), and a notifications bell that only updates on page load. Meanwhile the screens lead with static facts (province, brokerage, a 16-row preferences table) and bury the live work (applicants, verification verdicts, landlord feedback). The fix is not "add more AI" — it's **surface the agent that already exists, give it one visible home, and let it act through the endpoints the UI already calls, with confirmation.** The aesthetic needs a generation jump too, but the palette isn't the problem — the container soup, motion vocabulary, and text-only data presentation are.

---

## 1. Top 10 issues, ranked by impact

### #1 — The AI spine is invisible at every decision moment
**Evidence.** The doc-verification engine (`lib/applicantAnalysis.js`) produces per-field comparisons (match/close/mismatch), cross-document consistency checks, credit extractions, a confidence level, and a name-match fraud signal. On screen this becomes: a collapsed ghost button ("Analyze documents"), a word-chip ("high confidence") with no legend, and read-only prose. The Compare screen — the one surface built for head-to-head judgment — shows **zero** verification data. The dashboard listing cards show **zero** applicant signal (only rent/beds/invite-link status). The bell fetches once on mount, so "Documents received & verified" events arrive silently.
**Fix.** Every applicant card carries a persistent, deterministic **verdict chip** derived from data already saved (`doc_verifications.active`): `✓ Verified` (nameMatch=match, no mismatch comparisons, confidence high) / `⚠ Needs review` (any mismatch/close/unclear) / `○ Unverified` (no active run). Compare gets a "Documents" row. The DocIntel panel gets a scannable verdict headline above the prose. Zero new endpoints, zero new AI calls — this is a read of persisted JSON.

### #2 — No first-run experience; the report's brand inputs are never collected
**Evidence.** Confirmed signup → straight to empty `/landlord`. Name, brokerage, logo — the things every landlord report leads with — are never requested; a realtor must discover `/profile` on their own. Meanwhile a genuinely delightful AI logo studio (3 concepts, refine-with-history) sits unused behind that door.
**Fix.** A three-beat first-run on the empty dashboard (not a modal wizard): **1) "Who are you"** (name + brokerage, two fields, saves to the existing profile patch) → **2) "Make it yours"** (logo: upload or "Create with AI" — the studio is the aha moment, lead with it) → **3) "First listing"** (existing modal). Beats are dismissible, resume from where you left, and reuse existing endpoints/fields entirely.

### #3 — The landlord feedback loop is orphaned in the real product
**Evidence.** Two parallel backends exist. The interactive shortlist (`/shortlist/[token]` — landlord notes, remove/restore, compare, branded header) and its activity feed (`get-share-activity.js`) belong to the legacy KV "System A" and are **only reachable from the demo** (`pages/demo/dashboard.js:1361` is the sole `create-share-token` caller). The real Supabase flow emails a static PDF (`send-report.js`), returns "Sent to x@y.com", and remembers nothing. The realtor never sees landlord notes; `get-share-activity` has zero UI callers.
**Fix (two stages).** Stage 1 (no API change): persist "report sent" visibly — a lifecycle strip on the listing (`Draft → Sent {date} to {email}`), session-level immediately, durable when the flagged column lands. Stage 2 (**flagged: needs API work** — System B share endpoint porting the `lshare` pattern, or a `report_sent_at` column): real share links from the real product + a "Landlord activity" panel. This is the single highest-leverage retention feature in the codebase — it already exists, it's just unplugged.

### #4 — The listing detail page leads with everything except the work
**Evidence.** `pages/landlord/[id].js` order: title → **Delete button (top-level, destructive, every visit)** → 16-row static preferences table (with "—" placeholder rows) → invite-link card → *then* ranked applicants → present-to-landlord last. The realtor's daily question — "what's new, who's verified, what needs me" — is answered nowhere.
**Fix.** Reorder: (1) compact status strip (applicants count · new since last visit · verified count · report status), (2) **ranked applicants**, (3) present-to-landlord rail, (4) unit & preferences collapsed to a summary line that expands ("$2,500 · 2BR · 6 criteria set"), hiding unset rows. Delete moves inside Edit. Invite link collapses to one row with copy button once it exists.

### #5 — Two document-intake paths stacked with no hierarchy
**Evidence.** Every applicant card renders `ApplicantDocIntel` **and** `ApplicantDocRequest` in sequence — two cards, two status vocabularies ("✓ done" vs "✓ Received"), duplicated overwrite warnings, an accept/validate mismatch (input invites .heic/.docx then rejects them), and N per-card status fetches on load.
**Fix.** One **Documents** module per applicant with a single status line and verdict chip; expanding offers the two paths as a choice ("Ask {tenant} to upload" primary, "Upload them yourself" secondary — the tenant path is the better product and should lead). Status fetch becomes lazy (on expand) — removes the N+1 with no API change. Component-level only.

### #6 — Tenant flow: shipped copy bug + three status dead ends
**Evidence.** The literal text `Review &amp; submit` renders on both apply (`apply/[token].js:511`) and upload (`upload/[token].js:314`) — a double-escaped entity in a JSX string. Apply's success screen gives no "what happens next." Upload demands "keep this page open" through a sequential per-file analysis. `/my-application` says "see who viewed your application" but shows opaque hashes, and its Active/Revoked "status" is a privacy toggle a tenant will misread as application progress.
**Fix.** Fix the entity bug (two characters). Add one "What happens next" block to apply-success ("{Realtor} reviews standardized applications — you'll hear from them directly"). Upload progress becomes the visible AI moment it already is (see §2, Feature 4). My-application relabels the tiles ("Visibility: Active" not "Status").

### #7 — The aesthetic reads one generation behind (specifics in §3)
**Evidence.** Every section is a bordered, shadowed, rounded card on paper (three radii in one screen: 12/16/18); uppercase letterspaced eyebrows on nearly every block; scroll-triggered reveal animations on an *app* (a 2018 marketing pattern); scores as text ("4.2/5"); native `confirm()` dialogs; glyph buttons (⇄, ×, ?); four bespoke button styles inside a single component (`ApplicantDocIntel.js:189-192`); palette forks (`DocIntelReport` hardcodes `#b3791f/#fff8ec/#f0f7f3`; `ChatWidget` duplicates the whole palette; demo redefines `C`).
**Fix.** §3 token set + §4 Phase B1.

### #8 — Brand red and danger red are the same pixel value
**Evidence.** `#d72027` is simultaneously the CTA color, the editorial accent, the error banner, the destructive-action color, and the "mismatch" flag. "Send report" and "this is wrong" carry identical weight. There is no owned color for the product's most important state — *verified*.
**Fix.** Red becomes signal-only (brand marks, primary action, the tick motif). Danger uses `redDark #a8161c` exclusively. Verified/trust states standardize on the existing green + one new tint token, killing the three hardcoded drifts.

### #9 — Dashboard IA: duplicated numbers, missing applicant signal
**Evidence.** (Phase-1 legacy, self-inflicted:) the hero activity line and pulse strip show the same three numbers twice; province/brokerage occupy hero space as static facts. Worse: listing cards carry no applicant counts — the dashboard answers "what do I own," never "what happened."
**Fix.** Hero line becomes the agent's greeting (issue-aware: "2 applicants need documents · 1 report unsent"); pulse strip keeps the numbers (single source); province/brokerage demote to the brand card. Listing cards gain "{n} applicants · {m} new" — needs one extra SSR count query in the page's `getServerSideProps` (page file, not API/lib; flagged as a data addition).

### #10 — Cost & positioning hygiene
**Evidence.** No `cache_control` on any Anthropic call — the ~2–6KB system prompts (doc analysis, chat, letter, logo) are re-sent cold every time. The chat's *answering* model is `claude-sonnet-4-6` (`chat.js:357`, 400 max tokens); Haiku is only the 5-token topic classifier (`chat.js:211`) — worth knowing before scaling chat traffic. And the brand's load-bearing differentiator ("Rentletter organizes your applicants. Run credit checks wherever you already do.") appears on FAQ and compliance but **not on the homepage**, despite CLAUDE.md requiring it to survive there in meaning.
**Fix.** Prompt caching on the four biggest system prompts (**flagged: API-layer change**, ~90% input-token discount on cache hits). Keep the Haiku classifier; route new agent commands through Haiku (§2). Restore the differentiator line to the landing page's "Where we fit" section.

Honorable mentions folded into phases: sticky header on `[id].js` vs static on the dashboard (unify static, our iOS rule); ChatWidget absent from auth pages; `C.gold` referenced but undefined; three save models on the profile screen; "Try the dashboard" CTA bouncing logged-out visitors to signin while the free demo hides in a dashed button.

---

## 2. The AI-forward feature set to ship first

Positioning rule for all of it: **the agent is a colleague who did the reading, never a judge.** Every surface says what was *done* (read, cross-checked, flagged, drafted) and never what to *decide*. The existing four-layer chat guardrail stack and the OHRC prompt clauses are untouched foundations.

### Feature 1 — Verification Ledger (the AI's visible fingerprint) · Phase B2
**What it does.** Deterministic verdict chip on every applicant card, verdict headline atop DocIntelReport, "Documents" row in Compare, and an attribution line under every AI artifact: *"Read by Rentletter AI · {n} documents · {date} · files discarded after reading."* The name-mismatch state becomes the loudest element on the card (it's a fraud signal currently rendered at the same volume as everything else).
**Won't do.** No new scores, no aggregate "quality" number, no advice.
**Reuses.** `doc_verifications.active` (already attached in SSR via `attachDocVerifications`), `docs_verified`, `nameMatch`, `comparisons[].status`, `confidence`. **No new endpoints. No new AI calls.**

### Feature 2 — "Rentletter noticed" — proactive agent cards · Phase B3
**What it does.** A rail of 0–3 actionable cards on dashboard + listing detail, computed **client-side from already-loaded data**: unverified top-5 finalists → "Request documents" (one tap, existing endpoint); name-mismatch present → "Re-check documents"; landlord email missing → "Add it to send the report"; invite link never created; report never sent for a listing with ≥3 applicants; documents received while you were away (from `docs_submitted_at` vs `notifications_last_seen`). Each card = one-line observation + one action button that drives the *existing* UI flow with its existing confirmation.
**Won't do.** No LLM calls (rules are deterministic — free and fast); no card ever references pick-worthiness; cap 3 to avoid nagging.
**Reuses.** SSR applicant data, `notifications.js` payload, `request-documents.js`, `listings/invite.js`. **No new endpoints.**

### Feature 3 — Agent Console (the command surface) · Phase B4 deterministic, B6 natural-language
**What it does.** Replaces the "?" FAB on app screens with a slim bottom command bar (iPhone-first, thumb-reachable): *"Ask or act…"*. **v1 is a deterministic command palette** — Linear-style fuzzy match over a typed action registry + entities from loaded data: `request documents from {applicant}` · `copy invite link` · `email report to landlord` · `compare top tenants` · `open {listing}` · `new listing` · `set aside {applicant}` (opens the existing reason modal — never skips it). Every action renders a **confirm card** (what will happen, to whom) before executing the exact fetch the UI already makes. Free text that matches no action falls through to the existing help chat, unchanged.
**v2 (flagged: API change)** adds Haiku-routed natural language: a new `mode:'command'` in `chat.js` returning `{action, params}` against the same registry (~300 output tokens, pennies), still confirm-before-execute, still the same client-side fetches under the realtor's own session — the agent can never do anything the realtor couldn't click.
**Won't do.** No selection advice (the registry simply contains no such action; the chat fallback keeps its guardrails); no unconfirmed execution; no server-side agent with its own credentials.
**Reuses.** Every endpoint listed in the audit's "agentic reuse" inventory — all already Supabase-session + RLS + two-key guarded. **New endpoint work only in v2, and only a routing mode.**

### Feature 4 — Analysis theater (honest progress, not spinners) · Phase B5
**What it does.** The tenant upload already runs per-file (`analyze-file` × N → `finalize`) — the client *knows* which document is being read. Show it: a Vercel-deploy-style step timeline ("Reading pay_stub_march.pdf ✓ · Reading employment_letter.pdf … · Cross-referencing employer · Writing summary"), file-type chips as each completes, and a closing stamp ("{n} documents read and discarded"). Same treatment on the realtor's batch path (coarser: one step per phase). This converts the product's most fragile moment ("keep this page open") into its most impressive one.
**Won't do.** No fake progress; steps map 1:1 to real requests.
**Reuses.** The existing client loop state in `upload/[token].js` and `ApplicantDocIntel`. **No new endpoints.**

### Feature 5 — Pool digest (AI-narrated where raw data sits today) · Phase B3
**What it does.** One computed sentence atop the ranked list, in data type: *"12 applicants · 8 meet the $60k floor · 3 document-verified · median rent-to-income 31%."* Deterministic from `scorecard`, `pref_*`, and verdicts — labeled "Computed from stated criteria," costing nothing and immune to hallucination. (A Haiku-phrased warm variant is possible later; it isn't needed and adds cost + review burden.)
**Won't do.** No ranking commentary, no "strongest applicant" phrasing — counts and medians only.
**Reuses.** SSR data. **No new endpoints.**

### Explicit non-goals for the whole set
No AI on protected grounds, ever (the existing prompt clauses + `containsProtectedLanguage` backstop stay canonical). No auto-send of anything landlord- or tenant-facing. No always-on LLM polling. No new heavy dependencies. Nothing that moves `owner_token` closer to a client.

### Model & cost posture
Keep: Haiku classifier (chat), Sonnet for vision doc-analysis and landlord-facing text (quality-critical). Add: Haiku for command routing (v2). **Flagged API-layer wins** (need explicit approval since `pages/api/**`/`lib/**` are do-not-touch): `cache_control` on the four large system prompts; consider trimming chat answer `max_tokens` 400→300. Expected effect: chat and agent routing become rounding errors; doc analysis stays the dominant, justified spend.

---

## 3. Aesthetic direction: evolve warm paper into **"Paper & Instrument"**

### The decision
**Keep the warm paper palette. Do not go dark. Add a second, ink-black "instrument" surface reserved for the AI and live data.** Evolution, not replacement — argued against the brand, not the trend:

1. **Trust is the product.** Rentletter's artifacts end up in front of landlords as PDFs and share pages built on paper/ink/red with the realtor's brand fonts. A dark app that emits light documents splits the brand at its most valuable seam. Warm paper *is* the ownable asset — every AI-native tool is dark; a confident editorial-light product with instrument-grade data presentation is rarer and reads more premium (Mercury proves light-mode fintech can feel 2026).
2. **The generation gap isn't hue.** It's container soup, marketing motion in an app, text-only data, and native dialogs. Fixing those on paper costs a fraction of a theme fork (styled-jsx + inline styles make full dark mode a rewrite of every screen).
3. **Dark still gets a home — with a job.** Ink panels become the *semantic* color of the machine: the pulse strip, verification panels, analysis progress, the Agent Console, the landlord report header. Paper = human/editorial; ink = instrument/AI; red = signal between them. The "Editorial Terminal" name finally becomes literal — the terminal is a *place* on the page.

### Token set (concrete, additive to `components/theme.js`)

```js
// Surfaces (existing, unchanged)
paper: '#faf8f3', paperDeep: '#f2eee3', card: '#fffdf8',
// NEW — instrument surfaces (the machine's home)
inst:       '#101012',  // instrument panel bg (near-ink, warm-neutral)
instRaise:  '#1b1b1e',  // raised element on instrument
instRule:   '#2a2a2e',  // hairline on instrument
instText:   '#e8e4d9',  // primary text on instrument (warm, not pure white)
instMute:   '#8f8b81',  // secondary text on instrument
// Signal (existing red stays brand+primary-action ONLY)
red: '#d72027', redBright: '#ff5a5f', // redBright = red on instrument surfaces (small-text contrast)
danger: '#a8161c',                    // errors & destructive — never brand red again
// Status (kill the drift — DocIntelReport's #b3791f/#fff8ec/#f0f7f3 map here)
green: '#2d7d4a', greenTint: '#eef5f0', amber: '#b07818', amberTint: '#fdf6e9',
verified: '#2d7d4a',  // alias with intent — verification UI uses this name
```

**Radii:** collapse to three — `ctrl 8`, `card 12`, `modal 16`. (Dashboard's 18/16 bespoke values retire.)
**Elevation:** borders and tone do the work at rest — cards are `1px rule` on paper with **no rest shadow**; `SH.rest` retires; `SH.raised` only on hover/drag; `SH.modal` unchanged. Recession (`paperDeep` wells) replaces "box in a box."
**Type:** display = Fraunces 600 (unchanged, it's the brand); UI = Inter; **data = the formalized tier** — Inter 800 `tabular-nums` for metrics, `ui-monospace/SF Mono` for identifiers (RL numbers, tokens, extracted document values). Eyebrows survive only as *section* markers (one per screen region, not per card).
**The tick motif, formalized:** inline separator 2.5×12 · section marker 3×16 · band divider 3×28 · **score meter = five 3×14 ticks** filled red-to-rule (replaces every "4.2/5" text render — the motif becomes the data language).
**Motion:** one curve (existing EASE), three duration tiers — 120ms (state), 200ms (hover/enter), 320ms (panel/sheet). **Scroll-reveals retire from app screens** (stay on landing); app motion is state-driven only: count-ups, meter fills, progress steps, streaming text. All gated behind `prefers-reduced-motion` as today.
**Dialogs:** native `confirm()` retires; one `ConfirmSheet` primitive (bottom sheet on mobile, centered card on desktop) with the action verb on the button ("Delete listing", never "OK").

### What "2008 → 2026" means in before/afters
- Score: text `4.2/5` → five-tick meter + tabular numeral.
- Applicant card: bordered box with 12 label/value cells → one-line identity + verdict chip + three key numbers in data type; details behind expand.
- Analysis: spinner + prose dump → step timeline on an instrument panel, then a stamped verdict.
- Confirmations: `window.confirm` → ConfirmSheet with consequence copy.
- Buttons: four bespoke styles per component → primary (red) / secondary (ink outline) / ghost / destructive (danger), from one place in `ui.js`.

---

## 4. Phased plan — each independently shippable, iPhone-verifiable

Verification ritual for every phase: `npm run build` → real iPhone at 390px (Safari) → reduced-motion ON and OFF → no horizontal overflow on any new element → static header stays static.

**B1 — Foundation (tokens + kit). ✅ SHIPPED 2026-07-13.**
Scoped per founder amendment: unified token system (instrument/danger/verified/gold/info tokens in `theme.js`; ChatWidget palette fork, demo + shortlist `C` redefinitions, and DocIntelReport/CompareTenants/LogoStudio hardcoded colors all killed); `TickMeter` + `ConfirmSheet` built in `ui.js` (callers migrate per-phase); the two `&amp;` copy fixes; prompt caching + chat model-split comment (the approved API items); CLAUDE.md demographic + token updates. *Deferred from the original B1 sketch to B2 (so each retirement is verified screen-by-screen alongside the redesign that uses it):* rest-shadow retirement, radius collapse, button-hierarchy unification, glyph→icon swaps, app-page scroll-reveal removal, `[id].js` static-header unification.

**B2 — Listing detail re-architecture + first-run (the work surface).**
Leads with **first-run onboarding** (founder priority — demo week): three dismissible beats on the empty dashboard — name/brokerage (existing profile patch) → logo via LogoStudio → first listing (existing modal). Then: section reorder per issue #4; applicant card v2 (verdict chip, TickMeter score, single Documents module per issue #5, loud name-mismatch state); present-to-landlord rail with lifecycle strip (session-level "Sent {date}"); Delete into Edit; ConfirmSheet replaces confirm(); plus the visual retirements deferred from B1. Component + page files only. *Verify:* fresh-signup first-run and full flow — invite → applicant → analyze → verdict → report — on device.

**B2.5 — Landlord loop port (APPROVED API work).**
Port the interactive shortlist (`/shortlist/[token]`: landlord notes, remove/restore, compare, branded header) from legacy KV System A to production System B: wire `create-share-token` into the real "Present to landlord" flow, surface `get-share-activity` in the realtor UI (notifications + listing detail) so landlord notes/actions reach the realtor. **Gate:** the System A/B data-model bridge (System A embeds full applicant snapshots in the `lshare` token and keys on `applicationNumber` + workspace decisions; System B keys on `listing_applicants` rows with `decision_status`/`scorecard`) must be written up and approved BEFORE implementation. Everything else in the old B6 (agent NL routing, batched doc-request-status) stays quarantined.

**B3 — Dashboard v2 + agent presence.**
Hero greeting becomes issue-aware; "Rentletter noticed" rail (Feature 2); pool digest on detail (Feature 5); pulse strip re-skinned as the first instrument panel; listing cards gain applicant counts (one added SSR count query in the page's gSSP — flagged data addition, no API/lib change); brand card absorbs province/brokerage. *Verify:* dashboard tells you what happened since yesterday without a single click.

**B4 — Agent Console v1 (deterministic).**
Command bar replacing the FAB on app screens (chat reachable within); action registry + fuzzy match + ConfirmSheet execution; help chat fallback unchanged. *Verify:* "request documents from {name}" end-to-end on device, keyboard-safe (bar sits above `env(safe-area-inset-bottom)`).

**B5 — Tenant flow + analysis theater.**
Upload step timeline (Feature 4); apply-success "what happens next"; my-application relabels; verified stamps and attribution lines (Feature 1 copy applied tenant-side). *Verify:* real upload of 3 files on a phone — the wait should feel like watching work, not waiting.

**B6 — Remaining flagged batch (still quarantined; requires explicit approval to touch `pages/api/**` / `lib/**`).**
After the founder's partial lift (caching → B1 done; landlord loop → B2.5), what remains: `mode:'command'` Haiku routing in chat.js; durable `report_sent_at` column; batched doc-request-status; cache markers on the four below-minimum prompts if they ever grow past 2048 tokens. Each item is small and independently shippable; none blocks B1–B5.

---

## 5. Protected list — working today, do not churn

- **The OHRC/BC-code guardrail architecture, verbatim**: the four-layer chat stack (`chat.js`), the prompt clauses in `applicantAnalysis.js` / `report-text.js` / `reasoning.js`, the `containsProtectedLanguage` 422 backstop, the set-aside-requires-screenable-reason model and its modal copy, CompareTenants' non-culling screenable-facts design.
- **Process-and-discard pipeline and its wording** ("read once and discarded — never stored") — it is both true in code (`applicantAnalysis.js:233-237`) and the strongest trust copy in the product.
- **owner_token stripping discipline** — every read path strips it; nothing in this proposal moves it client-ward.
- **Business-model logic** in `pages/landlord.js` (founder/trial/lapsed) — restyle freely, never weaken.
- **The scorecard math** (`lib/scoring.js` smooth curves) and the fact tenants never see their score.
- **The landlord report PDF quality bar**: brand-font embedding without subsetting, luminance-guarded accents, the ranking-only group report vs per-finalist verification separation, name-mismatch gating verification to "not verified."
- **LogoStudio's stepped flow** (colors → describe → 3 concepts → refine with history/undo) — best-in-codebase interaction design; B-phases only re-skin it.
- **The demo sandbox** ("Sample data — nothing is saved" bar) and the apply page's underline-field editorial idiom (distinctly premium; keep tenant-side).
- **Static in-flow header on the dashboard** (the iOS fix) — extend it, don't revert it.
- **Warm paper + red-bar wordmark + Fraunces/Inter** — the brand survives; that's the point of §3.

## 6. Constraints honored (baked into every item above)

Plain-JS Pages Router; no new dependencies (TickMeter/ConfirmSheet/command palette are hand-rolled; color math and fuzzy match already exist in-repo); Vercel 4.5MB/60s respected (no new upload paths; the per-file pattern stays canonical); static non-fixed headers on iOS; every animation behind `prefers-reduced-motion`; process-and-discard untouched; `owner_token` never exposed; 390px is the design target for every new element (width-check is in the phase ritual); AI additions are deterministic-first, Haiku for routing, Sonnet only where vision/landlord-facing quality demands it — and all `pages/api/**`/`lib/**` changes are quarantined in B6 pending explicit approval.

**Two CLAUDE.md tensions surfaced for an owner decision:** (a) it specifies a 45–65 demographic while this brief targets young tech-savvy realtors — the proposal designs for both (obvious UX, generous targets, *plus* speed surfaces), but the doc should pick one truth; (b) it requires the credit-check differentiator line to survive on the homepage — it currently doesn't; B3 restores it.
