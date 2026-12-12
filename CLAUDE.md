# Rentletter: context for every session

Rental application platform for Canadian realtors and tenants (Ontario and
BC). A tenant builds one profile and applies to listings with it. A realtor
creates a listing, shares an invite link, reviews the applications with the
documents read and matched, and sends the landlord a report under their own
brand.

**Positioning:** Rentletter is a rental application platform for realtors and
tenants in Ontario and BC. A tenant builds one profile and reuses it. A realtor
gets the application, the documents read and matched, and a report for the
landlord. Realtors connect through the Circle. Rentletter is building
verification into the product. Until it ships, no screen inside the app may
tell a realtor, a landlord or a tenant that a specific applicant has been
verified or background checked unless that check actually happened for that
applicant. Marketing copy may describe the product direction.

**Audiences:** Realtors are primary; everything is built for them. Solo
landlords and property managers are a quiet secondary audience, never in the
hero. They have no page or link of their own: they are reached through two
sections of the FAQ (`pages/faq.js`: For landlords renting it yourself, For
property managers), which the homepage links to as FAQ. Tenants have a
profile page, a document vault, their applications and sharing controls, as
well as the application form. A tenant can have an account: an email and a
password, created from the home page (Tenant sign in, Create your tenant
account), with the emailed sign in link kept beside it; applying as a guest
through an invite link needs no account.

## Stack rules (hard constraints)

- Next.js **Pages Router**, plain **JavaScript**. No TypeScript, no App Router
  migration, no framework changes, no new UI/animation libraries.
- Styling: the one stylesheet (`GlobalStyle`) lives in `components/ui.js` and
  the tokens in `components/theme.js`; pages and components add inline styles
  and `styled-jsx` on top. Fonts: Inter (the base face) and Fraunces (display),
  served from `public/fonts`. Google Fonts load only for a realtor's own brand
  fonts (`lib/brandFonts.js`) and on the founder office's commitment page.
- Motion, the goal: animate only `transform` and `opacity`. All motion behind
  `prefers-reduced-motion: no-preference` with fully static fallbacks. Content
  must render and read even if JS fails. IntersectionObserver + CSS only.
  Known exceptions in the code today. They are debt to fix, not allowed, and
  never a pattern to copy:
  - `components/ui.js`: the site header transitions `box-shadow`,
    `border-color` and `padding` (`.rl-header`, `.rl-header-inner`) and the FAQ
    accordion transitions `grid-template-rows` (`.rl-acc`), all outside the
    reduced motion query; `.rl-btn` transitions `box-shadow`, `background` and
    `border-color`, and `.rl-card-lift` transitions `box-shadow`.
  - `components/dashboard/ListingView.js`: `.lv-fold` transitions
    `grid-template-rows`.
  - `components/Sheet.js`: the page behind a sheet transitions `scale` and
    `border-radius`.
  - `components/mockups/HeroDemo.js`: transitions `box-shadow`, `border-color`
    and `max-height`.
  - `components/admin/AdminShell.js` and `pages/admin/crm.js`: transitions of
    `background`, `border-color`, `color` and `box-shadow`.
  - Motion driven by script, not by IntersectionObserver and CSS: the door
    mark (`components/brand/DoorMark.js`, one requestAnimationFrame clock),
    the swipes (`components/motion/swipe.js`), the homepage hero tilt
    (`pages/index.js`), route transitions (`components/nav/RouteFrame.js`,
    the View Transitions API), pull to refresh in the installed app
    (`components/dashboard/PullRefresh.js`: the finger's travel moves the
    spinner's glass circle, its transform and opacity only, inside the
    reduced motion query) and the listing form's photo grid
    (`components/listings/PhotoGrid.js`: while a photo is dragged the others
    slide to their new places and the dragged one is lifted, transform only,
    and nothing slides under reduced motion).
- `npm run build` must pass before any work is considered done.

## Do-not-touch list

- **`lib/**` and `pages/api/**`**: a prompt names the files there that may be
  edited. Any file there that the prompt does not name needs the user's
  approval first: stop and ask.
- **Data shapes and field names** change only when the prompt says so.
- **Database changes** are new idempotent files in `db/` that the user runs by
  hand, verified in `scripts/verify-migrations.mjs`, and the app must work
  when a file has not run.
- **The entitlement checks** (`lib/entitlements.js`, `lib/billingOff.js`,
  `lib/requireEntitlement.js`). `getEntitlement(profile)` is the one place
  that decides whether a realtor may use the product, from `profile.plan`:
  founding, trialing, trial_expired, paid, past_due (with a grace period) or
  none. `requireEntitlement` applies it on every realtor write route under
  `pages/api` and answers 402 when the product is locked (three unlock routes
  are exempt by name, and `pages/api/auth/switch.js` is named there as not a
  realtor write: it only opens the same login's tenant cookie,
  `tests/routes/entitlementScan.test.mjs`). A locked
  realtor sees the paywall (`components/dashboard/Paywall.js`) in place of the
  dashboard, the listing page and Circle. `billingOff()` reads `BILLING_OFF`:
  left unset, billing is off in production and on everywhere else. Billing is
  off in production today: the checks still run, every signed in realtor is
  entitled, no paywall, trial or plan shows on screen, and `/billing` goes to
  the dashboard. Restyle freely; never remove or weaken the entitlement
  checks.

## Standing rules

- Never print secrets or `.env` values, and never read `.env` files.
- Tests never touch real Supabase, real mail or the real Anthropic API.
- `owner_token` never reaches the realtor side.
- The strength score never reaches a realtor.
- The tenant's vault ID is never opened by a realtor through a share and
  never shown back to the tenant (`lib/tenantVault.js`,
  `lib/profileShareStore.js`). An ID uploaded with an application is viewable
  by the owning realtor for 14 days (View ID on the screening checklist,
  `lib/documentRetention.js`), as built.
- `lib/tenantProfileStore.js` is the only file that touches `tenant_profiles`
  (the founder office's count in `lib/adminData.js` reads no row), and
  `lib/profileShareStore.js` is the only realtor reader of a profile.
- One login per email serves a realtor and a tenant (`lib/tenantAccount.js`,
  `db/031-tenant-accounts.sql`). A tenant only login carries account_kind
  tenant in app metadata, written by the server as the user is made: it gets
  no realtor profile, no trial and no founder slot, and every realtor route
  and page reads its user through `lib/realtorSession.js` realtorUser
  (directly, or through withRealtor and requireRealtor), which refuses it
  (`tests/routes/tenantAccounts.test.mjs`). A tenant's session is the tenant's
  own http only cookie, never a Supabase cookie.
- The door decides where a sign in lands (`pages/api/auth/sign-in.js`): Tenant sign
  in opens the tenant profile, Realtor sign in the dashboard, and nothing asks a
  second time. A login that is both moves between the two with one button and no
  second password (`components/SwitchSide.js`, `pages/api/auth/switch.js`): Switch
  to tenant on the realtor's profile page opens the tenant's cookie for the profile
  that login owns; Switch to realtor in the tenant's account area opens nothing and
  uses the realtor session the password already set, or goes to the realtor's door.
  There is no chooser page: `pages/choose.js` only redirects an old link.
- Who can see your profile counts as done once the tenant has opened it, kept on
  the profile (`lib/tenantProfileStore.js` recordSharesOpened, `shares_opened_at`
  after `db/035-profile-shares-opened.sql`, the KV record until then), and
  sharing is said as a count of its own, never as a missing tick.
- A tenant profile is never linked to an unconfirmed email. An account that
  has not confirmed builds on a draft keyed by the account
  (`lib/tenantProfileStore.js` createDraft); `lib/tenantAccount.js`
  confirmAccount is the only place a draft becomes the email's profile or an
  existing profile is taken over, and only after the address was proved.
- Every action is a button, never bold or underlined text, on every page
  (`.rl-act` in `components/ui.js`, `.ds-btn` on the dashboard, `.mp-btn` and the
  quiet `.mp-link` on the tenant pages). An underline is left to a link inside a
  running sentence (`data-inline-link`) that leads to a page to read (the terms,
  the privacy policy, the compliance page, the FAQ or another site), an email
  address and a phone number; a sentence link that leads into the product is an
  action, and fails the scan: the sentence is plain text with the button under it;
  `tests/nativeTouch.test.mjs` scans every page and component. The paywall and its
  promo code keep their links while billing is off.
- A realtor's screens read every date on the realtor's province's clock, the
  listing's own where its address was picked (`lib/dates.js`,
  `components/dashboard/RealtorClock.js`), never on the clock of the machine that
  draws them: the server and the browser draw the same day at any hour. The year of
  an application number and the years on the previous landlord's form read
  Toronto's. Every walk's browser runs in America/Toronto
  (`tests/helpers/browsers.mjs`), and `tests/routes/eveningWebkit.test.mjs` holds
  the evening.
- Never loosen a test or raise a timeout.
- No em dash, en dash or hyphen as punctuation, in copy, comments or commit
  messages.
- Layout: no line break may leave one word or a few words alone on the next
  line. Check changed copy at 320 and 390 and at the desktop widths 1440 and
  1920, in WebKit and in Chrome.
- Never delete anything outside `.next-fake-*` and `.next-walk-*`.
- Zoom is split on purpose, do not revert it: in Safari a two finger pinch still zooms the page (no maximum scale) and only the double tap (`touch-action: manipulation` on every element) and the focus zoom (fields 16px or more) are off; in the installed app alone the page never zooms (`components/themeHead.js` STANDALONE_HEAD locks the viewport before the first paint and prevents the iOS gesture events and a quick second tap), and the photo viewer zooms its own photo in both.

## OHRC compliance (legal red line)

Never add screening fields or copy touching gender, age, family status, race,
religion, disability, or income source. The HRTO warning copy in the listing
form (`components/listings/ListingSetupModal.js`) must remain. Fit indicators
on the shortlist page reference only legally screenable criteria.

A date of birth is collected only for the age of majority rule in
`lib/applyAge.js`: it is read on the tenant's device and only the answer is
sent. The kind of income must never reach a landlord: the report page, the
PDF, the pasted text and the snapshot they are built from carry the amount
alone (`lib/parties.js` landlordPartyFacts, landlordFacts;
`tests/incomeKindLandlord.test.mjs`).

## Trent (the voice helper)

Trent is the Door drawn as a character (`components/trent`, `lib/trent`,
`pages/api/trent.js`, `pages/api/trent/transcribe.js`,
`pages/api/trent/speak.js`): a realtor holds the talk control, or the Right
Option key, and Trent points at, fills or presses what is on screen. It knows
the listing form and the dashboard's Listings view.

- Who sees it: `TRENT_FOR_EVERYONE` in `lib/trent/access.js` is the one
  switch. While it is false, only a realtor whose browser also holds a founder
  office session, and the shell asks the route once a browser session. All
  three routes ask the same gate and refuse a tenant only login.
- No screenshots: a page registers its own fields and actions
  (`useTrentScreen`, `lib/trent/registry.js`), each element carries
  `data-trent`, and only ids under an allowed prefix leave the page
  (`lib/trent/rules.js` cleanSnapshot: `listing.` and `dash.`). Never register
  applicant data, documents, ID details, screening results, Fit data, tenant
  names or a token. The dashboard registers its four tiles (label and count),
  its listing cards by their place on the page (address, rent, stage, never a
  listing's id), New listing and the tabs, as fields of type info, which are
  read and pointed at and never filled.
- The server and the browser run the same checks on every tool call
  (`checkCalls`). Trent never fills the photos or the address, never runs a
  confirm action (it rings the control and waits for the realtor's own tap),
  and opens only the routes in `ROUTES`. New listing is not a confirm action:
  Trent presses it and carries the same request on in the form.
- Trent never says that Rentletter or Trent verified anything. Nothing of a
  turn is logged or stored; the turns live in the page's memory.
- Ears, in this order (`listen` in `lib/trent/speech.js`): a recording sent to
  our server (`/api/trent/transcribe`, Google Speech to Text, English (Canada)
  first), then the browser's own recognition, then the text field. The sound
  is never stored or logged, in the browser or on the server.
- Voice (`speak`): `TRENT_VOICE` in `lib/trent/speech.js` is `'device'` or
  `'google'` (`GOOGLE_VOICE` names the one voice, through `/api/trent/speak`).
  The voice is woken inside the press and inside the release. The server only
  key is `GOOGLE_VOICE_KEY`, read in `lib/trent/voice.js` alone.
- A reply is one or two sentences and 25 words at most, cut at the end of a
  sentence on the server and again in the browser (`shortReply`). Trent is
  never silent: every failure has a line of its own, shown and said
  (`FAILED` in `lib/trent/rules.js`, `LIMIT_LINE` in `lib/trent/limit.js`).
- The bubble sits above the talk control, 300px at most, never over what is
  ringed, put away by a tap, gone four seconds after the voice.
- The character's small moments (a nod, eyes that follow, a look around, a
  sleepy look, a hop, a blink that keeps no beat) are transform and opacity
  only and none happens under reduced motion (`components/trent/TrentDoor.js`).
- The model is one constant, `TRENT_MODEL` in `lib/trent/prompt.js`. The name
  is `profiles.assistant_name` (db/033; db/034 lets it hold the letters of any
  alphabet), Trent by default.
- Signal red on Trent: the talk control and the listening opening only. The
  rings are ink. Tests fake the microphone, the speech, the model and Google's
  speech hosts, which the test guard blocks
  (`tests/routes/trentWebkit.test.mjs`, `tests/routes/trent.test.mjs`,
  `tests/trent.test.mjs`, `tests/trentVoice.test.mjs`,
  `tests/helpers/fakeVoice.mjs`).

## Brand tokens

- Paper `#faf8f3` (deep variant `#f2eee3`)
- Ink `#0f0f10` (soft `#3a3a3c`, mute `#6b6b70`)
- Rule `#e3ddd0`
- Signal red `#d72027`: brand accent and primary actions ONLY; errors and
  destructive actions use danger `#a8161c` (never brand red). Used today for
  the wordmark's bar, primary action buttons, the focus ring and the text
  selection, the red tick on a confirmed or done state and on the TickMeter,
  the rank numerals on the landlord report, the two links inside a sentence on
  the sign up page (Terms, Privacy; every other link there, and every link on
  the reset and join pages, is an outlined button, never red text), the Trial ended badge, and on the realtor's Listings view the
  red dot that marks what needs the realtor (a status board tile, a listing
  card, Circle in the sidebar and the tab bar) and the current stage of a
  listing card's strip.
- Done `#1e6670` (tint `#e9f1f2`): a done state on the tenant's own profile
  only (`components/tenant/ProfileLayout.js`), never a control or a notice.
  No green, amber or gold token exists (`tests/noGreenAmber.test.mjs`);
  everywhere else a done state is ink or the red tick.
- Instrument surfaces (`#101012` family in `components/theme.js`): ink-black
  panels reserved for AI/verification/live-data moments; paper = human,
  instrument = machine, red = signal between them
- Identity: paper/ink/red, editorial confidence. Time-magazine-style red bar
  wordmark; the red tick-mark motif is the score/divider language (see
  `TickMeter` in `components/ui.js`)

## Copy tone rules

- Factual, trust-first, zero SaaS jargon, zero hype. Banned: "close faster",
  "supercharge", "win more" and the like. One approved exception, the owner's
  decision of November 23, 2026: the homepage's Where we fit line, "A full
  background check on every applicant." then, in grey, "Read and organized, so
  you close sooner with confidence." The same two sentences also appear on
  the join page (`pages/join/index.js`) and in the brand kit
  (`scripts/brand/kit.mjs`). The ban holds everywhere else.
- Every sentence states something the realtor concretely gets. Prefer fewer
  words.
- Design-target realtor: young and tech-savvy, 25 to 45, uses ChatGPT/Claude
  casually and expects an AI-forward, fast product. Clarity fundamentals stay
  (obvious UX, generous tap targets, readable sizes); speed and density are
  tuned for this user.
