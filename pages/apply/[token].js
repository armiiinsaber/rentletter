// pages/apply/[token].js
// PUBLIC, UNAUTHENTICATED tenant application page reached from a realtor's
// listing-scoped invite link (https://rentletter.ca/apply/{token}).
//
// Flow (KV only — no Supabase, no realtor login):
//   1. Resolve the invite token via GET /api/invite/resolve (reads linvite:{token}).
//      Missing/expired -> friendly "link no longer active" message (NOT a 404).
//   2. Before you apply: one short step that shows the listing's own terms and asks for a Yes or
//      a No to each (components/apply/Prescreen.js, lib/prescreen.js). A No never blocks.
//      Then render the standard tenant application form (same fields generate.js expects).
//   3. On submit -> POST /api/generate (mode 'application' => app:{RL} in KV, free, no AI)
//      -> POST /api/invite/tag to link the RL to this invite
//      -> best-effort POST /api/send to email the tenant their number.
//   4. Show the tenant their RL number with a clear confirmation.
// Under Submit, the one plain line that agrees to the Terms and the Privacy Policy
// (components/tenant/TenantAuthForm.js TermsLine); under every state of the page, the footer of
// every public page (components/SiteFooter.js).
import { useState, useEffect, useRef } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import { GlobalStyle, StatusPills } from '../../components/ui';
import TenantBar from '../../components/tenant/TenantBar';
import { C, R } from '../../components/theme';
import { isValidEmail } from '../../lib/validation';
import { normalizeProvince, provinceName, humanRightsCodeName } from '../../lib/provinces';
import { formatUnit, formatBaths, formatSqft } from '../../lib/unitType';
import { petsLabel, parkingLabel, availabilityLabel } from '../../lib/unitRules';
import { prepayLine, PREPAY_NOTE } from '../../lib/profilePersonal';
import { formatNumber } from '../../lib/numberFormat';
import ListingGallery from '../../components/apply/ListingGallery';
import ListingMap from '../../components/maps/ListingMap';
import { EMPTY_FORM, serializePets, ageFromDob, PREPAY_QUESTION, PREPAY_CHOICES, joinName, namePartsOf, NAME_MAX } from '../../lib/tenantProfile';
import { estimateNetIncome, TAX_YEAR } from '../../lib/taxEstimate';
import { Field, DobField, SelectField, ToggleField } from '../../components/apply/fields';
import { youngestAge } from '../../components/apply/birthDate';
import { ProfileStyles, Eyebrow, LinesText, EMP_LABEL, noWidow } from '../../components/tenant/ProfileFacts';
import DocumentUploader from '../../components/tenant/DocumentUploader';
import { youLine } from '../../components/tenant/ProfileVault';
import { SOURCE } from '../../lib/profileFacts';
import { checkText, KIND_LABEL } from '../../lib/tenantVaultRules';
import PartiesCard from '../../components/tenant/PartiesCard';
import TenantAuthForm, { TermsLine } from '../../components/tenant/TenantAuthForm';
import SiteFooter from '../../components/SiteFooter';
import ConfirmBanner from '../../components/tenant/ConfirmBanner';
import { RETENTION_DAYS } from '../../lib/documentRetention';
import { rowToForm } from '../../lib/pipelinePrefill';
import { ageRuleFor, AGE_ROLE, ageStepValid, ageForSubmit, withdrawnForSubmit, ageReviewLine, ageHint, ageProblem, asksWithdrawn, startStep, WITHDRAWN_QUESTION, S4_MIN_AGE } from '../../lib/applyAge';
import { runSubmitChain, SAVING_COPY } from '../../lib/submitChain';
import { ARCHIVED_LINE, ARCHIVED_CODE } from '../../lib/listingArchiveRule';
import Loader, { Pending, ScreenLoader } from '../../components/brand/Loader';
import ConsentBox, { useConsentReady } from '../../components/verification/ConsentBox';
import Prescreen from '../../components/apply/Prescreen';
import { termsFromUnit, cleanAnswers } from '../../lib/prescreen';

// ?from={prefillToken}: the invite from Pipeline (pages/api/pipeline/invite.js). Resolved on the
// server through the service role (lib/pipeline.js readPrefill): the token maps to an application
// whose surviving fields fill every step, collapsed to one review card with one Submit. A wrong
// or expired token renders the ordinary empty form. The first open claims the token into a cookie
// scoped to this path (48 hours); it is deleted after the submission (/api/pipeline/prefill). The
// sandbox token demoprefill fills from the fixture.
// An archived listing (db/025-listing-archive.sql) takes no applications: its link says so on a
// short page of its own and shows no form. Read on the server through the service role, the
// archived time alone (lib/listingArchive.js archivedByInvite); before db/025 has run, or on any
// error, the link opens as it always has.
async function listingArchived(ctx) {
  const token = String(ctx.params?.token || '');
  if (!/^[a-f0-9]{20}$/.test(token)) return false;
  try {
    const { isSupabaseConfigured } = await import('../../lib/supabase/server');
    if (!isSupabaseConfigured() || !process.env.SUPABASE_SERVICE_ROLE_KEY) return false;
    const { getSupabaseAdminClient } = await import('../../lib/supabase/admin');
    const { archivedByInvite } = await import('../../lib/listingArchive');
    return await archivedByInvite(getSupabaseAdminClient(), token);
  } catch (e) { return false; }
}

export async function getServerSideProps(ctx) {
  if (await listingArchived(ctx)) return { props: { invited: null, archived: true } };
  const from = String(ctx.query?.from || '');
  if (!from) return { props: { invited: null } };
  try {
    if (from === 'demoprefill') { const { demoPrefillRow } = await import('../../lib/demoFixture'); return { props: { invited: { token: from, form: rowToForm(demoPrefillRow()) } } }; }
    const { isSupabaseConfigured } = await import('../../lib/supabase/server');
    if (!isSupabaseConfigured() || !process.env.SUPABASE_SERVICE_ROLE_KEY) return { props: { invited: null } };
    const { readPrefill, PREFILL_COOKIE } = await import('../../lib/pipeline');
    const { getSupabaseAdminClient } = await import('../../lib/supabase/admin');
    // The first open claims the token; the claim rides in a cookie scoped to this apply path for
    // 48 hours, so the same browser can come back and anyone else sees the empty form.
    const cookieHeader = String(ctx.req?.headers?.cookie || '');
    const nonce = (cookieHeader.match(new RegExp(`(?:^|;\\s*)${PREFILL_COOKIE}=([^;]+)`)) || [])[1] || null;
    const r = await readPrefill(getSupabaseAdminClient(), from, { nonce: nonce ? decodeURIComponent(nonce) : null });
    if (r && r.nonce) ctx.res.setHeader('Set-Cookie', `${PREFILL_COOKIE}=${encodeURIComponent(r.nonce)}; Path=/apply/${encodeURIComponent(String(ctx.params?.token || ''))}; Max-Age=172800; HttpOnly; SameSite=Lax${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
    if (!r) return { props: { invited: null } };
    // Where the answers come from is recorded at submit (lib/prefillRecord.js, db/014). When the
    // invited person has a profile with saved answers, the form is filled from the profile (their
    // newest answers) and the ticket says so, bound to that email; otherwise from the application
    // the realtor kept, as before. The ticket is minted here, on the server; it holds no fact.
    let form = rowToForm(r.application); let ticket = null;
    try {
      const { getProfileByEmail, cleanFacts } = await import('../../lib/tenantProfileStore');
      const { mintTicket, emailHash, PREFILL_SOURCE } = await import('../../lib/prefillRecord');
      const email = String(r.application.email || '').trim().toLowerCase();
      const profile = email ? await getProfileByEmail(email) : null;
      if (profile && profile.facts && String(profile.email || '').trim().toLowerCase() === email) {
        form = { ...cleanFacts(profile.facts), email };
        ticket = await mintTicket({ source: PREFILL_SOURCE.PROFILE, bound: 'email', profileId: profile.id, revision: Number(profile.profileRevision) || 0, emailKey: emailHash(email) });
      }
      if (!ticket) ticket = await mintTicket({ source: PREFILL_SOURCE.PIPELINE_INVITE, bound: 'none' });
    } catch (e) { form = rowToForm(r.application); ticket = null; }
    return { props: { invited: { token: from, form, ticket: ticket || null } } };
  } catch (e) {
    console.error('[apply] prefill failed:', e?.message || e);
    return { props: { invited: null } };
  }
}

// Phone helpers — validate on exactly 10 digits, display as (XXX) XXX-XXXX.
const phoneDigits = (v) => String(v || '').replace(/\D/g, '');
const isValidPhone = (v) => phoneDigits(v).length === 10;
function formatPhone(v) {
  const d = phoneDigits(v).slice(0, 10);
  if (d.length === 0) return '';
  if (d.length < 4) return `(${d}`;
  if (d.length < 7) return `(${d.slice(0, 3)}) ${d.slice(3)}`;
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}


// The steps: seven cards of fields, then the review card. Each step's vital keys gate Continue.
const STEPS = [
  { id: 'send', title: 'Where to send it', keys: ['email'] },
  { id: 'you', title: 'About you', keys: ['firstName', 'lastName', 'dateOfBirth', 'phone'] },
  { id: 'work', title: 'Employment', keys: ['annualIncome', 'employer', 'jobTitle'] },
  { id: 'rental', title: 'Rental history', keys: [] },
  { id: 'move', title: 'Your move', keys: ['moveInDate'] },
  { id: 'household', title: 'Household and pets', keys: [] },
  { id: 'refs', title: 'References', keys: [] },
  { id: 'review', title: 'Review', keys: [] },
];

export default function ApplyPage({ invited = null, archived = false }) {
  const router = useRouter();
  // status: 'loading' | 'invalid' | 'archived' | 'ready' | 'submitting' | 'saving' | 'done'
  // saving: the number exists and the tag and mirror are on their way (lib/submitChain.js); the
  // done page shows only once the mirror answered. saveHeld: every try failed, Try again shows.
  const [status, setStatus] = useState(archived ? 'archived' : 'loading');
  // The consent for a Rentletter check (lib/verification/consent.js): a box on the last step that
  // starts unticked. Optional: nothing about submitting reads it. Shown only once db/036 has run
  // (useConsentReady), and never on a sandbox link.
  const [verificationConsent, setVerificationConsent] = useState(false);
  const consentReady = useConsentReady(!archived);
  const [saveHeld, setSaveHeld] = useState(false);
  // The single use ticket the server handed over when the form was filled from somewhere
  // (lib/prefillRecord.js): sent with the submission, so the record of where the answers came from
  // is the server's. null: typed fresh.
  const prefillTicket = useRef(invited && invited.ticket ? invited.ticket : null);
  const generated = useRef(null); // { applicationNumber, ownerToken, emailSig, token } from /api/generate
  const [invalidMsg, setInvalidMsg] = useState('');
  const [rented, setRented] = useState(null);       // { realtorName, listingName } when the unit is gone
  const [keepEmail, setKeepEmail] = useState('');
  const [keep, setKeep] = useState({ state: 'idle', message: '' }); // idle | busy | done | error
  const [invite, setInvite] = useState(null); // { realtorName, realtorBrokerage, listingName, unit }
  const [form, setForm] = useState(EMPTY_FORM);
  // Before you apply (lib/prescreen.js): the tenant's Yes or No to each of the listing's own
  // terms, answered before the application's first step. started: the step is behind them. The
  // answers ride with the submission and nothing here reads them: a No stops nothing.
  const [prescreen, setPrescreen] = useState({ answers: {}, started: false });
  // Once the application starts, what took the step's place comes into view from its top: an
  // effect after commit, no timer, as a step change does below.
  const stackRef = useRef(null);
  useEffect(() => { if (prescreen.started && stackRef.current) stackRef.current.scrollIntoView({ block: 'start' }); }, [prescreen.started]);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null); // { applicationNumber, ownerToken }
  // The document request minted at submission (pages/api/applications/mirror.js): the upload token
  // only, never owner_token. docs: idle | skipped | done { received }.
  const [docRequest, setDocRequest] = useState(null); // { token, url }
  const [docs, setDocs] = useState({ state: 'idle', received: 0 });
  const [copied, setCopied] = useState(false);
  const [touched, setTouched] = useState({});
  const [triedSubmit, setTriedSubmit] = useState(false);
  // One step at a time, at every width: the current step's card is rendered, no other step is in
  // the DOM. Invited from Pipeline: the form arrives filled and opens on the review card; Edit
  // opens a step and Continue returns to the review.
  // An invited applicant starts on the review, unless their stored age of majority answer is not
  // an explicit yes: then on the step that asks it (lib/applyAge.js).
  const [step, setStep] = useState(startStep(invited, STEPS));
  const [fromReview, setFromReview] = useState(false);
  // After a step change the new card's top comes into view: an effect after commit, no timer,
  // no transition, nothing a browser might skip.
  const shownStep = useRef(step);
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    document.getElementById(`step-${String(step).padStart(2, '0')}`)?.scrollIntoView({ block: 'start' });
  }, [step]);
  // ── Saved-profile reuse ─────────────────────────────────────────────────────────────────
  // /my-application stores the tenant's RL + owner token in localStorage on THIS device (the
  // token never travels in a URL we create). If present, offer to fill this form from that
  // profile via /api/application/manage `prefill`. The prefilled form still goes through the
  // same validation + review-and-confirm step — nothing is sent until they confirm.
  const [saved, setSaved] = useState(null);          // { source:'profile', email } | { source:'device', app, token }
  const [prefill, setPrefill] = useState({ state: 'idle', error: '', source: null, dismissed: false }); // state: idle|loading|applied|error

  const update = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  // The name's two fields. The full name every reader keeps reading follows them as they are
  // typed: first name, one space, last name (lib/tenantProfile.js joinName).
  const updateName = (k, v) => setForm((f) => { const n = { ...f, [k]: v }; n.fullName = joinName(n.firstName, n.lastName); return n; });
  // A form filled from a saved profile or an earlier application: the two fields open on the parts
  // as stored, or on a name stored whole split at its last space. Nothing is saved by this.
  const named = (f) => ({ ...f, ...namePartsOf(f) });

  // Accounts (lib/tenantAccount.js). account: null while nobody is signed in; { email, confirmed }
  // for a signed in tenant whose profile belongs to a login. accountsOn: whether Sign in and
  // Create account can be offered here (db/031 has run). authOpen: '' | 'signin' | 'signup', the
  // form open inline. An account whose email is not confirmed yet never applies with its profile:
  // it sees the line that says so, and the form below stays the guest's, exactly as it was.
  const [account, setAccount] = useState(null);
  const [accountsOn, setAccountsOn] = useState(false);
  const [authOpen, setAuthOpen] = useState('');

  // Unified profile first (httpOnly session cookie: the emailed link, or a sign in with the
  // account's password — works on any device the tenant signed in on); device-stored owner token
  // as the legacy fallback.
  const findProfile = async () => {
    try {
      const who = await fetch('/api/tenant/profile');
      const me = await who.json().catch(() => ({}));
      if (who.ok) {
        const mine = me && me.account ? { email: me.email, confirmed: !!me.account.confirmed } : null;
        setAccount(mine);
        if (mine && !mine.confirmed) { setSaved(null); return; }
        const r = await fetch('/api/tenant/prefill');
        if (r.ok) { const j = await r.json(); setSaved({ source: 'profile', email: j.email, app: j.lastApplicationNumber, form: j.form, lastAddress: j.lastListingAddress }); return; }
      } else { setAccount(null); setAccountsOn(!!(me && me.accounts)); }
    } catch (e) { /* fall through */ }
    const app = localStorage.getItem('rentletter_app_number');
    const tok = localStorage.getItem('rentletter_owner_token');
    if (app && tok) setSaved({ source: 'device', app, token: tok });
  };
  useEffect(() => {
    if (typeof window === 'undefined') return;
    findProfile();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applySavedProfile = async () => {
    if (!saved || prefill.state === 'loading') return;
    setPrefill((p) => ({ ...p, state: 'loading', error: '' }));
    try {
      let j;
      if (saved.source === 'profile') {
        j = { form: saved.form, sourceApplicationNumber: saved.app, sourceListingAddress: saved.lastAddress };
      } else {
        const r = await fetch('/api/application/manage', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ applicationNumber: saved.app, ownerToken: saved.token, action: 'prefill' }),
        });
        j = await r.json().catch(() => ({}));
        if (!r.ok || !j?.form) throw new Error(j?.error || 'Could not load your saved profile.');
      }
      // The server says where these answers came from: a ticket for the signed in profile, or for
      // the application kept on this device. No ticket (the call failed) reads as typed fresh.
      try {
        const tr = await fetch('/api/tenant/prefill-ticket', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(saved.source === 'profile' ? { source: 'profile' } : { source: 'previous_application', applicationNumber: saved.app, ownerToken: saved.token }),
        });
        const tj = await tr.json().catch(() => ({}));
        prefillTicket.current = tr.ok && tj && tj.ok && tj.ticket ? tj.ticket : null;
      } catch (e) { prefillTicket.current = null; }
      // Everything about the tenant comes from the profile; the UNIT facts stay from this invite.
      setForm((f) => named({ ...EMPTY_FORM, ...j.form, apartmentAddress: f.apartmentAddress, apartmentDescription: f.apartmentDescription }));
      setTouched({}); setTriedSubmit(false); setError('');
      setPrefill({ state: 'applied', error: '', source: { app: j.sourceApplicationNumber, address: j.sourceListingAddress }, dismissed: false });
    } catch (e) {
      setPrefill((p) => ({ ...p, state: 'error', error: e.message || 'Could not load your saved profile.' }));
    }
  };
  // Deep link from the profile page / confirmation email: /apply/{token}#profile auto-fills.
  useEffect(() => {
    if (status !== 'ready' || !saved || prefill.state !== 'idle') return;
    if (typeof window !== 'undefined' && (window.location.hash === '#profile' || new URLSearchParams(window.location.search).get('profile') === '1')) applySavedProfile();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, saved]);
  const markTouched = (k) => setTouched((t) => ({ ...t, [k]: true }));
  const showErr = (k) => Boolean(touched[k] || triedSubmit);

  // The date of birth drives the age step (lib/applyAge.js) and stays on this device.
  const updateDob = (v) => setForm((f) => ({ ...f, dateOfBirth: v, age: (ageFromDob(v) ?? '') === '' ? '' : String(ageFromDob(v)) }));

  // ── Tenancy Profile derived writes (same pattern as age/DOB): structured UI answers
  // serialize into the whitelisted storage keys, so no API change is needed. ──
  // CLEAN HOOK for the landlord-reference request flow: email and phone are captured as
  // separate keys and joined with ' · ' for storage. A future request-reference flow
  // (mirror of the document-request flow) can split previousLandlordContact on ' · '
  // — or read prevLandlordEmail once generate.js whitelists it — to email the reference
  // form to the previous landlord.
  const updateReference = (patch) => setForm((f) => {
    const n = { ...f, ...patch };
    n.previousLandlordContact = [String(n.prevLandlordEmail).trim(), String(n.prevLandlordPhone).trim()].filter(Boolean).join(' · ');
    return n;
  });
  // Tenure selects → decimal years in the stored yearsAtPrevious (numeric consumers —
  // compare, scoring — keep working: "2.5" parses).
  const updateTenure = (patch) => setForm((f) => {
    const n = { ...f, ...patch };
    const y = parseInt(n.tenureYears, 10);
    const m = parseInt(n.tenureMonths, 10);
    const total = (Number.isFinite(y) ? y : 0) + (Number.isFinite(m) ? m / 12 : 0);
    n.yearsAtPrevious = total > 0 ? String(Math.round(total * 10) / 10) : '';
    return n;
  });
  const updatePets = (patch) => setForm((f) => {
    const n = { ...f, ...patch };
    n.pets = serializePets(n);
    return n;
  });
  // ── Employment type + income (derived writes, same pattern) ──
  // Self-employed: the single required "employer" field IS the registered business name — it is
  // stored in `employer` (so every realtor/landlord surface that shows employer shows it) AND in
  // `businessName`. Same field, same requirement level as an employed applicant.
  const updateEmployment = (patch) => setForm((f) => {
    const n = { ...f, ...patch };
    n.businessName = n.employmentType === 'self-employed' ? n.employer : '';
    return n;
  });
  // annualIncome is GROSS (what the scorecard is calibrated on). The after-tax figure is an
  // estimate for the listing's province that tracks gross until the tenant overwrites it.
  const updateGross = (v) => setForm((f) => {
    const n = { ...f, annualIncome: v };
    if (n.netIncomeSource !== 'stated') n.netIncome = v ? String(estimateNetIncome(v, listingProvince).net || '') : '';
    return n;
  });
  const updateNet = (v) => setForm((f) => ({ ...f, netIncome: v, netIncomeSource: 'stated' }));
  const resetNetToEstimate = () => setForm((f) => ({ ...f, netIncomeSource: 'estimated', netIncome: f.annualIncome ? String(estimateNetIncome(f.annualIncome, listingProvince).net || '') : '' }));
  const selfEmployed = form.employmentType === 'self-employed';
  // Switching to "no previous rental" hides AND clears the reference fields so
  // half-entered data can never ride the submit.
  const updateRentalStatus = (v) => setForm((f) => {
    const n = { ...f, rentalStatus: v };
    if (v === 'none') {
      Object.assign(n, {
        previousAddress: '', yearsAtPrevious: '', previousLandlordName: '', previousLandlordContact: '',
        prevLandlordEmail: '', prevLandlordPhone: '', tenureYears: '', tenureMonths: '', currentRent: '',
      });
    }
    return n;
  });

  // Applicable minimum age from the listing's province (owning realtor's): ON 18, BC 19.
  // Before the invite resolves, province defaults to Ontario; the form isn't interactive until
  // status==='ready', by which point the resolved province is in effect.
  const listingProvince = normalizeProvince(invite?.province);
  // The age rule for the applicant on this listing (lib/applyAge.js): Ontario 18, or 16 or 17 with
  // a yes to the s. 4 question; British Columbia 19. The same rule pages/api/generate.js checks.
  const ageRule = ageRuleFor(listingProvince, AGE_ROLE.APPLICANT);
  // ── One tap apply (docs/design/profile-and-circle.md section 3.1) ──────────────────────────
  // A signed in tenant with a profile applies with it: the profile fills the form, the review
  // lists exactly what is sent and what the realtor will see from the profile, and Submit sends
  // the application and makes the share (pages/api/tenant/shares.js). An age answer that is not a
  // stored yes, or does not count in this province, is asked first (lib/applyAge.js startStep);
  // Continue then returns to the review.
  const [oneTap, setOneTap] = useState(false);
  const [sharePreview, setSharePreview] = useState(null); // { facts, checks, documents } from /api/tenant/shares
  // The share request after submit: '' | 'shared' | 'failed' (one more try is offered) |
  // 'retrying' | 'retried' (it went through on the second try) | 'gave-up' (it failed twice).
  const [shareState, setShareState] = useState('');
  // The one retry. It asks for the share alone: the application was saved before the first try
  // and nothing here sends it again.
  const retryShare = async () => {
    const g = generated.current;
    if (shareState !== 'failed' || !g) return;
    setShareState('retrying');
    try {
      const r = await fetch('/api/tenant/shares', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'apply', inviteToken: g.token, applicationNumber: g.applicationNumber }) });
      const j = await r.json().catch(() => ({}));
      setShareState(r.ok && j.shared ? 'retried' : 'gave-up');
    } catch (e) { setShareState('gave-up'); }
  };
  const applyWithProfile = async () => {
    if (!saved || saved.source !== 'profile' || prefill.state === 'loading') return;
    await applySavedProfile();
    try { const r = await fetch('/api/tenant/shares'); const j = r.ok ? await r.json() : null; if (j && j.preview) setSharePreview({ facts: j.preview.facts || [], checks: j.preview.checks || [], documents: (j.documents || []).filter((d) => d.kind === 'income' || d.kind === 'employment') }); } catch (e) { /* the review still lists the application */ }
    setOneTap(true);
    const at = startStep({ form: saved.form }, STEPS, ageRule);
    setFromReview(at !== STEPS.length);
    setStep(at);
  };
  // Province arrives with the invite (and a prefilled profile may come from another province):
  // refresh an ESTIMATED after-tax figure; a tenant-stated one is never touched.
  useEffect(() => {
    setForm((f) => (f.netIncomeSource === 'stated' || !f.annualIncome) ? f : { ...f, netIncome: String(estimateNetIncome(f.annualIncome, listingProvince).net || '') });
  }, [listingProvince, prefill.state]);

  // Per-field validity for the VITAL fields the screening depends on.
  const vital = {
    firstName: !!String(form.firstName || '').trim(),
    lastName: !!String(form.lastName || '').trim(),
    dateOfBirth: ageStepValid(form, ageRule), // an invited applicant's stored answer counts only when it is an explicit yes, and only in Ontario
    email: isValidEmail(form.email),
    phone: isValidPhone(form.phone),
    annualIncome: !!String(form.annualIncome).trim(),
    employer: !!form.employer.trim(),
    jobTitle: !!form.jobTitle.trim(),
    moveInDate: !!form.moveInDate,
    unit: !!String(form.apartmentDescription).trim(), // pre-filled from the invite's listing
  };
  const allVitalValid = Object.values(vital).every(Boolean);

  // Inline error messages (only surfaced once a field is touched or submit was attempted).
  const emailError = showErr('email') && !vital.email
    ? (form.email.trim() ? 'Enter a valid email address (name@example.com).' : 'Email is required.') : '';
  const phoneError = showErr('phone') && !vital.phone
    ? (phoneDigits(form.phone).length ? 'Enter a 10-digit phone number.' : 'Phone number is required.') : '';
  const dobError = showErr('dateOfBirth') && !vital.dateOfBirth
    ? ageProblem(form, ageRule) : '';

  // Resolve the invite token once the router has the param.
  useEffect(() => {
    if (!router.isReady || archived) return;
    const token = String(router.query.token || '');
    // Sandbox tokens (demo…) are answered by the resolver without an invite record.
    if (!/^[a-f0-9]{20}$/.test(token) && !/^demo\d{16}$/.test(token)) {
      setInvalidMsg('This application link doesn’t look right. Please use the exact link the listing realtor sent you.');
      setStatus('invalid');
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch(`/api/invite/resolve?token=${encodeURIComponent(token)}`);
        const json = await r.json().catch(() => ({}));
        if (cancelled) return;
        if (!r.ok || json?.error) {
          setInvalidMsg(json?.error || 'This invite link has expired or is no longer active. Please contact the listing realtor for a new link.');
          setStatus('invalid');
          return;
        }
        // The unit has been rented (or the listing closed): the link answers, and offers to be kept in mind.
        if (json?.rented) { setRented({ realtorName: json.realtorName || '', listingName: json.listingName || '' }); setStatus('rented'); return; }
        setInvite(json);
        // Apartment/listing details come from the LISTING the realtor created — NEVER from
        // tenant input. Pre-fill the (now hidden) apartment fields from the invite's unit so
        // the submitted application still carries the correct address + rent. generate.js
        // parses the rent out of the description to compute the rent-to-income ratio used in
        // ranking, so the description must contain the listing's "$<rent>/mo".
        const u = (json && json.unit) || {};
        const rent = String(u.monthlyRent || '').trim();
        const bedsLabel = formatUnit(u.bedrooms, u.dens);
        const descBits = [];
        if (bedsLabel) descBits.push(bedsLabel);
        if (rent) descBits.push(`$${rent}/mo`);
        setForm((f) => ({ ...(invited && invited.form ? named({ ...EMPTY_FORM, ...invited.form }) : f), apartmentAddress: u.address || '', apartmentDescription: descBits.join(' · ') }));
        // Now the province is known: a stored yes counts in Ontario alone, so in British Columbia an
        // invited applicant lands on the step that asks the date (lib/applyAge.js startStep).
        if (invited && invited.form) setStep(startStep(invited, STEPS, ageRuleFor(json.province, AGE_ROLE.APPLICANT)));
        setStatus('ready');
        // The sandbox preview of the submitted state (?preview=done on a demo token): the confirmation
        // and the document card render from fixed values; nothing is created or sent.
        if (/^demo/.test(token) && new URLSearchParams(window.location.search).get('preview') === 'done') {
          setForm((f) => ({ ...f, firstName: 'Priya', lastName: 'Sharma', fullName: 'Priya Sharma', email: 'priya.sharma@example.com' }));
          setResult({ applicationNumber: 'RL-2026-1A2B-3C4D', ownerToken: 'DEMO0000000000000000000000000000' });
          setStatus('done');
        }
      } catch (e) {
        if (cancelled) return;
        setInvalidMsg('We couldn’t load this application link right now. Please try again in a moment, or contact the listing realtor.');
        setStatus('invalid');
      }
    })();
    return () => { cancelled = true; };
  }, [router.isReady, router.query.token]);

  // The facts as the review shows them, by step (the number is the FormSection's).
  const reviewRows = () => {
    const fmtDate = (v) => { try { return new Date(`${v}T00:00:00`).toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric' }); } catch (e) { return v; } };
    const incomeNum = Number(String(form.annualIncome).replace(/[^\d.]/g, '')) || 0;
    const rows = [
      ['Full name', form.fullName.trim()],
      ['Age of majority', ageReviewLine(form, ageRule)],
      ['Email', form.email.trim()],
      ['Phone', form.phone.trim()],
      ['Income before tax', incomeNum ? `${formatNumber(String(incomeNum), { money: true })}/yr` : 'not set'],
      ['After tax', Number(form.netIncome) ? `${formatNumber(form.netIncome, { money: true })}/yr · ${form.netIncomeSource === 'stated' ? 'you entered' : 'estimate'}` : 'not set'],
      [form.employmentType === 'self-employed' ? 'Business' : 'Employer', `${form.employer.trim()}${EMP_LABEL[form.employmentType] ? ` · ${EMP_LABEL[form.employmentType]}` : ''}`],
      ['Job title', form.jobTitle.trim()],
      ['Move in date', form.moveInDate ? fmtDate(form.moveInDate) : 'not set'],
      // The tenant's own offer, shown only when they made one.
      ...(invite?.asksPrepay && prepayLine(form.prepayMonths) ? [['Your offer', prepayLine(form.prepayMonths)]] : []),
      ['Rental history', form.rentalStatus === 'none'
        ? 'No previous rental listed'
        : [form.yearsAtPrevious ? `${form.yearsAtPrevious} yrs` : null, form.previousLandlordName.trim() ? `landlord ${form.previousLandlordName.trim()}` : null].filter(Boolean).join(' · ') || 'not set'],
      ['Pets', form.pets || 'None'],
    ];
    return rows;
  };
  // Final submission, only from the review step's "Confirm & submit". Generate answers with the
  // number; the tag and the mirror then run through lib/submitChain.js (three retries with a
  // pause), and the done page shows once the mirror answered. If every try fails the tenant is
  // held on "Saving your application" with Try again, which reruns the chain on the same number.
  const submitApplication = async () => {
    if (status === 'submitting' || status === 'saving') return; // guard against double-submit
    setError('');
    setStatus('submitting');
    const token = String(router.query.token || '');
    try {
      // 1. Create the application (free application mode — no AI, no payment).
      const res = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // The date of birth stays on this device: only the age of majority answer travels.
        // The offer to pay rent upfront goes only when this page asked for it. The name goes as its two parts and the full name they make.
        body: JSON.stringify({ ...form, prepayMonths: invite?.asksPrepay ? form.prepayMonths : undefined, firstName: String(form.firstName || '').trim(), lastName: String(form.lastName || '').trim(), fullName: joinName(form.firstName, form.lastName), withdrawnFromParentalControl: withdrawnForSubmit(form, ageRule), dateOfBirth: undefined, age: undefined, ageConfirmed: ageForSubmit(form, ageRule), mode: 'application', inviteToken: token, prescreen: prescreen.started ? cleanAnswers(prescreen.answers) : undefined, verificationConsent: consentReady && !invite?.sandbox && verificationConsent === true ? true : undefined }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.error || !json?.applicationNumber) {
        throw new Error(json?.error || 'Could not submit your application. Please try again.');
      }
      const applicationNumber = json.applicationNumber;
      const ownerToken = json.ownerToken;
      generated.current = { applicationNumber, ownerToken, emailSig: json.emailSig || null, token };
      // Keep the profile on this device so the next invite link offers "use my saved profile".
      try {
        if (ownerToken) { localStorage.setItem('rentletter_app_number', applicationNumber); localStorage.setItem('rentletter_owner_token', ownerToken); }
      } catch (e) { /* private mode, the email carries the same keys */ }
      if (invited?.token) fetch('/api/pipeline/prefill', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: invited.token }) }).catch(() => {});
      window.scrollTo({ top: 0, behavior: 'smooth' });
      await saveToListing();
    } catch (e) {
      setError(e.message || 'Something went wrong. Please try again.');
      setStatus('ready');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // 2. Tag the invite (KV), then 3. mirror into Supabase so the application appears under the
  // listing; the mirror also mints the document request whose token drives the upload card and
  // the email line. Done only after both answered; held with Try again otherwise.
  // A listing archived after the number was made (the realtor archived it during the submit): the
  // tag or the mirror answers the archived refusal (lib/listingArchive.js ARCHIVED_REFUSAL). That
  // answer is final, so nothing is asked again and no Try again shows: the form comes back with
  // the tenant's answers and the closed line above them, as when the submit itself is refused.
  const saveToListing = async () => {
    const g = generated.current;
    if (!g) return;
    setSaveHeld(false);
    setStatus('saving');
    let closed = null; // the archived refusal, once the server gave it
    const post = async (url, body) => {
      if (closed) return closed;
      // The mirror writes the application's row: the ticket rides with it and nowhere else.
      const sent = url === '/api/applications/mirror' && prefillTicket.current ? { ...body, prefillTicket: prefillTicket.current } : body;
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sent) });
      const answer = { ok: r.ok, status: r.status, json: await r.json().catch(() => ({})) };
      if (!r.ok && answer.json && answer.json.code === ARCHIVED_CODE) closed = answer;
      return answer;
    };
    // The chain's pauses between tries, skipped once the listing is known to be closed.
    const sleep = (ms) => (closed ? Promise.resolve() : new Promise((r) => setTimeout(r, ms)));
    const out = await runSubmitChain({ post, token: g.token, applicationNumber: g.applicationNumber, sleep });
    if (!out.ok && closed) {
      setError(ARCHIVED_LINE);
      setStatus('ready');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (!out.ok) { console.warn(`[apply] ${out.step} failed after ${out.attempts} tries: ${out.error?.message || out.error}`); setSaveHeld(true); return; }
    if (out.docRequest) setDocRequest(out.docRequest);
    // One tap apply: the share for this listing's realtor, approved by this submission. The
    // server finds the realtor and the listing from the invite. Best effort: the application stands.
    // When that request fails the application is still sent, once: the done page says so and
    // offers one more try of the share alone (retryShare).
    if (oneTap) { try { await fetch('/api/tenant/shares', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'apply', inviteToken: g.token, applicationNumber: g.applicationNumber }) }).then(async (r) => { const j = await r.json().catch(() => ({})); setShareState(r.ok && j.shared ? 'shared' : 'failed'); }); } catch (e) { setShareState('failed'); } }
    setResult({ applicationNumber: g.applicationNumber, ownerToken: g.ownerToken });
    setStatus('done');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    // 3b. Attach to the tenant's unified profile (by email) and refresh its facts. Owner token
    // proves ownership; no session needed. Best-effort.
    fetch('/api/tenant/sync-application', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ applicationNumber: g.applicationNumber, ownerToken: g.ownerToken }),
    }).catch(() => {});
    // 3c. The consent for a Rentletter check, when the box was ticked: the application carries the
    // moment (pages/api/generate.js) and this records it against the application's row, now that
    // the mirror made one. Best effort: the application stands either way.
    if (consentReady && !invite?.sandbox && verificationConsent) {
      fetch('/api/verification/consent', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ applicationNumber: g.applicationNumber, ownerToken: g.ownerToken, action: 'sync' }),
      }).catch(() => {});
    }
    // 4. Best effort: email the tenant their number and owner token, the confirmation only
    // (the /my-application recovery path depends on this email).
    if (form.email) {
      fetch('/api/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: form.email,
          fullName: form.fullName,
          applicationNumber: g.applicationNumber,
          ownerToken: g.ownerToken,
          uploadUrl: out.docRequest?.url || null,
          signature: g.emailSig, // lib/sendSignature.js: the generate route signed this send
        }),
      }).catch((e) => console.error('[apply] email send failed', e));
    }
  };

  const copyNumber = () => {
    if (!result?.applicationNumber) return;
    navigator.clipboard.writeText(result.applicationNumber);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  // ── the form as cards: the current step's card, at every width ──
  const pad = (n) => String(n).padStart(2, '0');
  const stepValid = (n) => STEPS[n - 1].keys.every((k) => vital[k]);
  const goNext = () => {
    const s = STEPS[step - 1];
    if (!stepValid(step)) { setTouched((t) => ({ ...t, ...Object.fromEntries(s.keys.map((k) => [k, true])) })); setError('Please complete the required fields.'); return; }
    setError(''); setStep(fromReview ? STEPS.length : Math.min(step + 1, STEPS.length)); setFromReview(false);
  };
  const goBack = () => { setError(''); setFromReview(false); setStep(Math.max(1, step - 1)); };
  const editStep = (n) => { setError(''); setFromReview(true); setStep(n); };
  const submitFromReview = () => {
    if (!allVitalValid) {
      setTriedSubmit(true);
      const first = STEPS.findIndex((s) => !s.keys.every((k) => vital[k]));
      setError('Please complete the required fields.');
      if (first >= 0) { setFromReview(true); setStep(first + 1); }
      return;
    }
    submitApplication();
  };
  const submitting = status === 'submitting';

  const fieldsFor = (n) => {
    switch (STEPS[n - 1].id) {
      case 'send': return (
        <>
          <Field label="Email" required value={form.email} onChange={(v) => update('email', v)} onBlur={() => markTouched('email')} error={emailError} placeholder="you@example.com" type="email" inputMode="email" />
          <p className="mp-note">{noWidow(`We collect what landlords need to make a good decision, not your SIN, bank details or driver's licence. Those come after an offer, not before. Aligned with ${humanRightsCodeName(listingProvince)} best practices.`)}</p>
        </>
      );
      case 'you': return (
        <>
          <div className="mp-names">
            <Field label="First name" field="firstName" required value={form.firstName} onChange={(v) => updateName('firstName', v)} onBlur={() => markTouched('firstName')} error={showErr('firstName') && !vital.firstName ? 'First name is required.' : ''} placeholder="Jane" autoComplete="given-name" maxLength={NAME_MAX.first} />
            <Field label="Last name" field="lastName" required value={form.lastName} onChange={(v) => updateName('lastName', v)} onBlur={() => markTouched('lastName')} error={showErr('lastName') && !vital.lastName ? 'Last name is required.' : ''} placeholder="Doe" autoComplete="family-name" maxLength={NAME_MAX.last} />
          </div>
          <DobField label="Date of birth" required value={form.dateOfBirth} onChange={updateDob} onBlur={() => markTouched('dateOfBirth')} error={dobError} hint={ageHint(ageRule)} youngestAge={youngestAge(ageRule, S4_MIN_AGE)} />
          {asksWithdrawn(form, ageRule) && (
            <SelectField label={WITHDRAWN_QUESTION} value={form.withdrawnFromParentalControl === true ? 'yes' : form.withdrawnFromParentalControl === false ? 'no' : ''} onChange={(v) => update('withdrawnFromParentalControl', v === 'yes' ? true : v === 'no' ? false : undefined)}
              options={[{ value: '', label: 'Select' }, { value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]} />
          )}
          <Field label="Phone" required value={form.phone} onChange={(v) => update('phone', formatPhone(v))} onBlur={() => markTouched('phone')} error={phoneError} placeholder="(416) 555-1234" type="tel" inputMode="tel" />
        </>
      );
      case 'work': return (
        <>
          <SelectField label="Employment type" value={form.employmentType} onChange={(v) => updateEmployment({ employmentType: v })} options={[
            { value: '', label: 'Select' }, { value: 'full-time', label: 'Full time' }, { value: 'part-time', label: 'Part time' }, { value: 'contract', label: 'Contract' }, { value: 'self-employed', label: 'Self employed (own or family business)' },
          ]} />
          <Field label="Job title" required value={form.jobTitle} onChange={(v) => update('jobTitle', v)} onBlur={() => markTouched('jobTitle')} error={showErr('jobTitle') && !vital.jobTitle ? 'Job title is required.' : ''} placeholder={selfEmployed ? 'Owner, electrician, consultant' : 'Software developer'} />
          <Field label={selfEmployed ? 'Registered business name' : 'Employer'} required value={form.employer} onChange={(v) => updateEmployment({ employer: v })} onBlur={() => markTouched('employer')}
            error={showErr('employer') && !vital.employer ? (selfEmployed ? 'Business name is required.' : 'Employer is required.') : ''}
            placeholder={selfEmployed ? 'Doe Electrical Ltd.' : 'Shopify'}
            hint={selfEmployed ? 'The business as it is registered: your own, or a family business you work for.' : undefined} />
          <Field label={selfEmployed ? 'Years in business' : 'Years at this job'} value={form.yearsAtJob} onChange={(v) => update('yearsAtJob', v)} placeholder="3" />
          <Field label="Annual income before tax (CAD)" required value={form.annualIncome} onChange={updateGross} onBlur={() => markTouched('annualIncome')} error={showErr('annualIncome') && !vital.annualIncome ? 'Annual income before tax is required.' : ''} placeholder="$85,000" format="money"
            hint="Gross: your yearly pay before deductions (offer letter or T4 box 14)." />
          {String(form.annualIncome).trim() && (
            <div>
              <Field label="Estimated after tax income (CAD per year)" value={form.netIncome} onChange={updateNet} format="money" placeholder="$63,000"
                hint={form.netIncomeSource === 'stated' ? 'You entered this yourself.' : `Estimate for ${provinceName(listingProvince)} at ${TAX_YEAR} rates (federal and provincial tax, CPP, EI). Correct it if yours is different.`} />
              {form.netIncomeSource === 'stated' && <button type="button" onClick={resetNetToEstimate} className="mp-link">Use the {provinceName(listingProvince)} estimate instead</button>}
            </div>
          )}
        </>
      );
      case 'rental': return (
        <>
          <p className="mp-note">{noWidow('A landlord who can vouch for your tenancy is the strongest signal you can give. It carries more weight than anything else on this form.')}</p>
          <SelectField label="Your rental situation" value={form.rentalStatus} onChange={updateRentalStatus} options={[
            { value: 'current', label: 'I am renting now' }, { value: 'previous', label: 'I have rented before, but not right now' }, { value: 'none', label: 'No previous rental to list' },
          ]} />
          {form.rentalStatus !== 'none' ? (
            <>
              <Field label={form.rentalStatus === 'current' ? 'Current rental address' : 'Most recent rental address'} value={form.previousAddress} onChange={(v) => update('previousAddress', v)} placeholder="456 Queen St, Toronto" />
              <div className="mp-grid2">
                <SelectField label="Time there, years" value={form.tenureYears} onChange={(v) => updateTenure({ tenureYears: v })} options={[{ value: '', label: 'Select' }, ...Array.from({ length: 10 }, (_, i) => ({ value: String(i), label: String(i) })), { value: '10', label: '10 or more' }]} />
                <SelectField label="Plus months" value={form.tenureMonths} onChange={(v) => updateTenure({ tenureMonths: v })} options={[{ value: '', label: '0' }, ...Array.from({ length: 11 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))]} />
                <Field label={form.rentalStatus === 'current' ? 'Current rent (CAD per month)' : 'Rent there (CAD per month)'} value={form.currentRent} onChange={(v) => update('currentRent', v)} placeholder="$2,200" format="money" />
              </div>
              <div className="mp-sub">
                <div className="mp-label">Landlord reference</div>
                <Field label={form.rentalStatus === 'current' ? 'Current landlord’s name' : 'That landlord’s name'} value={form.previousLandlordName} onChange={(v) => update('previousLandlordName', v)} placeholder="John Smith" />
                <div className="mp-grid2">
                  <Field label="Their email" value={form.prevLandlordEmail} onChange={(v) => updateReference({ prevLandlordEmail: v })} placeholder="landlord@email.com" type="email" inputMode="email" />
                  <Field label="Their phone" value={form.prevLandlordPhone} onChange={(v) => updateReference({ prevLandlordPhone: formatPhone(v) })} placeholder="(416) 555-0142" type="tel" inputMode="tel" />
                </div>
                <p className="mp-note">{noWidow('Either works, both is best. The listing realtor may ask them about the tenancy itself (rent paid on time, condition of the unit), never about you personally.')}</p>
              </div>
            </>
          ) : (
            <p className="mp-note">{noWidow('No problem. Plenty of strong applications start here; the rest of your application carries the weight.')}</p>
          )}
        </>
      );
      case 'move': return (
        <>
          <Field label="Desired move in date" required value={form.moveInDate} onChange={(v) => update('moveInDate', v)} onBlur={() => markTouched('moveInDate')} error={showErr('moveInDate') && !vital.moveInDate ? 'Move in date is required.' : ''} type="date" />
          {/* The tenant's own offer to pay rent upfront (lib/profilePersonal.js): optional, never
              required, never a deposit, never read by Fit. Asked only once db/030 has run. */}
          {invite?.asksPrepay ? (
            <SelectField label={`${PREPAY_QUESTION} (optional)`} field="prepayMonths" value={String(form.prepayMonths ?? '')} onChange={(v) => update('prepayMonths', v)} hint={PREPAY_NOTE}
              options={[{ value: '', label: 'Choose' }, { value: '0', label: 'None' }, ...[...new Set([...PREPAY_CHOICES, ...(Number(form.prepayMonths) ? [Number(form.prepayMonths)] : [])])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: n === 1 ? '1 month' : `${n} months` }))]} />
          ) : null}
        </>
      );
      case 'household': return (
        <>
          <div className="mp-grid2">
            <Field label="Total occupants" value={form.numberOfOccupants} onChange={(v) => update('numberOfOccupants', v)} placeholder="2" format="count" hint="Used only to check the unit's occupancy limit. Not scored." />
            <SelectField label="Smoking or vaping" value={form.smoker} onChange={(v) => update('smoker', v)} options={[{ value: 'no', label: 'No' }, { value: 'outdoor', label: 'Outdoor only' }, { value: 'yes', label: 'Yes' }]} />
          </div>
          {/* Structured pet capture, serialized into the stored pets string (serializePets). */}
          <ToggleField label="Do you have pets?" value={form.hasPets} onChange={(v) => updatePets({ hasPets: v })} />
          {form.hasPets && (
            <div className="mp-sub">
              <div className="mp-label">Pets</div>
              <div className="mp-grid2">
                <SelectField label="Type" value={form.petType} onChange={(v) => updatePets({ petType: v })} options={[{ value: 'cat', label: 'Cat' }, { value: 'dog', label: 'Dog' }, { value: 'catdog', label: 'Cats and dogs' }, { value: 'other', label: 'Other' }]} />
                <SelectField label="How many" value={form.petCount} onChange={(v) => updatePets({ petCount: v })} options={[{ value: '1', label: '1' }, { value: '2', label: '2' }, { value: '3+', label: '3 or more' }]} />
                <SelectField label="Size of largest (optional)" value={form.petSize} onChange={(v) => updatePets({ petSize: v })} options={[{ value: '', label: 'Select' }, { value: 'small', label: 'Small (under 25 lb)' }, { value: 'medium', label: 'Medium (25 to 60 lb)' }, { value: 'large', label: 'Large (over 60 lb)' }]} />
              </div>
              <ToggleField label="Spayed or neutered" value={form.petSpayedNeutered} onChange={(v) => updatePets({ petSpayedNeutered: v })} />
              <ToggleField label="House trained" value={form.petTrained} onChange={(v) => updatePets({ petTrained: v })} />
              <Field label="Anything else about your pets (optional)" value={form.petNotes} onChange={(v) => updatePets({ petNotes: v })} placeholder="Breed, temperament, vet records available" />
            </div>
          )}
          {/* Someone else on the lease fills their own form (lib/parties.js): the invite card comes after
              submission. Nothing about a relationship is asked here or there. */}
          <p className="mp-note">{noWidow('Applying with someone? After you submit, you can invite a co applicant, or a guarantor where the listing accepts one. They fill their own form.')}</p>
        </>
      );
      case 'refs': return (
        <>
          <p className="mp-note">{noWidow('Two people who can vouch for you. Named references with a way to reach them persuade more than "references available".')}</p>
          {[1, 2].map((n) => (
            <div key={n} className="mp-sub">
              <div className="mp-label">Reference {n}</div>
              <Field label="Full name" value={form[`reference${n}Name`]} onChange={(v) => update(`reference${n}Name`, v)} placeholder={n === 1 ? 'Sarah Johnson' : 'David Chen'} />
              <div className="mp-grid2">
                <Field label="Relationship" value={form[`reference${n}Relationship`]} onChange={(v) => update(`reference${n}Relationship`, v)} placeholder={n === 1 ? 'Current manager' : 'Friend of 5 years'} />
                <Field label="Phone or email" value={form[`reference${n}Contact`]} onChange={(v) => update(`reference${n}Contact`, v)} placeholder={n === 1 ? '416-555-0142' : 'dchen@email.com'} />
              </div>
            </div>
          ))}
        </>
      );
      default: return null;
    }
  };

  // The review card: the facts by step, an Edit per step, the one red Submit.
  const reviewCard = () => {
    const rows = reviewRows();
    const groups = [
      [1, ['Email']], [2, ['Full name', 'Age of majority', 'Phone']], [3, ['Income before tax', 'After tax', 'Employer', 'Business', 'Job title']],
      [4, ['Rental history']], [5, ['Move in date', 'Your offer']], [6, ['Pets']],
    ];
    return (
      <>
        {groups.map(([n, keys]) => {
          const mine = rows.filter(([k]) => keys.includes(k));
          if (!mine.length) return null;
          return (
            <div key={n}>
              <div className="mp-head" style={{ minHeight: 44 }}>
                <div className="mp-value" style={{ marginTop: 0 }}>{STEPS[n - 1].title}</div>
                <button type="button" onClick={() => editStep(n)} disabled={submitting} className="mp-link">Edit</button>
              </div>
              <div className="mp-facts" style={{ marginTop: 0 }}>
                {mine.map(([k, v]) => <div key={k} className="mp-fact"><div className="mp-label">{k}</div><div className="mp-value"><LinesText text={v || 'not set'} /></div></div>)}
              </div>
            </div>
          );
        })}
        {/* One tap apply: what the realtor also sees from the profile itself, through the share. */}
        {oneTap && sharePreview && (
          <div data-one-tap-share="">
            <div className="mp-head" style={{ minHeight: 44 }}><div className="mp-value" style={{ marginTop: 0 }}>Shared from your profile</div></div>
            <p className="mp-p">{noWidow(`${invite?.realtorName || 'This realtor'} also sees these from your profile, each with where it came from${sharePreview.documents.length ? ', and can open your income and employment documents for 14 days' : ''}. They never see your ID image. You see each view, and you can stop sharing from your profile at any time.`)}</p>
            <p className="mp-p" data-one-tap-personal="">{noWidow('If you added a photo, a few words about you or an offer to prepay rent, they see those too. Your words and your offer may go in the report they send a landlord, unless you turn that off in your profile. Your photo never does.')}</p>
            <ul className="mp-list" style={{ marginTop: 'var(--gap-line)' }}>
              {sharePreview.facts.map((x) => <li key={x.key} style={{ display: 'block' }}><div className="mp-label">{x.label}</div><div className={`mp-value${x.key === 'email' ? ' mp-addr' : ''}`}>{x.key === 'email' ? x.value : <LinesText text={x.value} />}</div><div className="mp-source">{noWidow(youLine(SOURCE.TYPED, x.at))}</div></li>)}
              {sharePreview.checks.map((x) => { const t = checkText(x); return <li key={x.kind} style={{ display: 'block' }}><div className="mp-label">{t.label}</div><div className="mp-value">{noWidow(t.value)}</div><div className="mp-source">{noWidow(x.line)}</div></li>; })}
              {sharePreview.documents.map((d) => <li key={d.id} style={{ display: 'block' }}><div className="mp-label">Document</div><div className="mp-value">{KIND_LABEL[d.kind] || 'Document'}</div><div className="mp-source">{noWidow('Can be opened for 14 days')}</div></li>)}
            </ul>
          </div>
        )}
      </>
    );
  };

  const stepCard = (n) => {
    const last = n === STEPS.length;
    return (
      <div key={n} id={`step-${pad(n)}`} className="rl-card mp-card mp-enter" style={{ scrollMarginTop: 'var(--s-4)' }} data-invited-review={last && invited ? '' : undefined}>
        <div className="mp-step">{`Step ${n} of ${STEPS.length}: ${STEPS[n - 1].title}`}</div>
        <div className="mp-progress" aria-hidden="true"><span style={{ width: `${Math.round((n / STEPS.length) * 100)}%` }} /></div>
        <div className="mp-form">{last ? reviewCard() : fieldsFor(n)}</div>
        {/* The consent for a Rentletter check: unticked, optional, above Submit. */}
        {last && consentReady && !invite?.sandbox ? <ConsentBox checked={verificationConsent} onChange={setVerificationConsent} disabled={submitting} style={{ marginTop: 'var(--gap-card)' }} /> : null}
        {error && n === step && <p role="alert" className="mp-alert" style={{ marginTop: 'var(--gap-card)' }}>{noWidow(error)}</p>}
        {last ? (
          <div className="mp-actions">
            <button type="button" onClick={submitFromReview} disabled={submitting} className="mp-btn mp-btn-red"><Pending busy={submitting} label="Submitting your application" tone="red">Submit</Pending></button>
            <button type="button" onClick={goBack} disabled={submitting} className="mp-link">Back</button>
          </div>
        ) : (
          <div className="mp-actions">
            <button type="button" onClick={goNext} className="mp-btn">Continue</button>
            {(step > 1 || fromReview) && <button type="button" onClick={fromReview ? () => { setFromReview(false); setStep(STEPS.length); } : goBack} className="mp-link">{fromReview ? 'Back to review' : 'Back'}</button>}
          </div>
        )}
        {last && <TermsLine style={{ marginTop: 'var(--gap-card)' }} />}
        {last && <p className="mp-note" style={{ marginTop: 'var(--gap-line)' }}>{noWidow(invited ? 'This creates a new application for this unit. Your earlier one is unchanged.' : 'This creates one application for this unit. Later changes go through your profile page.')}</p>}
      </div>
    );
  };

  const inkMute = C.inkInverseMute, inkText = C.inkInverse;
  // The listing's own terms, where it has them. With none there is no step and the form opens as it did.
  const terms = termsFromUnit(invite && invite.unit);
  const beforeApplying = terms.length > 0 && !prescreen.started;
  const startApplication = () => setPrescreen((p) => ({ ...p, started: true }));

  return (
    <>
      <Head>
        <title>Apply · Rentletter</title>
        <meta name="description" content="Submit your rental application, no account needed." />
      </Head>
      <GlobalStyle /><ProfileStyles />
      <style jsx global>{`.ap-about { margin: 0; white-space: pre-line; overflow-wrap: anywhere; text-wrap: pretty; color: ${C.ink}; }`}</style>
      <div className="mp-page">
        <TenantBar label="Rental application" />

        <div className="mp-wrap mp-sections">
          {status === 'loading' && <ScreenLoader label="Loading your application" />}

          {status === 'rented' && (
            <div className="rl-card mp-card">
              <h1 className="mp-h1">{noWidow('This unit has been leased.')}</h1>
              {keep.state === 'done' ? (
                <p className="mp-p" style={{ marginTop: 'var(--gap-line)', color: C.ink }}>{noWidow(keep.message)}</p>
              ) : (
                <form onSubmit={async (e) => {
                  e.preventDefault();
                  if (!isValidEmail(keepEmail)) { setKeep({ state: 'error', message: 'Please enter a valid email.' }); return; }
                  setKeep({ state: 'busy', message: '' });
                  try {
                    const r = await fetch('/api/pipeline/consent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ inviteToken: String(router.query.token || ''), email: keepEmail.trim() }) });
                    const j = await r.json().catch(() => ({}));
                    if (!r.ok || j?.error) { setKeep({ state: 'error', message: j?.error || 'Could not save that. Please try again.' }); return; }
                    setKeep({ state: 'done', message: j.message || 'Done.' });
                  } catch { setKeep({ state: 'error', message: 'Could not save that. Please try again.' }); }
                }} className="mp-form">
                  <p className="mp-p">{noWidow(`Want ${rented?.realtorName || 'the realtor'} to keep you in mind for similar units?`)}</p>
                  <div>
                    <label htmlFor="keep-email" className="mp-label" style={{ display: 'block' }}>Your email</label>
                    <input id="keep-email" type="email" inputMode="email" autoComplete="email" value={keepEmail} onChange={(e) => setKeepEmail(e.target.value)} placeholder="you@example.com" className="mp-input" style={{ marginTop: 'var(--gap-line)' }} />
                  </div>
                  {keep.state === 'error' && <p role="alert" className="mp-alert">{noWidow(keep.message)}</p>}
                  <button type="submit" disabled={keep.state === 'busy'} className="mp-btn"><Pending busy={keep.state === 'busy'} label="Saving your answer">Yes, keep me in mind</Pending></button>
                  <p className="mp-note">{noWidow('No account is created. Once you confirm from your email, it is kept for 60 days for this purpose only.')}</p>
                </form>
              )}
            </div>
          )}

          {status === 'archived' && (
            <div className="rl-card mp-card" data-apply-archived="">
              <h1 className="mp-h1">{noWidow('This listing is no longer taking applications.')}</h1>
              <p className="mp-p" style={{ marginTop: 'var(--gap-line)' }}>{noWidow('Ask the realtor who sent you the link about their other listings.')}</p>
            </div>
          )}

          {status === 'invalid' && (
            <div className="rl-card mp-card">
              <h1 className="mp-h1">{noWidow('This link is no longer active')}</h1>
              <p className="mp-p" style={{ marginTop: 'var(--gap-line)' }}>{noWidow(invalidMsg)}</p>
              <a href="/" className="mp-btn" style={{ marginTop: 'var(--gap-card)' }}>Go to Rentletter</a>
            </div>
          )}

          {status === 'saving' && (
            <div className="rl-card mp-card" role="status" aria-live="polite">
              <Eyebrow>Application submitted</Eyebrow>
              <h1 className="mp-h1" style={{ marginTop: 'var(--gap-line)' }}>{noWidow(saveHeld ? SAVING_COPY.heldTitle : SAVING_COPY.title)}</h1>
              <p className="mp-p" style={{ marginTop: 'var(--gap-line)' }}>{noWidow(saveHeld ? SAVING_COPY.heldBody : SAVING_COPY.body)}</p>
              {generated.current && (
                <div className="mp-fact" style={{ marginTop: 'var(--gap-card)' }}>
                  <div className="mp-label">Your application number</div>
                  <div className="mp-value num">{generated.current.applicationNumber}</div>
                </div>
              )}
              {saveHeld
                ? <button type="button" onClick={saveToListing} className="mp-btn mp-btn-red" style={{ marginTop: 'var(--gap-card)' }}>{SAVING_COPY.tryAgain}</button>
                : <Loader label="Saving your application" style={{ marginTop: 'var(--gap-card)' }} />}
            </div>
          )}

          {status === 'done' && result && (
            <div className="mp-stack">
              <div className="rl-card mp-card">
                <Eyebrow>Application submitted</Eyebrow>
                <h1 className="mp-h1" style={{ marginTop: 'var(--gap-line)' }}>{noWidow(`You are all set${form.fullName ? `, ${form.fullName.split(' ')[0]}` : ''}.`)}</h1>
                <p className="mp-p" style={{ marginTop: 'var(--gap-line)' }}>{noWidow(`Your application has been sent${invite?.realtorName ? ` to ${invite.realtorName}` : ''}${invite?.listingName ? ` for ${invite.listingName}` : ''}. Save your application number: it is how the listing realtor pulls up your application.`)}</p>
                <div className="mp-fact" style={{ marginTop: 'var(--gap-card)' }}>
                  <div className="mp-label">Your application number</div>
                  <div className="mp-h2 num" style={{ marginTop: 'var(--gap-line)' }}>{result.applicationNumber}</div>
                </div>
                <button type="button" onClick={copyNumber} className="mp-btn mp-btn-auto" style={{ marginTop: 'var(--gap-card)', display: 'flex', width: 'fit-content' }}>{copied ? 'Copied' : 'Copy the number'}</button>
                {/* One tap apply: the share request failed. The application is sent; the share alone is tried once more. */}
                {(shareState === 'failed' || shareState === 'retrying' || shareState === 'gave-up') && (
                  <div data-share-failed={shareState} role="status" style={{ marginTop: 'var(--gap-card)' }}>
                    <p className="mp-p">{noWidow("Your application was sent. Sharing your profile didn't go through.")}</p>
                    {shareState !== 'gave-up' && <button type="button" data-share-retry="" onClick={retryShare} disabled={shareState === 'retrying'} className="mp-btn mp-btn-auto" style={{ marginTop: 'var(--gap-line)', display: 'flex', width: 'fit-content' }}><Pending busy={shareState === 'retrying'} label="Sharing">Try again</Pending></button>}
                  </div>
                )}
                {shareState === 'retried' && <p className="mp-p" data-share-retried="" role="status" style={{ marginTop: 'var(--gap-card)' }}>{noWidow('Your profile is now shared with this realtor.')}</p>}
                {result.ownerToken && (
                  <>
                    <p className="mp-note" style={{ marginTop: 'var(--gap-card)' }}>{noWidow('Keep this private. Your owner key opens your profile, where you can see who viewed your application, update your details, revoke it, and apply to your next listing without retyping.')}</p>
                    {/* The link and the key each on a line of their own, whole (the key steps down below 345px). */}
                    <a href="/my-application" className="mp-link" style={{ display: 'flex', width: 'fit-content' }}>rentletter.ca/my-application</a>
                    <div className="mp-value mp-mono mp-key" style={{ wordBreak: 'break-all' }}>{result.ownerToken}</div>
                    {form.email && <p className="mp-note" style={{ marginTop: 'var(--gap-line)' }}>We also emailed a copy to <span className="mp-addr" style={{ display: 'block' }}>{`${form.email}.`}</span></p>}
                  </>
                )}
              </div>
              {/* The people on this application (components/tenant/PartiesCard.js): invited by name and
                  email, each to their own form. Only when the realtor received the application. */}
              {result.ownerToken && !invite?.sandbox && <PartiesCard applicationNumber={result.applicationNumber} ownerToken={result.ownerToken} acceptsGuarantor={invite ? invite.acceptsGuarantor !== false : null} />}
              {/* THE LAST STEP: documents now, on the tenant's own per file path (components/tenant/
                  DocumentUploader.js, the same control as /upload/[token]). The request was minted at
                  submission; the token here is the document request token, never owner_token. */}
              <div className="rl-card mp-card">
                {docs.state === 'done' ? (
                  <p className="mp-p" style={{ color: C.ink }}>{noWidow(`Done. ${docs.received} document${docs.received === 1 ? '' : 's'} added.`)}</p>
                ) : docs.state === 'skipped' ? (
                  <p className="mp-p">{noWidow('You can add documents any time from your confirmation email.')}</p>
                ) : (
                  <>
                    <h2 className="mp-h2">Add your documents</h2>
                    <p className="mp-p" style={{ marginTop: 'var(--gap-line)', color: C.ink }}>{noWidow('Two minutes. Your realtor sees a matched application instead of a waiting one.')}</p>
                    {/* The set rows render inside the uploader (lib/documentSet.js); the retention line sits between them and the drop zone. */}
                    <div style={{ marginTop: 'var(--gap-card)' }}>
                      {docRequest?.token ? (
                        <DocumentUploader token={docRequest.token} creditFirst={!!docRequest.askCreditReport} onDone={({ received }) => setDocs({ state: 'done', received })}
                          before={<p className="mp-note" style={{ marginBottom: 'var(--gap-card)' }}>{noWidow(`Held for ${invite?.realtorName || 'the realtor'}'s review for ${RETENTION_DAYS} days, then deleted. Do not upload anything showing your SIN.`)}</p>} />
                      ) : (
                        <>
                          <p className="mp-note">{noWidow(`Held for ${invite?.realtorName || 'the realtor'}'s review for ${RETENTION_DAYS} days, then deleted. Do not upload anything showing your SIN.`)}</p>
                          <ScreenLoader label="Preparing your upload link" fill={false} />
                          <p className="mp-note">{noWidow('The upload link is also in your confirmation email.')}</p>
                        </>
                      )}
                    </div>
                    <button type="button" onClick={() => setDocs({ state: 'skipped', received: 0 })} className="mp-link">Skip for now</button>
                  </>
                )}
              </div>
            </div>
          )}

          {(status === 'ready' || status === 'submitting') && (
            <>
              {/* The listing's photos, the cover first (components/apply/ListingGallery.js). With none, nothing is drawn. */}
              {/* The cover leads: edge to edge at the top on a phone. The listing's short description sits
                  right under it, as plain text with its line breaks kept; nothing in it is drawn as a link. */}
              {invite && Array.isArray(invite.photos) && invite.photos.length ? (
                <ListingGallery bleed photos={invite.photos} label={invite.listingName || invite.unit?.address || 'the listing'}>
                  {invite.unit?.description ? <p className="mp-p ap-about" data-listing-description="">{invite.unit.description}</p> : null}
                </ListingGallery>
              ) : invite?.unit?.description ? <p className="mp-p ap-about" data-listing-description="">{invite.unit.description}</p> : null}
              {/* Applying for banner from the resolved invite: the one ink surface on the page. */}
              {invite && (
                <div className="mp-ink">
                  <Eyebrow style={{ color: inkMute }}>You are applying to</Eyebrow>
                  <div className="mp-h2" style={{ color: C.onInk, marginTop: 'var(--gap-line)' }}>{noWidow(invite.listingName || invite.unit?.address || 'Rental unit')}</div>
                  {invite.unit && (() => {
                    const addr = invite.unit.address && invite.unit.address !== (invite.listingName || '') ? invite.unit.address : null;
                    // The newer facts (db/030) ride only on an answer that carries them: availability, dens, square footage, parking.
                    const newer = 'dens' in invite.unit;
                    const bits = [invite.unit.monthlyRent ? `${formatNumber(invite.unit.monthlyRent, { money: true })} per month` : null,
                      newer ? availabilityLabel({ available_now: invite.unit.availableNow, possession_date: invite.unit.availableFrom }) || null : null,
                      formatUnit(invite.unit.bedrooms, invite.unit.dens) || null, formatBaths(invite.unit.bathrooms) || null,
                      newer ? formatSqft(invite.unit.squareFeet) || null : null,
                      petsLabel(invite.unit.allowsPets) || null,
                      newer ? parkingLabel(invite.unit.parkingIncluded) : null];
                    return <>
                      {addr ? <div className="mp-p" style={{ color: inkText, marginTop: 'var(--gap-line)' }}>{noWidow(addr)}</div> : null}
                      <StatusPills tone="ink" label="The unit" items={bits} style={{ marginTop: 'var(--s-3)' }} />
                      {invite.unit.petsNote ? <div className="mp-p" data-pets-note="" style={{ color: inkText, marginTop: 'var(--gap-line)', overflowWrap: 'anywhere', textWrap: 'balance' }}>Pets: {invite.unit.petsNote}</div> : null}
                      {invite.unit.parkingDetails ? <div className="mp-p" data-parking-details="" style={{ color: inkText, marginTop: 'var(--gap-line)', overflowWrap: 'anywhere', textWrap: 'balance' }}>Parking: {invite.unit.parkingDetails}</div> : null}
                    </>;
                  })()}
                  {(invite.realtorName || invite.realtorBrokerage) && (
                    // Below 345px a size down and the brokerage on its own line (.mp-goes, components/tenant/ProfileFacts.js).
                    <div className="mp-p mp-goes" style={{ color: inkText, marginTop: 'var(--gap-line)' }}>{invite.realtorName && invite.realtorBrokerage
                      ? <>{noWidow(`Goes to ${invite.realtorName},`)} <span className="mp-goes-brok">{noWidow(invite.realtorBrokerage)}</span></>
                      : noWidow(`Goes to ${invite.realtorName || invite.realtorBrokerage}`)}</div>
                  )}
                </div>
              )}

              {/* Where the listing is, under its details and above the application: the dark map of the
                  building (components/maps/ListingMap.js), only for a listing whose address the realtor
                  picked. Without a point nothing is drawn and no gap is left. */}
              {invite?.unit?.location ? <ListingMap address={invite.unit.address || invite.listingName || ''} location={invite.unit.location} label={invite.listingName || invite.unit.address || 'the listing'} /> : null}

              <div className="mp-stack" ref={stackRef} style={{ scrollMarginTop: 'var(--s-4)' }}>
                {/* Before you apply: the listing's terms, each answered Yes or No, before anything of
                    the application shows. Then the account, the saved profile and the form, as ever. */}
                {beforeApplying ? <Prescreen terms={terms} answers={prescreen.answers} onAnswer={(key, answer) => setPrescreen((p) => ({ ...p, answers: { ...p.answers, [key]: answer } }))} onStart={startApplication} /> : (<>
                {/* Saved profile offer: the apply in seconds entry point, when this device or session holds
                    one. It unmounts the moment a choice is made; an error brings it back with the message. */}
                {/* An account whose email is not confirmed yet: applying with the profile waits for
                    the confirmation; the form below is the guest's, as for anyone. */}
                {account && !account.confirmed && <ConfirmBanner email={account.email} where="apply" />}
                {/* Signed out: Sign in and Create account, inline. A sign in continues here with the
                    profile filled in; nothing is sent by email for it. */}
                {accountsOn && !account && !(saved && saved.source === 'profile') && (prefill.state === 'idle' || prefill.state === 'error') && (
                  <div className="rl-card mp-card mp-enter" data-apply-account="">
                    <Eyebrow>Your account</Eyebrow>
                    <h2 className="mp-h2" style={{ marginTop: 'var(--gap-line)' }}>{noWidow(authOpen === 'signup' ? 'Create your tenant account' : authOpen === 'signin' ? 'Sign in to apply with your profile' : 'Apply with your Rentletter profile')}</h2>
                    <p className="mp-p" style={{ marginTop: 'var(--gap-line)' }}>{noWidow(authOpen === 'signup' ? 'Your name, your email and a password. Then carry on with this application.' : authOpen === 'signin' ? 'Your profile fills this application, and you check it before anything is sent.' : 'Sign in and your profile fills this application. New here? Create an account, or just fill in the form below.')}</p>
                    {authOpen
                      ? <TenantAuthForm key={authOpen} start={authOpen} onView={(v) => { if (v === 'signin' || v === 'signup') setAuthOpen(v); }} onDone={async () => { setAuthOpen(''); await findProfile(); }} />
                      : (
                        <div className="mp-actions">
                          <button type="button" className="mp-btn" data-apply-signin="" onClick={() => setAuthOpen('signin')}>Sign in</button>
                          <button type="button" className="mp-btn" data-apply-signup="" onClick={() => setAuthOpen('signup')}>Create account</button>
                        </div>
                      )}
                  </div>
                )}
                {/* One tap apply: a signed in tenant's own profile. */}
                {saved && saved.source === 'profile' && !invited && (prefill.state === 'idle' || prefill.state === 'error') && !prefill.dismissed && (
                  <div className="rl-card mp-card mp-enter" data-one-tap="">
                    <Eyebrow>One tap apply</Eyebrow>
                    <h2 className="mp-h2" style={{ marginTop: 'var(--gap-line)' }}>{noWidow('Apply with your profile')}</h2>
                    <p className="mp-p" style={{ marginTop: 'var(--gap-line)' }}>{noWidow('Your profile fills this application. You see exactly what is sent, and to whom, before you submit.')}</p>
                    <p className="mp-note mp-addr" style={{ marginTop: 'var(--gap-line)' }}>{saved.email}</p>
                    {prefill.state === 'error' && <p role="alert" className="mp-alert" style={{ marginTop: 'var(--gap-card)' }}>{noWidow(prefill.error)}</p>}
                    <div className="mp-actions">
                      <button type="button" data-one-tap-apply="" onClick={applyWithProfile} disabled={prefill.state === 'loading'} className="mp-btn"><Pending busy={prefill.state === 'loading'} label="Loading your profile">Apply with my profile</Pending></button>
                      <button type="button" onClick={() => setPrefill((p) => ({ ...p, dismissed: true }))} className="mp-link">Start fresh</button>
                    </div>
                  </div>
                )}
                {saved && saved.source !== 'profile' && !invited && (prefill.state === 'idle' || prefill.state === 'error') && !prefill.dismissed && (
                  <div className="rl-card mp-card mp-enter">
                    <Eyebrow>Apply in seconds</Eyebrow>
                    <h2 className="mp-h2" style={{ marginTop: 'var(--gap-line)' }}>{noWidow('Fill this application from your saved profile')}</h2>
                    <p className="mp-p" style={{ marginTop: 'var(--gap-line)' }}>
                      {saved.source === 'profile'
                        ? <>{noWidow(`We bring over the details saved on your profile (${saved.email}): employment, income, rental history, household. You check it and confirm before anything is sent to this realtor.`)}</>
                        : <>{noWidow(`We bring over what you entered for ${saved.app}: employment, income, rental history, household. You check it and confirm before anything is sent to this realtor.`)}</>}
                    </p>
                    {prefill.state === 'error' && (
                      <p role="alert" className="mp-alert" style={{ marginTop: 'var(--gap-card)' }}>{noWidow(prefill.error)} {/revoked/i.test(prefill.error) && <a href="/my-application" style={{ color: C.ink, fontWeight: 700 }}>Open my profile</a>}</p>
                    )}
                    <div className="mp-actions">
                      <button type="button" onClick={applySavedProfile} disabled={prefill.state === 'loading'} className="mp-btn"><Pending busy={prefill.state === 'loading'} label="Loading your profile">Use my saved profile</Pending></button>
                      <button type="button" onClick={() => setPrefill((p) => ({ ...p, dismissed: true }))} className="mp-link">Start fresh</button>
                    </div>
                  </div>
                )}
                {prefill.state === 'applied' && !oneTap && (
                  <div role="status" className="rl-card mp-card mp-enter">
                    <p className="mp-p" style={{ color: C.ink }}>{noWidow('Filled from your saved profile. Check each step, especially income and your move in date, then submit. This creates a separate application for this listing; what you confirm here becomes your profile’s latest details.')}</p>
                    {prefill.source?.address && form.apartmentAddress && prefill.source.address.trim().toLowerCase() === form.apartmentAddress.trim().toLowerCase() && (
                      <p className="mp-note" style={{ marginTop: 'var(--gap-card)' }}>{noWidow(`Your saved profile was already submitted for this same address (${prefill.source.app}). Submitting again adds a second application to the realtor's list. If you only want to update details, edit your profile instead.`)}</p>
                    )}
                  </div>
                )}
                {stepCard(step)}
                </>)}
              </div>
            </>
          )}
        </div>
      </div>
      <SiteFooter />
    </>
  );
}
