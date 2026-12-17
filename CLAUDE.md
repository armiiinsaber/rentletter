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
  served from `public/fonts`. So is every other face: a realtor's own brand
  fonts (`lib/brandFonts.js`, `public/fonts/brand`) and the founder office's
  commitment page's (`public/fonts/commitment`). No page asks Google Fonts for
  anything, and a test run refuses to start while a file of the app names one
  of its hosts (`tests/helpers/fontHosts.mjs`, `tests/selfHostedFonts.test.mjs`).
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
- A person's name is asked as First name and Last name, both required, one under the
  other below 480px and side by side from there: tenant sign up, the apply form, a co
  applicant's and a guarantor's own form, the invite card, the tenant profile (first run,
  the Edit sheet, Contact) and its co tenant. The full name stays what every reader reads:
  the first name, one space, then the last name (`lib/tenantProfile.js` nameFromForm,
  joinName). The two parts are stored beside it: in the application's stored record, in a
  profile's facts, and in `application_parties.first_name` and `last_name` after
  `db/038-name-parts.sql` (before it the full name alone is stored and the server logs one
  line, `lib/partyStore.js`). A stored name is never rewritten: a record that holds only a
  full name opens its form split at the last space, and the split is saved when the person
  saves. The applications table keeps `full_name` only. References and the previous
  landlord stay one Full name field. On the profile the last name is required in the
  browser alone, so a one word name saved earlier still saves its other sections.
- A date of birth is three real selects in one row, Month, Day and Year, with nothing
  chosen (`components/apply/fields.js` DobField, `components/apply/birthDate.js`): the days
  follow the month and the leap years, the day alone is cleared when it no longer exists,
  and the years run from the youngest age the age rule admits back 100. The value is still
  YYYY-MM-DD, it still never leaves the device, and `lib/applyAge.js` decides everything.
  A walk fills names and the date through `tests/helpers/names.mjs` and
  `tests/helpers/dob.mjs`.
- Never loosen a test or raise a timeout.
- The route walks run in three lanes (`tests/helpers/lanes.mjs`): a new walk
  file goes in the shortest lane and takes a port no other walk uses.
- No em dash, en dash or hyphen as punctuation, in copy, comments or commit
  messages.
- Selling copy never names Ontario and BC: the landing page, the FAQ's general
  answers, meta and social tags, the emails' footers and the sign up flow. The
  provinces stay wherever they are legal or functional: the terms, the privacy
  policy, the compliance page, consent wording, province pickers, the LTB and
  RTB forms, the province clocks and the app's own rules.
- Layout: no line break may leave one word or a few words alone on the next
  line. Check changed copy at 320 and 390 and at the desktop widths 1440 and
  1920, in WebKit and in Chrome.
- Never delete anything outside `.next-fake-*` and `.next-walk-*`.
- A commit stages explicit paths only, the files that were changed: never `git add -A` and never `git add .`.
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

## Rentletter checks (consent, credits, the founder's calls)

A realtor spends one credit to ask Rentletter to phone the employer and the
previous landlord an applicant listed. The founder office makes the calls and
records the answers. What was confirmed shows on the applicant and on the
landlord's report (`lib/verification`, `pages/api/verification`,
`components/verification`, `pages/admin/checks.js`, `db/036-verification.sql`).

- Consent first. The words and their version are `CONSENT_TEXT` and
  `CONSENT_VERSION` in `lib/verification/consent.js`; change them together. The
  box on the apply form starts unticked, is optional, and nothing about
  applying reads it. A consent is stored with its version, its moment and its
  application, and the only change it ever takes is being withdrawn, once.
- The tenant withdraws from their profile (Withdraw consent, a button with a
  confirm step). That stops any check that has not finished, returns its
  credit and tells the realtor. A finished check stays on record.
- Credits are an append only ledger (`credit_ledger`): a grant, a check
  requested or a refund. No row is ever updated or deleted; the database
  refuses both. The balance is the sum of the rows whose grant has not expired.
- One request is one check and one credit, decided in the database under a
  lock on the realtor's row (`request_verification_check`), never only in the
  browser. Only the confirm sheet's own button spends. Refunds (could not
  complete, tenant withdrew) are made by a database trigger and nowhere else.
- Never ask, record or show an amount of income, the kind of income or a
  document type anywhere in a check: not in a question, a script, an answer, a
  note, the founder's screen, the realtor's result or the landlord's report.
  No call is recorded and there is no recording feature of any kind.
- The founder's routes (`pages/api/verification/office.js`) open only to the
  founder's own session (`requireAdmin`). Answers and attempts are written
  nowhere else, and a finished check, its answers and its attempts never change.
- The landlord's report says plain facts under the heading Confirmed by
  Rentletter, frozen in the sent report's snapshot exactly as they were. It is
  never called verified and never uses the colour, the icon or the place of
  the realtor's own Employer confirmed or of any verified label: it is its own
  block on the ink instrument surface, with no tick and no red
  (`tests/verificationReport.test.mjs`). A check never changes Fit or the
  verified label.
- The realtor is told when a check is done, could not complete or the tenant
  withdrew: an event in the bell's History, an item in its Next list (asked for
  by the bell itself, so the dashboard's load keeps its query count) and one
  email. The founder gets one email for each new request, at the address in
  `VERIFICATION_EMAIL_TO` (`KPI_EMAIL_TO` when unset), never written in code.
- Ask for consent sends the tenant one email an application in 24 hours.
- Before `db/036-verification.sql` has run, every part of this stays hidden
  and the server logs one line (`lib/verification/store.js`).
- New copy here never says "Ontario and BC".

## Checked for edits (the edit check on a credit report)

When a tenant uploads a credit report, the server checks the file for signs of
editing, at no cost to anyone, and the realtor sees the answer on the applicant
(`lib/documentCheck`, `pages/api/documents/checks.js` and `ask-fresh.js`,
`components/documentCheck/EditCheck.js`, `db/037-document-checks.sql`).

- It runs in `pages/api/upload/analyze-file.js`, after the file is held, from
  the bytes the request already has. The file is read in memory with
  pdfjs-dist, the one PDF library that parses it. No model is asked and
  nothing leaves the server. Only the answer is stored: the result, coded
  reasons, the report's age in whole days and which of the name and the address
  differed. No file content, no text, no date and no figure of the report.
- Exactly one of three results (`lib/documentCheck/rules.js`): "No signs of
  editing found", "Looks edited, ask for a fresh download", "Couldn't check
  this file". It is conservative: only a clear signal says looks edited. A weak
  or unclear one, a photo, a scan and a file that cannot be read all say
  couldn't check.
- The report's age (past 30 days) and a name or address that differs from the
  application are notes of their own. On their own they never change the
  result.
- Never the words fake, fraud, forged, verified or AI in a result, a label, a
  reason, a note or an email (`BANNED_WORDS`,
  `tests/documentCheckWords.test.mjs`).
- The realtor sees it under the label Checked for edits, in its own block on
  paper: no tick, no icon, no red and no ink surface, and never in the place of
  a verified label, of Employer confirmed or of Confirmed by Rentletter. A
  check never changes Fit or the verified label.
- Ask for a fresh download is a real button, offered when the latest result
  says looks edited or the report is past 30 days. Its confirm sheet sends the
  tenant one plain email with a new upload link and no word about what was
  found: one email an application in 24 hours. A new upload is checked again
  and both results show. A row is never rewritten.
- Nothing of it reaches the landlord: not the report page, the PDF, the pasted
  text or the snapshot.
- Trent never presses Ask for a fresh download or its confirm: both ids are on
  `NEVER_PRESS` in `lib/trent/rules.js`.
- Before `db/037-document-checks.sql` has run nothing is checked, nothing of
  it shows, and the server logs one line (`lib/documentCheck/store.js`).
- It has not been proved on real Equifax and TransUnion downloads. Until it
  has, treat a result as a prompt to look, never as a finding.

## Source check (the employer and the landlord, looked up before the founder calls)

When a Rentletter check is requested and its credit spent, the server looks up the employer and
the previous landlord the tenant named in public sources, so the founder calls a number
Rentletter found itself (`lib/sourceCheck`, `pages/api/sourceCheck`, `components/sourceCheck`,
`db/041-source-check.sql`).

- Settings, server only, read from the environment in `lib/sourceCheck/config.js` alone:
  `SOURCE_CHECK_ENABLED` (on only when it is exactly "1"; unset is off) and
  `SOURCE_CHECK_DAILY_CAP` (runs in any 24 hours across every realtor, 100 when unset). It ships
  switched off. While it is off nothing runs, nothing shows and nothing is spent.
- It runs only for a check that spent its credit, after the request's answer was sent
  (`pages/api/verification/request.js`, `lib/sourceCheck/start.js`), never for an application
  with no check and never for a sample. A failure never blocks the check: the run says "Source
  check didn't complete" and the check is worked as before.
- Never research the tenant: their name is in no request and no search. A previous landlord whose
  name does not read as a business is never searched for and its name is sent nowhere; the one
  line kept is "Private landlord, not researched". An employer whose name is the applicant's own
  is not researched either (`lib/sourceCheck/subjects.js`). Only a business's public main line,
  never a staff member. Public web search and the pages it returns only: no paid registry, no
  login, no site that forbids it.
- Everything from the web is untrusted. The model answers in codes only, and every sentence that
  is stored or shown is written by the server from a fixed list (`lib/sourceCheck/words.js`
  statementFor). A finding with any other key, a source that is not a page this run's searches
  returned, or a number that is not a phone number is dropped whole
  (`lib/sourceCheck/shape.js`). No text of a page or of the model is ever stored or shown.
- Limits: 8 searches and 60 seconds a run (`lib/sourceCheck/config.js`), one run a check and one
  more from the founder's Run again, and the daily cap. The runs and the cap are held in the
  database under a lock (`start_source_check`); past the cap the row says "Not run, daily limit".
  A finished run never changes. The model is one constant, `SOURCE_CHECK_MODEL`.
- The founder's call screen shows the Source check panel above the call scripts: each finding,
  its source, and each public number with a real button, Use this number, which fills the
  check's own phone field and marks it Found independently. A number that differs says "The
  number given doesn't match the business's public number."
- The realtor sees Source check as the last item of Verification, after Checked for edits, only
  once the founder marked the check done: plain lines on paper with their source, and which
  numbers were called. No tick, no icon, no red, no ink surface, no button, and never in the
  place of a verified label, of Employer confirmed or of Confirmed by Rentletter. It never
  changes Fit or a rank.
- Nothing of it reaches the landlord: not the report page, the PDF, the pasted text or the
  snapshot.
- Never the words fake, fraud, forged, verified or AI anywhere in it
  (`tests/sourceCheckWords.test.mjs`). New copy here never names a province.
- `source_check_runs` has row level security on with no policy and nothing granted: a realtor
  reads the findings of their own finished checks through `pages/api/sourceCheck/findings.js`
  only. A row holds nothing about the tenant.
- Tests fake the model and the web (`tests/helpers/fakeSourceCheck.mjs`,
  `tests/helpers/fakeSourceCheckServer.mjs`); `tests/routes/sourceCheckWebkit.test.mjs` walks it.
- Before `db/041-source-check.sql` has run nothing of it runs or shows and the server logs one
  line (`lib/sourceCheck/store.js`).
- It has not been run against the real model and the real web. Until it has, treat a finding as
  a prompt to open the source, never as a fact.

## Pilot links, the sample listing, the tour and the screening question

What a new realtor meets (`lib/pilot`, `lib/onboarding`, `pages/pilot`, `pages/api/pilot`,
`pages/api/onboarding`, `components/onboarding`, `db/039-pilot-onboarding.sql`).

- A pilot link is `/pilot/<company slug>-<four random characters>` (`lib/pilot/code.js`,
  the shape in `lib/pilot/shape.js` and in the database). The founder makes one on the Checks
  tab (`components/onboarding/PilotLinks.js`, `/api/pilot/links`, `requireAdmin`): credits,
  days and how many may sign up. The page sets an http only cookie and its button carries the
  code to the sign up, which keeps it in the new account's own details.
- The grant is made by the database alone (`redeem_pilot_link`), on the dashboard's first load
  for a new account, or whenever the cookie is there: one ledger row, actor system, with
  `pilot_link_id` and the link's expiry, one an account a link, inside the link's limit. An
  unknown, switched off or full code grants nothing and says one plain line. Never grant a
  pilot's credits anywhere else.
- The founder has no bell. A pilot sign up sends one email (`VERIFICATION_EMAIL_TO`,
  `KPI_EMAIL_TO` when unset), and the link's sign ups read New until its details are opened.
- Every new realtor account starts with one sample listing (`lib/onboarding/sample.js`
  ensureSample, claimed on the account's row so it is made once). An account from before
  db/039 has none unless the founder adds one on the Checks tab. Removed with Remove sample
  listing, after its confirm, it never comes back on its own.
- Sample rows carry `is_sample`, which never changes on a row. Everything in the sample is
  synthetic: no applicant has an email address, the files are made by
  `lib/onboarding/sampleFiles.js` and say Sample, and the edit check runs on them for real.
  The finished Rentletter check its second applicant shows is made on the page
  (`lib/onboarding/sampleData.js` sampleCheck) and is never a row: a sample never spends a
  credit and never enters the Checks queue, and the database refuses a check of one.
- The sample tells a story, and the tour walks it. The first applicant ranks first on paper and
  holds the credit report that looks edited (the recipe of `tests/fixtures/creditReports/resaved.pdf`,
  made by `lib/onboarding/sampleFiles.js` with a synthetic name, since no test file ships). The
  second ranks a little lower and holds a clean report and the finished sample check. The third is
  a lighter, honest application with gaps. The edit check never moves a rank
  (`tests/sampleListing.test.mjs`).
- A sample is tagged Sample on the listing, every applicant and its report
  (`components/onboarding/SampleTag.js`): dashed, square cornered, quiet ink, in a spot of its
  own. Never red, never a pill, never on ink, never with a tick or an icon, never in the place
  of a verified label, of Employer confirmed or of Confirmed by Rentletter.
- A sample is never sent, shared or counted. Its send and share buttons say plainly that it is
  a sample, and every metrics reader leaves it out by the mark (`lib/kpis.js` isSampleListing,
  `lib/kpiStore.js`, `lib/adminData.js`). A new reader of listings or applications for the
  founder must leave it out too.
- The first run tour (`components/onboarding/Tour.js`, steps in `lib/onboarding/tour.js`) is
  offered once on the dashboard and kept on the account (`profiles.tour_seen_at`); Replay tour
  is in the command menu. Every word of it is in `lib/onboarding/tourCopy.js` and nowhere else.
  Eight steps: welcome, the sample listing, the ranked shortlist, the first applicant (Checked
  for edits says the report looks edited), the second (confirmed by phone), the credits, a card
  labelled Coming soon, and Create your first listing. Its card sits beside the part it points
  at with a small pointer, the rest of the screen dimmed and the part left clear: never over the
  part, never off screen, placed again on scroll and resize by the one pure rule (`placeCard`),
  docked at the bottom under 600px, with no motion. Welcome and Coming soon point at nothing and
  sit in the middle. It only ever opens the sample listing and its first two applicants, never a
  real one; with no sample it shows welcome, the credits, Coming soon and the end. A realtor never
  granted a credit is not shown the credits. Start tour, Skip tour, Next, Back and the last
  step's buttons are real buttons. It is separate from Trent: nothing of it is registered with
  Trent, and its Start, Next, Create and Skip buttons and Remove sample listing are on
  `NEVER_PRESS` (Back carries no Trent id at all).
- "Coming soon" is said in one place, the label of that card in `lib/onboarding/tourCopy.js`:
  ID verification with a selfie, credit reports straight from the bureau, rent reporting. None of
  the three exists yet, and no other screen may say or imply one does
  (`tests/routes/ageEdit.test.mjs` keeps the words out of every other file).
- The screening question is asked once, before a new account's dashboard
  (`components/onboarding/ScreeningStep.js`, shown by `pages/dashboard.js`), and is optional.
- The comparison card comes from `lib/onboarding/compare.js` alone. A competitor's card shows
  only when its entry is verified, has a checked on date and a source for every claim; every
  entry ships with `verified: false` and only the owner fills one in and verifies it. Never
  write a claim about another tool anywhere else, and never set an entry verified.
- Before `db/039-pilot-onboarding.sql` has run nothing of this shows and the server logs one
  line (`lib/pilot/store.js`, `lib/onboarding/store.js`).
- New copy here never names a province.

## The Verification section (one heading on every applicant)

On every applicant's open card, sample and real, one heading, Verification, groups three items
in this order (`components/verification/VerificationSection.js`, placed by
`components/dashboard/ListingView.js`): the Rentletter check, whose finished result is headed
Confirmed by Rentletter (`components/verification/RentletterCheck.js`); Document matching
(`components/dashboard/ApplicantDocIntel.js`); Checked for edits
(`components/documentCheck/EditCheck.js`).

- The section only groups. Each item keeps its own label, colour and wording rules exactly as
  its own section of this file says: Confirmed by Rentletter on the ink instrument surface with
  no tick and no red, Checked for edits on paper. The heading is never put on an item, and the
  section is not a verified label.
- Employer confirmed, the realtor's own check, stays in the screening checklist above the
  section, never inside it.
- A fourth item, Source check, is drawn last by the section itself
  (`components/sourceCheck/SourceCheckItem.js`), only while `SOURCE_CHECK_ENABLED` is on and the
  check is done; until then the section is the three items.
- An item that has not run says in one plain line what it is and how it starts, with a real
  button where the realtor can start it (Ask for consent, Request Rentletter check, Add
  documents). Checked for edits has no button: the report is the tenant's to upload. Its line
  lives in `EditCheck.js` so the edit check's word rules read it. Before a result exists the
  first item is labelled Rentletter check, never Confirmed.
- Never the words AI, fake, fraud or forged anywhere in it. Before db/036 or db/037 has run the
  item that needs it is not shown.
- `tests/verificationReport.test.mjs` holds the order and the labels, and
  `tests/routes/verificationWebkit.test.mjs` walks them on a real applicant.

## Before you apply (the listing's terms, Yes or No)

At the start of the apply link, before the application, one short step shows the listing's own
terms and the tenant answers each with a real Yes or No button (`lib/prescreen.js`,
`components/apply/Prescreen.js`, `pages/apply/[token].js`, `db/040-prescreen.sql`).

- Only the listing's terms, the five of `PRESCREEN_KEYS` and each only where the listing has
  it: the move in date, the lease length, the monthly rent, the pets rule and the smoking rule.
  Never anything about the tenant, never a ground of a human rights code, and no free text.
  A new term needs the owner's decision.
- A No never blocks. The step says "You can still apply, the realtor will see this." and the
  application is made exactly as with a Yes. No button of the step is ever switched off.
- The server keeps Yes and No only, and reads each term's wording from the listing's own row
  (`pages/api/applications/mirror.js` keepPrescreen), never from the browser. Stored on the
  application: `applications.prescreen`.
- The realtor reads which terms were confirmed and which were not as plain lines on the
  applicant, under The listing's terms: no tick, no red, no button, outside Verification.
- The answers never reach Fit, a rank or a score, and never reach a landlord: not the report
  page, the PDF, the pasted text or the snapshot (`tests/prescreen.test.mjs`).
- Before `db/040-prescreen.sql` has run the step works, the application is made, nothing is
  kept and the server logs one line.
- A walk passes the step through `tests/helpers/prescreen.mjs`.

## Contact and the privacy policy (where a credit bureau reviewer looks)

A credit bureau reviews rentletter.ca before approving us: the privacy policy clearly linked and a
customer facing phone number listed, on every public page.

- The business phone, the email and the hours are written once, in `lib/brand/contact.js`
  (`PHONE`, `CONTACT_EMAIL`, `CONTACT_HOURS`). The number is typed there and nowhere else in the
  codebase, this file included: `tests/contactPhone.test.mjs` reads every text file for it.
- Every public page has a footer with Privacy, the email and the phone as a tap to call link. The
  homepage keeps its own (`pages/index.js`); every other public page draws
  `components/SiteFooter.js`: the FAQ, compliance, the terms and the privacy policy (through
  `components/LegalPage.js`, whose legal line names 1001557180 Ontario Inc.), the realtor's sign in
  and sign up (`components/auth/AuthShell.js`), the tenant's (`components/tenant/AccountPage.js`),
  the pilot page and the apply page. Footer links are quiet: never bold, never underlined.
- The phone is never shown inside the signed in realtor app or in an email.
- The FAQ ends on Contact (`#contact`): the email and the phone as real buttons, and the hours. A
  reply is promised within one business day, never within 24 hours.
- The privacy policy's text is counsel's and is never changed here. Its Last updated date is
  `PRIVACY_UPDATED` in `pages/privacy.js`, shown under the title; change it whenever the text does.
- The tenant's sign up and the apply form's Submit carry one plain line, "By continuing you agree
  to our Terms and Privacy Policy." (`TermsLine` in `components/tenant/TenantAuthForm.js`), its two
  links opened in a new tab so nothing typed is lost. The realtor's sign up keeps its required,
  unticked box with the same two links in place of the line.
- `tests/routes/footerWebkit.test.mjs` and `tests/routes/termsLineWebkit.test.mjs` walk them.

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
- Trent never asks for a Rentletter check and never confirms one: the ids of
  Request Rentletter check and of the confirm that spends the credit are on
  `NEVER_PRESS` in `lib/trent/rules.js`. An id on that list never leaves the
  page, and a call for it is dropped by the checks the server and the browser
  both run, whatever the screen says of it.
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
  panels reserved for AI/verification/live-data moments (the founder office,
  and Confirmed by Rentletter on the applicant and on the landlord's report); paper = human,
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
