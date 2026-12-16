// components/dashboard/ListingView.js
// ONE listing: extracted verbatim from pages/listing/[id].js so the real page (Supabase SSR)
// and /demo/dashboard (in-memory fixture) render the SAME component. All I/O goes through
// useAdapter() (lib/dashboardAdapter).
import React, { startTransition, useState, useEffect, useMemo, useRef } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import { GlobalStyle, Icon, TickMeter, ConfirmSheet, StatusPills, StackedLines } from '../../components/ui';
import { isStandalone } from '../../lib/standalone';
import { C, R, SH } from '../../components/theme';
import DashShell from './DashShell';
import Sheet from '../Sheet';
import { go, linkProps, takeWarm, forgetWarm, applicantsUrl, rememberProfile, rememberListings, rememberApplicants, seenApplicants, rememberScreenView, prefetchCode, useTakeOver } from '../nav/routes';
import { useLoadWatch, LoadFailed, CarriedTitle } from '../nav/RouteLoader';
import { Reveal, ScreenLoader } from '../brand/Loader';
import ListingSetupModal from '../../components/listings/ListingSetupModal';
import ApplicantDocIntel from '../../components/dashboard/ApplicantDocIntel';
import SharedProfile from '../../components/dashboard/SharedProfile';
import ScreeningChecklist from '../../components/dashboard/ScreeningChecklist';
import { IntegrityLine } from '../../components/dashboard/IntegrityChecks';
import DocumentViewer from '../../components/dashboard/DocumentViewer';
import { computeFit, compareFit, capOf, fitLine } from '../../lib/fitScore';
import { incomeIsJoint, householdIncomeOf } from '../../lib/jointIncome';
import { notShared, NOT_SHARED, referenceCount } from '../../lib/referredCopy';
import Paywall from './Paywall';
import { getEntitlement } from '../../lib/entitlements';
import { billingOff } from '../../lib/billingOff';
import { signingName, cleanSignature, SIGNATURE_MAX } from '../../lib/reportSignature';
import { needsBrandingHint, BRANDING_HINT, BRANDING_HINT_LINK } from '../../lib/justInTime';
import { AnimatedScore, useFlip, ReportDeparture, MotionStyles } from '../motion';
import SwipeCard from '../motion/swipe';
import { CURVE, DURATION, prefersReducedMotion, cardTap } from '../../lib/motion';
import { formatUnit, formatBaths, formatSqft, propertyTypeLabel } from '../../lib/unitType';
import { petsChoice, petsLabel, parkingLabel, availabilityLabel } from '../../lib/unitRules';
import { prepayLine, PREPAY_LABEL } from '../../lib/profilePersonal';
import { editedAfterVerification } from '../../lib/profileEdits';
import CompareTenants, { toNum, smokerLabel, employmentTypeFromTitle } from '../../components/dashboard/CompareTenants';
import { SET_ASIDE_REASONS, reasonLabel } from '../../lib/setAsideReasons';
import { synthesisLine } from '../../lib/applicantSynthesis';
import { applicantState, stateLabel, processState, offersReconsider, offersShortlist, reconsideredLine, RECONSIDER_COPY, RECONSIDER_REASON_LABELS } from '../../lib/applicantState';
import { DECISION_STATUS, DECISION_PRIORITY, isWithdrawn, isActive, isSetAside as isSetAsideApplicant, isFinalist } from '../../lib/listingApplicantsVocabulary';
import ReferModal from '../../components/dashboard/ReferModal';
import FloatLayer from '../FloatLayer';
import ReferralCaution from '../../components/dashboard/ReferralCaution';
import { OPEN_EVENT } from '../../components/dashboard/AssistantBell';
import { GO_EVENT } from '../../components/dashboard/actionNav';
import { patchSignalsListing, patchSignalsListingRow } from '../../lib/assistantStore';
import { deleteCheck, archiveAvailable, isArchived, NOT_DELETABLE_LINE } from '../../lib/listingArchiveRule';
import { statePills } from '../../lib/listingStateLine.js';
import { noWidow } from '../../lib/typeset.js';
import { duplicateLine } from '../../lib/duplicates.js';
import { listingOpen } from '../../lib/listingState.js';
import { LEGACY_LISTING_STATUS, APPLICATION_STATE, RECONSIDER_REASONS, listingStanding, applicantStanding, canTransition, withLocalDecision, withLocalListingStatus, carriedListingColumns, reconsideredLocalColumns, holdsListing } from '../../lib/application-state.js';
import { boardRows } from '../../lib/boardDetails';
import FormDataSheet from './FormDataSheet';
import SendReportSheet, { afterSheet } from './SendReportSheet';
import { sentPills, answerLine } from '../../lib/reportSnapshot.js';
import { listingProvince, formatListingDate } from '../../lib/dates.js';
import { locationOf } from '../../lib/places.js';
import ListingMap from '../maps/ListingMap';
import { postKitTexts, shortUrl as shortUrlFor, addressSlug } from '../../lib/shortLink.js';
import qrcode from 'qrcode-generator';
import { useAdapter } from '../../lib/dashboardAdapter';
import { referralsEnabled } from '../../lib/features';
import { displayAddress, displayLabel } from '../../lib/listingAddress';
import { creditLines } from '../../lib/creditShared';
import { CREDIT_ONLY_LINE } from '../../lib/stateLabels';
import { partyFacts, INVITE_CARD } from '../../lib/parties';
import { Pending } from '../brand/Loader';
import RentletterCheck, { CheckResult } from '../verification/RentletterCheck';
import EditCheck from '../documentCheck/EditCheck';
import VerificationSection from '../verification/VerificationSection';
import { prescreenView } from '../../lib/prescreen';
import useCredits from '../verification/useCredits';
import { SampleTag, SampleNote, RemoveSample } from '../onboarding/SampleTag';
import { TOUR_OPEN_EVENT } from '../../lib/onboarding/tour';
import { SAMPLE_LINES, SAMPLE_CHECK_NAME, SAMPLE_EDITED_NAME, SAMPLE_TOUR_NAMES, isSampleListing, isSampleApplicant, sampleCheck } from '../../lib/onboarding/sampleData';

// One row of the Details fold. The label holds one line on the left edge; the value holds the right
// edge. A value that fits beside its label whole sits there; one that does not wraps (flex wrap) to
// its own lines under the label, still on the right edge, balanced so no line is left short or alone.
const Row = ({ label, value }) => (
  <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: 'var(--s-4)', rowGap: 'var(--s-1)', padding: 'var(--s-2) 0', borderBottom: `1px solid ${C.rule}` }}>
    <span style={{ fontSize: 'var(--t-body-2)', color: C.inkMute, fontWeight: 600, flex: 'none', whiteSpace: 'nowrap' }}>{label}</span>
    <span style={{ fontSize: 'var(--t-body-2)', color: C.ink, fontWeight: 600, flex: '1 1 auto', textAlign: 'right', minWidth: 0, overflowWrap: 'anywhere', textWrap: 'balance' }}>{value}</span>
  </div>
);

const yn = (b) => (b ? 'Yes' : 'No');
// A post kit text as shown: the link on a line of its own, never broken inside itself, and the words
// before and after it each a balanced block, so no word is left alone beside the link at any width.
// Below 345px wide the link line takes the 14px body size (lv-kit-link, below), so the widest code
// the alphabet allows still fits. Display only; the copy stays plain.
const kitDisplay = (text) => String(text).split(/(https?:\/\/\S+)/).filter((part) => part.trim()).map((part, i) => (/^https?:\/\//.test(part)
  ? <span key={i} className="lv-kit-link" data-kit-link="" style={{ display: 'block', whiteSpace: 'nowrap' }}>{part}</span>
  : <span key={i} style={{ display: 'block', textWrap: 'balance' }}>{part.trim()}</span>));

function initialsOf(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'not set';
  return (parts[0][0] + (parts[1] ? parts[1][0] : '')).toUpperCase();
}

// The initials of a name, for the applicant card's mark at 1440 and wider: the first letter of
// its first two words.
const markOf = (name) => String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

export default function ListingView({ initialProfile, initialListing, initialApplicants }) {
  const adapter = useAdapter();
  // The realtor's credits for Rentletter checks (components/verification): null until read, and
  // not ready where db/036 has not run, so the request shows nothing.
  const { credits, reload: reloadCredits } = useCredits();
  const router = useRouter();
  const [profile, setProfile] = useState(initialProfile);
  // Access verdict (lib/entitlements.js) — read only; the paywall replaces the page when false.
  // Billing off (lib/billingOff.js): never locked.
  const entitlement = getEntitlement(profile); const locked = !billingOff() && !entitlement.canUseProduct;
  const [listing, setListing] = useState(initialListing);
  // The cover photo leads the page (pages/api/listings/photos.js, the realtor's own listing). None,
  // or photos not set up yet: nothing is drawn and the page is as it was.
  const [cover, setCover] = useState(null);
  const coverFor = listing && listing.id ? listing.id : null;
  // An answer that lands while the realtor types (in the listing form, the send sheet or any field on
  // this page) is drawn as a transition, so it never puts the field back as it was before the key
  // (pages/admin/checks.js answered; tests/routes/photosWebkit.test.mjs holds it).
  useEffect(() => {
    if (!coverFor) return undefined;
    let live = true;
    setCover(null);
    adapter.fetch('/api/listings/photos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ listingId: coverFor, action: 'list' }) })
      .then((r) => (r.ok ? r.json() : null)).then((j) => { if (live && j && j.available && Array.isArray(j.photos) && j.photos[0] && j.photos[0].url) startTransition(() => setCover(j.photos[0].url)); }).catch(() => {});
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coverFor]);
  // What this screen shows, kept for the screens that follow (components/nav/routes.js).
  useEffect(() => { rememberProfile(profile); }, [profile]);
  useEffect(() => { if (listing) rememberListings([listing]); }, [listing]);
  // initialApplicants null: the page came by a tap inside the app (pages/listing/[id].js), so the
  // applicants load here, through the same read the page refreshes with, usually already started
  // on the touch (components/nav/routes.js). Applicants seen earlier this session show at once
  // and are refreshed behind; otherwise the whole screen waits behind the door Loader (Reveal).
  const [applicants, setApplicants] = useState(() => initialApplicants || seenApplicants(initialListing?.id) || []);
  const [applicantsLoaded, setApplicantsLoaded] = useState(() => initialApplicants != null || seenApplicants(initialListing?.id) != null);
  // Each retry (the load watch below) is a new round: a live request, never the one that did not land.
  const [applicantsRound, setApplicantsRound] = useState(0);
  // The page taking over this screen as it was seen (components/nav/RouteFrame.js keeps the screen):
  // what the server just sent replaces what it showed, and when the page came without applicants
  // (a tap inside the app) they are read again behind, as a fresh draw would (`sent` below).
  const [sent, setSent] = useState(0);
  useTakeOver([initialProfile, initialListing, initialApplicants], () => {
    if (initialProfile) setProfile(initialProfile);
    if (initialListing) setListing(initialListing);
    if (initialApplicants) { setApplicants(initialApplicants); setApplicantsLoaded(true); } else setSent((n) => n + 1);
  });
  useEffect(() => {
    if (initialApplicants != null || !initialListing?.id) return undefined;
    let cancelled = false;
    (async () => {
      const url = applicantsUrl(initialListing.id);
      let list = null;
      try {
        if (applicantsRound > 0) forgetWarm(url);
        const warmed = adapter.kind === 'real' && applicantsRound === 0 ? takeWarm(url) : null;
        if (warmed) { const w = await warmed; if (w.ok && Array.isArray(w.json?.applicants)) list = w.json.applicants; }
        if (!list) { const r = await adapter.fetch(url); const j = await r.json().catch(() => ({})); if (r.ok && Array.isArray(j.applicants)) list = j.applicants; }
      } catch (e) { list = null; }
      if (cancelled) return;
      startTransition(() => {
        if (list) setApplicants(list); else if (!seenApplicants(initialListing.id)) setError('Could not load the applicants. Pull down or reopen the listing to try again.');
        setApplicantsLoaded(true);
      });
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applicantsRound, sent]);
  // Never an endless wait: applicants that have not landed are asked for once more after 4 seconds,
  // then the line and the pill take the Loader's place (components/nav/RouteLoader.js).
  const applicantsWatch = useLoadWatch(!applicantsLoaded, () => setApplicantsRound((n) => n + 1));
  useEffect(() => { if (applicantsLoaded) rememberApplicants(initialListing?.id, applicants); }, [applicantsLoaded, applicants, initialListing?.id]);
  // This screen as it stands, so a return to it within the session shows at once
  // (components/nav/routes.js rememberScreenView). The app only: the sandbox draws its own views.
  useEffect(() => {
    if (adapter.kind !== 'real' || !applicantsLoaded || !listing) return;
    rememberScreenView(`/listing/${encodeURIComponent(listing.id)}`, { initialProfile: profile, initialListing: listing, initialApplicants: applicants });
  }, [adapter.kind, applicantsLoaded, listing, profile, applicants]);
  // Once on view: the code of the screens one tap away, when idle.
  useEffect(() => { if (adapter.kind === 'real' && applicantsLoaded) prefetchCode(['/dashboard', '/profile']); }, [adapter.kind, applicantsLoaded]);
  // Realtor→realtor handoff: referrals this realtor has sent for applicants on this listing
  // (keyed by linkId) + the applicant being referred right now.
  const [referrals, setReferrals] = useState({});
  const [referFor, setReferFor] = useState(null);
  // "Rentletter noticed" card actions: focus an applicant's document request (optionally as a
  // renewal) or email the report — the same things the buttons below do.
  const [focusDocFor, setFocusDocFor] = useState(null); // { linkId, renew }
  // ── Per-applicant reviewed state (db/reviewed-at.sql). An applicant is "reviewed" the first
  // time the realtor OPENS their card here — never on page load, never by scrolling past.
  // Every card rests collapsed (name, score, verified state, one line of synthesis). ONE card is
  // open at a time: opening another closes the first. Opening records the review.
  const [openId, setOpenId] = useState(null);
  // Sections inside the open card, keyed `${linkId}:${section}`; unset means the section default.
  const [sectionState, setSectionState] = useState({});
  const sectionOpen = (linkId, key, def) => { const v = sectionState[`${linkId}:${key}`]; return v == null ? def : v; };
  const toggleSection = (linkId, key, def) => setSectionState((m) => ({ ...m, [`${linkId}:${key}`]: !sectionOpen(linkId, key, def) }));
  const tracking = applicants.some((a) => a.reviewTracking);
  const isUnreviewed = (a) => a.reviewTracking && !a.reviewedAt && !isWithdrawn(a);
  const unreviewed = applicants.filter(isUnreviewed);
  const openApplicant = async (a) => {
    setOpenId(a.linkId);
    if (!isUnreviewed(a)) return;
    const at = new Date().toISOString();
    setApplicants((prev) => prev.map((x) => (x.linkId === a.linkId ? { ...x, reviewedAt: at } : x)));
    try { await adapter.fetch('/api/applicants/reviewed', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ linkId: a.linkId }) }); }
    catch (e) { /* optimistic; the route owns the write */ }
  };
  const toggleApplicant = (a) => { if (openId === a.linkId) setOpenId(null); else openApplicant(a); };
  // "Request documents" — from a Noticed card here or from the home page (deep link
  // #docs=<linkId>[&renew]). Unreviewed cards render COLLAPSED, and the document-request panel
  // only exists inside an expanded card, so this must open the card first (which also marks it
  // reviewed — exactly what clicking Open does), then scroll to it and light up the panel.
  const focusApplicantDocs = (linkId, renew = false) => {
    const a = applicants.find((x) => x.linkId === linkId); if (!a) return;
    openApplicant(a);
    setFocusDocFor({ linkId, renew: !!renew, at: Date.now() });
    setTimeout(() => document.getElementById(`applicant-${linkId}`)?.scrollIntoView({ block: 'start', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 30);
  };
  // Held documents (db/documents.sql): View fetches a 60 second signed URL through the route and
  // opens the in app viewer; Delete all removes every held file for the applicant. Both return an
  // error string for the caller to show, or null.
  const [viewer, setViewer] = useState(null);
  const viewDocument = async (doc) => {
    try {
      const r = await adapter.fetch('/api/documents/open', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ documentId: doc.id }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return j.error || 'Could not open that document.';
      const at = new Date().toISOString();
      setApplicants((prev) => prev.map((x) => (Array.isArray(x.storedDocuments) && x.storedDocuments.some((d) => d.id === doc.id) ? { ...x, storedDocuments: x.storedDocuments.map((d) => (d.id === doc.id ? { ...d, openedCount: (d.openedCount || 0) + 1, lastOpenedAt: at } : d)) } : x)));
      setViewer({ url: j.url, mime: j.mime, kind: j.kind || doc.kind });
      return null;
    } catch (e) { return 'Could not open that document.'; }
  };
  const deleteDocuments = async (linkId) => {
    try {
      const r = await adapter.fetch('/api/documents/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ listingApplicantId: linkId }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return j.error || 'Could not delete those documents.';
      setApplicants((prev) => prev.map((x) => (x.linkId === linkId && Array.isArray(x.storedDocuments) ? { ...x, storedDocuments: x.storedDocuments.map((d) => (d.deletedAt ? d : { ...d, deletedAt: j.deletedAt, deletedBy: j.deletedBy })) } : x)));
      return null;
    } catch (e) { return 'Could not delete those documents.'; }
  };
  // "Verify" on a matched card: open it and land on the screening checklist.
  const focusChecklist = (linkId) => {
    const a = applicants.find((x) => x.linkId === linkId); if (!a) return;
    openApplicant(a);
    setTimeout(() => document.getElementById(`checklist-${linkId}`)?.scrollIntoView({ block: 'start', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 30);
  };
  // A confirmation changed: keep the row and recompute Fit here so the header label and number
  // move at once (same computeFit the server runs, lib/fitScore.js; listing is the current row).
  const patchConfirmations = (linkId, confirmations) => setApplicants((prev) => prev.map((x) => (x.linkId === linkId
    ? { ...x, confirmations, application: { ...x.application, fit: computeFit({ application: x.application, listing, verification: x.docVerifications?.[0] || null, confirmations }) } }
    : x)));
  const onNoticeAction = (a) => {
    if (a.type === 'panel') { window.dispatchEvent(new CustomEvent(OPEN_EVENT)); return; }
    if (a.event === 'request-docs') focusApplicantDocs(a.linkId, a.renew);
    else if (a.event === 'send-report') {
      document.getElementById('report')?.scrollIntoView({ block: 'start', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      openSend();
    }
  };
  // Where an action item lands: ?applicant={linkId}&panel=checklist|documents|report (lib/actions.js),
  // or the same through the go event when this listing page is already open. Expands the applicant,
  // scrolls the card (or the named section) under the static header, opens the named panel. The
  // page settles asynchronously, so the aim is repeated once.
  const [focusDocIntel, setFocusDocIntel] = useState(null);
  const goTo = (linkId, panel) => {
    const behavior = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    if (panel === 'report' || !linkId) { const aim = () => document.getElementById('report')?.scrollIntoView({ block: 'start', behavior }); [0, 700].forEach((ms) => setTimeout(aim, ms)); return; }
    const a = applicants.find((x) => x.linkId === linkId); if (!a) return;
    if (panel === 'documents') { focusApplicantDocs(linkId); setFocusDocIntel({ linkId, at: Date.now() }); return; }
    openApplicant(a);
    const id = panel === 'checklist' ? `checklist-${linkId}` : `applicant-${linkId}`;
    const aim = () => (document.getElementById(id) || document.getElementById(`applicant-${linkId}`))?.scrollIntoView({ block: 'start', behavior });
    [60, 700].forEach((ms) => setTimeout(aim, ms));
  };
  useEffect(() => {
    window.__rlListingId = listing?.id || null;
    const onGo = (e) => { const d = e.detail || {}; goTo(d.linkId || null, d.panel || 'documents'); };
    window.addEventListener(GO_EVENT, onGo);
    return () => { window.removeEventListener(GO_EVENT, onGo); if (window.__rlListingId === listing?.id) window.__rlListingId = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listing?.id, applicants]);
  // Deep links: ?applicant=&panel= (above), then the older #docs=<linkId>[&renew] and #report. The
  // query params are removed once handled so a reload does not re expand. They wait for the
  // applicants, which may still be loading after a tap inside the app.
  const deepLinked = useRef(false);
  useEffect(() => {
    if (!applicantsLoaded || deepLinked.current) return undefined;
    deepLinked.current = true;
    const params = new URLSearchParams(window.location.search);
    const panel = params.get('panel');
    if (panel === 'checklist' || panel === 'documents' || panel === 'report') {
      const linkId = params.get('applicant');
      params.delete('applicant'); params.delete('panel');
      const q = params.toString();
      window.history.replaceState(null, '', `${window.location.pathname}${q ? `?${q}` : ''}${window.location.hash || ''}`);
      goTo(linkId, panel);
      return undefined;
    }
    const hash = String(window.location.hash || '');
    const m = hash.match(/^#docs=([^&]+)(&renew)?$/);
    if (m) { focusApplicantDocs(decodeURIComponent(m[1]), !!m[2]); return undefined; }
    if (hash !== '#report') return undefined;
    const behavior = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    const aim = () => document.getElementById('report')?.scrollIntoView({ block: 'start', behavior });
    const timers = [0, 700, 1600].map((ms) => setTimeout(aim, ms));
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applicantsLoaded]);
  useEffect(() => {
    if (!listing?.id || !referralsEnabled()) return; // lib/features.js: no referral read while paused
    adapter.fetch(`/api/referrals/list?listingId=${encodeURIComponent(listing.id)}`).then((r) => (r.ok ? r.json() : { byLink: {} })).then((j) => startTransition(() => setReferrals(j.byLink || {}))).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listing?.id]);
  const [editOpen, setEditOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [setAsideFor, setSetAsideFor] = useState(null); // applicant link being set aside
  const [setAsideCode, setSetAsideCode] = useState('');
  const [setAsideNote, setSetAsideNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const say = (msg) => setToast(msg);
  useEffect(() => { if (!toast) return undefined; const t = setTimeout(() => setToast(''), 6000); return () => clearTimeout(t); }, [toast]);
  const [inviteUrl, setInviteUrl] = useState(initialListing.invite_url || '');
  // Signing name on reports (lib/reportSignature): profiles.report_signature wins, else the display
  // name. Editable here because the person signing a report is not always the account holder.
  const [sigEditing, setSigEditing] = useState(false);
  const [sigDraft, setSigDraft] = useState('');
  const [sigBusy, setSigBusy] = useState(false);
  const saveSignature = async () => {
    const v = cleanSignature(sigDraft); setSigBusy(true);
    try {
      const r = await adapter.fetch('/api/profile/update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ report_signature: v || null }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j?.error) setError(j?.error || 'Could not save the signing name.'); else { setProfile((p) => ({ ...(j.profile || p), report_signature: v || null })); setSigEditing(false); }
    } catch (e) { setError('Could not save the signing name.'); }
    setSigBusy(false);
  };
  const [inviteLoading, setInviteLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  // THE POST KIT: the short link's code (from the invite route, minted lazily on first load for
  // a live invite that has none), the fold, and which Copy reads Copied for two seconds.
  const [shortCode, setShortCode] = useState(null);
  const [kitOpen, setKitOpen] = useState(false);
  const [kitCopied, setKitCopied] = useState('');
  const [addRL, setAddRL] = useState('');
  const [detailsOpen, setDetailsOpen] = useState(false); // the fold: closed on every visit, no persistence
  const [addOpen, setAddOpen] = useState(false); // "Add by application number" reveals the field
  const [addLoading, setAddLoading] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [textBusy, setTextBusy] = useState(false);
  const [textCopied, setTextCopied] = useState(false);
  const [sendMsg, setSendMsg] = useState('');
  // The sample listing (lib/onboarding): tagged on the listing, on every applicant and on its
  // report; what would send, share or spend says in a sheet that it is a sample; and the finished
  // Rentletter check its strongest applicant shows is made here, never read from the database.
  const sample = isSampleListing(listing);
  const [sampleNote, setSampleNote] = useState('');
  const sampleRentletter = useMemo(() => ({ ready: true, consent: true, check: sampleCheck() }), []);
  // The tour asks for a sample applicant's card to be open (components/onboarding/Tour.js): the one
  // whose credit report looks edited, then the one with the finished sample check.
  // Only on the sample listing, and only a sample applicant: a real one is never opened by it.
  useEffect(() => {
    if (!sample) return undefined;
    const open = (e) => { const who = e && e.detail && e.detail.who; if (who === 'none') { setOpenId(null); return; } const name = SAMPLE_TOUR_NAMES[who]; const a = name ? applicants.find((x) => isSampleApplicant(x) && x.application.full_name === name) : null; if (a) setOpenId((cur) => (cur === a.linkId ? cur : a.linkId)); };
    window.addEventListener(TOUR_OPEN_EVENT, open);
    return () => window.removeEventListener(TOUR_OPEN_EVENT, open);
  }, [sample, applicants]);
  const [departToken, setDepartToken] = useState(0); // the report leaving the screen after a successful send
  const rankedRef = useRef(null); const asideRef = useRef(null);
  // ── Direct manipulation (components/motion/swipe.js). A card pushed past the threshold commits
  // its decision at once; it then stays in place for one beat while it slides out (departing),
  // after which it re-renders in its new list and FLIP closes the gap. `recent` is the inline
  // undo for a drag commit; the buttons keep their own paths untouched.
  const [departing, setDeparting] = useState({}); // linkId -> { side, wasSetAside }
  const [recent, setRecent] = useState(null); // { linkId, kind, prev } for the inline Undo
  const recentTimer = useRef(null);
  const dragSetAsideRef = useRef(null); // linkId whose set aside sheet was opened by a drag
  const [hintFor, setHintFor] = useState(null); // the card that nudges once, on the first visit
  const [hintText, setHintText] = useState(false);
  const depart = (linkId, side, wasSetAside) => {
    setDeparting((d) => ({ ...d, [linkId]: { side, wasSetAside } }));
    setTimeout(() => setDeparting((d) => { const n = { ...d }; delete n[linkId]; return n; }), prefersReducedMotion() ? 0 : DURATION.base + 40);
  };
  const noteRecent = (linkId, kind, prev) => { setRecent({ linkId, kind, prev }); clearTimeout(recentTimer.current); recentTimer.current = setTimeout(() => setRecent(null), 7000); };
  useEffect(() => () => clearTimeout(recentTimer.current), []);

  const saveEdit = async (values) => {
    setSaving(true);
    setError('');
    try {
      const r = await adapter.fetch('/api/listings/update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ listingId: listing.id, ...values }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j?.error) { setError(j?.error || 'Could not save changes.'); setSaving(false); return; }
      setListing((l) => ({ ...l, ...(j.listing || values) }));
      setSaving(false);
      setEditOpen(false);
      backFromEdit();
      refreshApplicants(); // scores and rent shares are derived from the listing's current rent at read time
    } catch (e) {
      setError('Could not save changes.'); setSaving(false);
    }
  };

  // Mark as leased (the stored status is still 'rented'), close, reopen: POST /api/listings/status (session, entitlement, ownership on
  // the server). The sheet asks who got it; the chosen applicant becomes rented_link_id.
  const [rentedOpen, setRentedOpen] = useState(false);
  const [rentedPick, setRentedPick] = useState('outside');
  const [rentedNotify, setRentedNotify] = useState(true);
  const [statusBusy, setStatusBusy] = useState(false);
  // onRefused(answer): a move the state machine refused (409, illegal_transition) goes to the
  // caller, which says what to do next, in place of the generic error.
  const [notReached, setNotReached] = useState([]); // [{ name, reason }] from the last status change
  const setStatus = async (status, extra = {}, { onRefused } = {}) => {
    setStatusBusy(true); setError(''); setNotReached([]);
    try {
      const r = await adapter.fetch('/api/listings/status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ listingId: listing.id, status, ...extra }) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 409 && j?.code === 'illegal_transition' && onRefused) { onRefused(j); return false; }
      if (!r.ok || j?.error) { setError(j?.error || 'Could not update the listing.'); return false; }
      // Who the messages did not reach (no email on file, a failed send), by name.
      setNotReached(Array.isArray(j.notReached) ? j.notReached : []);
      // The local copy moves with the answer, state included: the page reads the state first.
      setListing((l) => withLocalListingStatus(l, j));
      patchSignalsListingRow(listing.id, carriedListingColumns(withLocalListingStatus(listing, j)));
      // The applicants moved with the listing on the server (accepted, not selected, fell through).
      refreshApplicants();
      return true;
    } catch { setError('Could not update the listing.'); return false; }
    finally { setStatusBusy(false); }
  };
  // The dead end: renting to someone already told no (or looked at again but not shortlisted) is
  // refused by the state machine. The sheet says the one step that comes first, beside its control.
  const [deadEnd, setDeadEnd] = useState(null); // { linkId, kind: 'reconsider' | 'shortlist' }
  const confirmRented = async () => {
    const pick = rentedPick;
    const ok = await setStatus(LEGACY_LISTING_STATUS.RENTED, { rentedLinkId: pick === 'outside' ? null : pick, notify: rentedNotify }, {
      onRefused: (j) => setDeadEnd({ linkId: pick, kind: j.from === APPLICATION_STATE.RECONSIDERED ? 'shortlist' : 'reconsider' }),
    });
    if (ok) { setRentedOpen(false); setDeadEnd(null); }
  };

  // Delete and withdraw confirm in the sheet (components/ui.js ConfirmSheet), destructive wording,
  // the destructive action in the danger red, never the browser's own dialog.
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [withdrawFor, setWithdrawFor] = useState(null); // the applicant object
  // Delete only a listing with no real application (lib/listingArchiveRule.js deleteCheck, the check
  // the route makes again): a +test application is a test. One with applications can be archived
  // instead (db/025-listing-archive.sql), which keeps everything readable and closes its link.
  const delCheck = deleteCheck(applicants.map((a) => a.application || {}));
  const archivable = archiveAvailable([listing]);
  const archived = isArchived(listing);
  const remove = async () => {
    setDeleteBusy(true);
    try {
      // The route closes the listing first (the invite link answers rented from then on), then deletes.
      const r = await adapter.fetch('/api/listings/remove', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ listingIds: [listing.id] }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j?.error) { setError(j?.error || 'Could not delete the listing.'); setDeleteOpen(false); return; }
      go(adapter.paths.home, { back: true, replace: true });
    } catch (e) {
      setError('Could not delete the listing.'); setDeleteOpen(false);
    } finally { setDeleteBusy(false); }
  };
  const [archiveBusy, setArchiveBusy] = useState(false);
  const setArchived = async (to) => {
    setArchiveBusy(true); setError('');
    try {
      const r = await adapter.fetch('/api/listings/archive', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ listingIds: [listing.id], archived: to }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j?.error) { setError(j?.error || 'Could not save that. Try again.'); return; }
      setListing((cur) => ({ ...cur, archived_at: j.archivedAt || null }));
    } catch (e) { setError('Could not save that. Try again.'); }
    finally { setArchiveBusy(false); setDeleteOpen(false); }
  };

  const getInvite = async (regenerate = false) => {
    if (sample) { setSampleNote(SAMPLE_LINES.share); return; } // the sample never has an apply link, from any button
    setInviteLoading(true);
    setError('');
    try {
      const r = await adapter.fetch('/api/listings/invite', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ listingId: listing.id, regenerate }),
      });
      const j = await r.json();
      if (!r.ok) { startTransition(() => { setError(j?.error || 'Could not create invite link.'); setInviteLoading(false); }); return; }
      startTransition(() => {
        setInviteUrl(j.url);
        if (j.shortCode) setShortCode(String(j.shortCode));
        setListing((l) => ({ ...l, invite_token: j.token, invite_url: j.url }));
        setInviteLoading(false);
      });
    } catch (e) {
      startTransition(() => { setError('Could not create invite link.'); setInviteLoading(false); });
    }
  };

  // LAZY SHORT CODE: a live invite minted before short links gets its code the first time the
  // listing page loads (the invite route reuses the token and mints the code beside the record).
  useEffect(() => {
    if (!listing?.invite_token || shortCode || !listingOpen(listing)) return;
    let cancelled = false;
    (async () => {
      try {
        const r = await adapter.fetch('/api/listings/invite', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ listingId: listing.id, regenerate: false }) });
        const j = await r.json().catch(() => ({}));
        if (!cancelled && r.ok && j?.shortCode) startTransition(() => setShortCode(String(j.shortCode)));
      } catch (e) { /* the kit shows the long link until the code exists */ }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listing?.invite_token, listingOpen(listing)]);
  const kitShort = shortCode ? shortUrlFor(shortCode) : '';
  const kitTexts = postKitTexts(displayAddress(listing), kitShort);
  const kitCopy = (key, text) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setKitCopied(key);
    setTimeout(() => setKitCopied((k) => (k === key ? '' : k)), 2000);
  };
  const kitQrSvg = () => {
    if (!kitShort) return '';
    const q = qrcode(0, 'M'); q.addData(kitShort); q.make();
    return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  };
  const saveQr = () => {
    const svg = kitQrSvg(); if (!svg) return;
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `${addressSlug(displayAddress(listing))}-rentletter.svg`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Always copy the COMPLETE canonical invite URL. The token is the source of truth,
  // so build the URL from it (overrides any partial/stale stored invite_url); fall
  // back to the stored URL only when no token is present.
  const fullInviteUrl = () =>
    (listing.invite_token ? `https://rentletter.ca/apply/${listing.invite_token}` : '') || inviteUrl || '';

  const copy = () => {
    const full = fullInviteUrl();
    if (!full) return;
    navigator.clipboard.writeText(full);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // One applicant changed on the server (a document analysis landed): refetch the listing's
  // applicants through the adapter (production: /api/listings/applicants, the same read the page
  // loaded with; sandbox: the demo adapter's live derivation) and replace that one row, so fit,
  // state, label, meter colour and the synthesis line follow. The assistant's signals for this
  // listing are patched too, so the badge moves without a reload.
  const refreshApplicant = async (linkId) => {
    try {
      const r = await adapter.fetch(`/api/listings/applicants?listingId=${encodeURIComponent(listing.id)}`);
      const j = await r.json();
      if (!r.ok || !Array.isArray(j.applicants)) return;
      const fresh = j.applicants.find((x) => x.linkId === linkId);
      if (fresh) startTransition(() => setApplicants((prev) => prev.map((x) => (x.linkId === linkId ? fresh : x))));
      patchSignalsListing(listing.id, j.applicants);
    } catch (e) { /* the row keeps what it has until the next load */ }
  };
  // The page came back (the tab became visible again, or iOS restored it from the back cache):
  // refetch the applicants through the adapter so a tenant upload that landed while the realtor
  // was away shows up. At most once every 15 seconds; nothing runs while the page is hidden.
  const lastVisibleFetch = useRef(0);
  useEffect(() => {
    const onBack = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastVisibleFetch.current < 15000) return;
      lastVisibleFetch.current = now;
      refreshApplicants();
    };
    const onShow = (e) => { if (e.persisted) onBack(); else lastVisibleFetch.current = Date.now(); };
    document.addEventListener('visibilitychange', onBack);
    window.addEventListener('pageshow', onShow);
    return () => { document.removeEventListener('visibilitychange', onBack); window.removeEventListener('pageshow', onShow); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listing?.id]);
  // Refresh applicants from Supabase (after adding by RL).
  const refreshApplicants = async () => {
    try {
      const r = await adapter.fetch(`/api/listings/applicants?listingId=${encodeURIComponent(listing.id)}`);
      const j = await r.json();
      if (r.ok && Array.isArray(j.applicants)) startTransition(() => setApplicants(j.applicants));
    } catch (e) { /* keep current */ }
  };

  const addApplicant = async () => {
    const num = addRL.trim().toUpperCase();
    if (!num) return;
    setAddLoading(true);
    setError('');
    try {
      const r = await adapter.fetch('/api/listings/add-applicant', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ listingId: listing.id, applicationNumber: num }),
      });
      const j = await r.json();
      if (!r.ok) { setError(j?.error || 'Could not add that application number.'); setAddLoading(false); return; }
      setAddRL('');
      await refreshApplicants();
    } catch (e) {
      setError('Could not add that application number.');
    }
    setAddLoading(false);
  };

  // ── Landlord comms (Group 2-4) ──
  const downloadPdf = async () => {
    if (sample) { setSampleNote(SAMPLE_LINES.send); return; }
    setPdfBusy(true); setSendMsg('');
    try {
      // After a send: the frozen PDF the landlord got, by the page token. Before: the live preview.
      const r = listing.snapshot?.token ? await fetch(`/api/report/pdf?token=${encodeURIComponent(listing.snapshot.token)}`) : await adapter.fetch(`/api/listings/report-pdf?listingId=${encodeURIComponent(listing.id)}`);
      if (!r.ok) { const j = await r.json().catch(() => ({})); setSendMsg(j?.error || 'Could not generate the PDF.'); setPdfBusy(false); return; }
      const blob = await r.blob();
      const name = `ranked-applicants-${new Date().toISOString().slice(0, 10)}.pdf`;
      // In the installed app there is no browser back: a download opened in the app window would
      // leave the realtor on the PDF with no way back. There the PDF goes to the share sheet (save
      // to Files, Mail, AirDrop), which always returns to the app. In a browser tab, a download.
      const FileCtor = typeof window !== 'undefined' ? window.File : null;
      const file = typeof FileCtor === 'function' ? new FileCtor([blob], name, { type: 'application/pdf' }) : null;
      if (isStandalone() && file && navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: name }); } catch (e) { /* the realtor closed the sheet */ }
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        URL.revokeObjectURL(url);
      }
    } catch (e) { setSendMsg('Could not generate the PDF.'); }
    setPdfBusy(false);
  };

  const copyText = async () => {
    if (sample) { setSampleNote(SAMPLE_LINES.send); return; }
    setTextBusy(true); setSendMsg('');
    try {
      const r = await adapter.fetch('/api/listings/report-text', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ listingId: listing.id }),
      });
      const j = await r.json();
      if (!r.ok || !j.text) { setSendMsg(j?.error || 'Could not compose the message.'); setTextBusy(false); return; }
      await navigator.clipboard.writeText(j.text);
      setTextCopied(true);
      setTimeout(() => setTextCopied(false), 2200);
    } catch (e) { setSendMsg('Could not compose the message.'); }
    setTextBusy(false);
  };

  // ── Send: the send sheet (components/dashboard/SendReportSheet.js, the one place a report is sent
  // from), as on the dashboard: the address, the landlord, the signing name, the applicants in the
  // report in its order with their Fit word, and Preview, and nothing goes to the landlord until the
  // realtor presses Send to the landlord there. A missing landlord email opens this page's Edit
  // listing form and comes back to the sheet; a missing signing name is asked in the sheet.
  const [sendOpen, setSendOpen] = useState(false);
  const [brandHint, setBrandHint] = useState(false);
  const resumeSend = useRef(false); // the setup form was opened from the sheet: back to the sheet after it
  const openSend = () => { setBrandHint(true); setSendMsg(''); setSendOpen(true); };
  // The sheet sent it: closed, the report leaving the screen, and the line under the button.
  const onSent = (sent, j) => {
    setSendOpen(false);
    setDepartToken((n) => n + 1);
    if (j && j.snapshot) setListing((cur) => ({ ...cur, snapshot: j.snapshot }));
    setSendMsg(j && j.preview ? `Demo: nothing sent. In the product this goes to ${j.sentTo || sent.landlord_email}.` : `Sent to ${(j && j.sentTo) || sent.landlord_email}.`);
  };
  const addEmailFromSend = () => { setSendOpen(false); resumeSend.current = true; afterSheet(() => setEditOpen(true)); };
  function backFromEdit() { if (!resumeSend.current) return; resumeSend.current = false; afterSheet(() => setSendOpen(true)); }

  // Persist a decision through its route (session, entitlement, ownership, the event, the
  // signals cache and the pending nudge set on the server). Optimistic local update, reverted on
  // error with the route's text, as the checklist does. A withdrawal has its own route.
  const setDecision = async (linkId, patch) => {
    const changedAt = new Date().toISOString();
    const before = applicants.find((a) => a.linkId === linkId) || null;
    // The optimistic copy moves by the server's own rules, state included (lib/application-state.js).
    setApplicants((prev) => prev.map((a) => (a.linkId === linkId ? withLocalDecision(a, patch, changedAt) : a)));
    const revert = (msg) => { if (before) setApplicants((prev) => prev.map((a) => (a.linkId === linkId ? before : a))); setError(msg); say(`${String(msg).replace(/\.?$/, '.')} It is back as it was.`); };
    try {
      let r;
      if ('withdrawnAt' in patch) {
        r = await adapter.fetch('/api/applicants/withdraw', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ linkId, withdrawn: !!patch.withdrawnAt }) });
      } else {
        const body = { linkId };
        if ('decisionStatus' in patch) body.status = patch.decisionStatus;
        if ('decisionReasonCode' in patch) body.reasonCode = patch.decisionReasonCode;
        if ('decisionNotes' in patch) body.notes = patch.decisionNotes;
        if ('decisionPriority' in patch) body.priority = patch.decisionPriority;
        r = await adapter.fetch('/api/applicants/decision', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      }
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j?.error) revert(j?.error ? `Could not save your decision: ${j.error}` : 'Could not save your decision.');
    } catch (e) {
      revert('Could not save your decision.');
    }
  };

  // Set aside REQUIRES an OHRC-safe screenable reason. Applicant stays in the list,
  // marked + sorted to the bottom — the defensible paper trail.
  const openSetAside = (a) => { dragSetAsideRef.current = null; setSetAsideFor(a); setSetAsideCode(''); setSetAsideNote(''); };
  const confirmSetAside = () => {
    if (!setAsideFor || !setAsideCode) return;
    const linkId = setAsideFor.linkId;
    setDecision(linkId, { decisionStatus: DECISION_STATUS.REJECT, decisionReasonCode: setAsideCode, decisionNotes: setAsideNote.trim() || null });
    if (dragSetAsideRef.current === linkId) { // reached by a drag: the card leaves, and Undo is offered
      dragSetAsideRef.current = null;
      depart(linkId, 'left', false);
      noteRecent(linkId, 'Set aside', { decisionStatus: DECISION_STATUS.NONE, decisionReasonCode: null, decisionNotes: null });
    }
    setSetAsideFor(null);
  };
  const restoreApplicant = (a) => {
    setDecision(a.linkId, { decisionStatus: DECISION_STATUS.NONE, decisionReasonCode: null });
  };
  // RECONSIDER: POST /api/applicants/reconsider (session, entitlement, ownership, the guarded move
  // on the server). The reason sheet, then the state line, an Undo for 10 seconds, and a line when
  // the re invite could not be sent. From reconsidered the way on is Shortlist, never the winner.
  const [reconsiderFor, setReconsiderFor] = useState(null);
  const [reconsiderReason, setReconsiderReason] = useState(RECONSIDER_REASONS[0]);
  const reconsiderBusy = false; // optimistic: the sheet closes at once and never waits
  const [undoFor, setUndoFor] = useState(null); // linkId, for 10 seconds after a reconsider
  const [inviteNotSent, setInviteNotSent] = useState({}); // linkId -> true when the email did not go
  useEffect(() => {
    if (!undoFor) return undefined;
    const t = setTimeout(() => setUndoFor(null), 10000);
    return () => clearTimeout(t);
  }, [undoFor]);
  const openReconsider = (a) => { setRentedOpen(false); setDeadEnd(null); setReconsiderReason(RECONSIDER_REASONS[0]); setReconsiderFor(a); };
  const postReconsider = async (body) => {
    const r = await adapter.fetch('/api/applicants/reconsider', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok && !j?.error, j };
  };
  // Optimistic: the card moves to reconsidered, the sheet closes and Undo shows at once; the request
  // runs behind. On a failure the card goes back to exactly what it was and the realtor is told.
  const confirmReconsider = async () => {
    const a = reconsiderFor; if (!a) return;
    const before = applicants.find((x) => x.linkId === a.linkId) || a;
    const reason = reconsiderReason;
    const putBack = (msg) => { setApplicants((prev) => prev.map((x) => (x.linkId === a.linkId ? before : x))); setUndoFor((u) => (u === a.linkId ? null : u)); setError(msg); say(`${String(msg).replace(/\.?$/, '.')} It is back as it was.`); };
    setError('');
    // The old columns the server writes beside the state, in the dashboard's shape (lib/application-state.js).
    setApplicants((prev) => prev.map((x) => (x.linkId === a.linkId ? { ...x, ...reconsideredLocalColumns(), state: APPLICATION_STATE.RECONSIDERED, reconsiderReason: reason } : x)));
    setUndoFor(a.linkId);
    setReconsiderFor(null);
    try {
      const { ok, j } = await postReconsider({ linkId: a.linkId, reason });
      if (!ok) { putBack(j?.error ? `Could not reconsider: ${j.error}.` : 'Could not reconsider.'); return; }
      setApplicants((prev) => prev.map((x) => (x.linkId === a.linkId ? { ...x, state: j.state } : x)));
      const failed = !!j.invite && j.invite.sent === false && !['already_invited', 'preview'].includes(j.invite.reason);
      setInviteNotSent((m) => ({ ...m, [a.linkId]: failed }));
    } catch { putBack('Could not reconsider.'); }
  };
  const undoReconsider = async (a) => {
    const before = applicants.find((x) => x.linkId === a.linkId) || a;
    setError('');
    setApplicants((prev) => prev.map((x) => (x.linkId === a.linkId ? { ...x, state: APPLICATION_STATE.NOT_SELECTED, reconsiderReason: null } : x)));
    setInviteNotSent((m) => ({ ...m, [a.linkId]: false }));
    setUndoFor(null);
    const putBack = (msg) => { setApplicants((prev) => prev.map((x) => (x.linkId === a.linkId ? before : x))); setUndoFor(a.linkId); setError(msg); say(`${String(msg).replace(/\.?$/, '.')} It is back as it was.`); };
    try {
      const { ok, j } = await postReconsider({ linkId: a.linkId, undo: true });
      if (!ok) { putBack(j?.error ? `Could not undo: ${j.error}.` : 'Could not undo.'); return; }
      setApplicants((prev) => prev.map((x) => (x.linkId === a.linkId ? { ...x, state: j.state } : x)));
    } catch { putBack('Could not undo.'); }
  };
  // Shortlist is the finalist mark (POST /api/applicants/decision, priority top), which moves a
  // reconsidered applicant to shortlisted on the server and in the local copy alike.
  const shortlistApplicant = (a) => { setDeadEnd(null); setDecision(a.linkId, { decisionPriority: DECISION_PRIORITY.TOP }); };
  // The two drag commits. Set aside still REQUIRES a screenable reason, so pushing a card left
  // opens the same reason sheet the button opens (the card springs back under it); confirming
  // there is the commit. Pushing a set aside card right restores it at once.
  const onSwipeCommit = (a, side) => {
    if (side === 'left' && isActive(a)) { openSetAside(a); dragSetAsideRef.current = a.linkId; return false; }
    if (side === 'right' && isSetAsideApplicant(a)) {
      restoreApplicant(a);
      depart(a.linkId, 'right', true);
      noteRecent(a.linkId, 'Restored', { decisionStatus: DECISION_STATUS.REJECT, decisionReasonCode: a.decisionReasonCode || null, decisionNotes: a.decisionNotes || null });
      return true;
    }
    return false;
  };
  const undoRecent = () => { if (!recent) return; setDecision(recent.linkId, recent.prev); setRecent(null); clearTimeout(recentTimer.current); };
  // Remove = genuine tenant WITHDRAWAL only (not a screening decision).
  const withdrawApplicant = (a) => setWithdrawFor(a);
  const confirmWithdraw = () => {
    const a = withdrawFor; if (!a) return;
    setWithdrawFor(null);
    setDecision(a.linkId, { withdrawnAt: new Date().toISOString(), decisionReasonCode: null });
  };

  const l = listing;
  // Form data (docs/form-data.md): offered once an applicant holds the listing (accepted or further).
  const [formDataOpen, setFormDataOpen] = useState(false);
  const tenantHeld = applicants.some((a) => holdsListing(applicantStanding(a, listing).state));
  const inviteShareUrl = fullInviteUrl(); // complete URL shown + copied
  // Criteria Fit reads, set ones only, in Fit's order: rent share cap, landlord reference,
  // employer verification. No income floor exists (docs/fit-v2.md).
  const criteria = [
    `max ${capOf(l)}% rent share`, // a null cap reads 40 (lib/fitScore.js capOf)
    l.pref_requires_landlord_reference ? 'landlord reference' : null,
    l.pref_requires_employer_verification ? 'employer verification' : null,
  ].filter(Boolean);

  // Pure scorecard vs criteria ranking (matches lib/listingReportData). Everyone is
  // in: active best fit first, set aside below, withdrawn excluded (withdrawn_at rule).
  // One sort order everywhere (lib/fitScore.js compareFit): scoreExact descending, no Fit last,
  // the earlier applicant first on a tie.
  const byScore = compareFit;
  // A departing card is shown where it WAS for one beat (its state has already changed).
  const shownActive = (a) => (departing[a.linkId] ? !departing[a.linkId].wasSetAside : isActive(a));
  const shownAside = (a) => (departing[a.linkId] ? departing[a.linkId].wasSetAside : isSetAsideApplicant(a));
  const active = applicants.filter((a) => !isWithdrawn(a) && shownActive(a)).sort(byScore);
  const setAsideList = applicants.filter((a) => !isWithdrawn(a) && shownAside(a)).sort(byScore);
  // First visit to a listing with applicants: the top card nudges once to show the gesture, and a
  // one line caption stays for this visit. Persisted in localStorage; never shown again.
  useEffect(() => {
    if (locked || !active.length) return;
    try { if (localStorage.getItem('rl_swipe_hint')) return; localStorage.setItem('rl_swipe_hint', new Date().toISOString()); } catch (e) { return; }
    setHintFor(active[0].linkId); setHintText(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active.length, locked]);
  // Reordering: cards travel to their new rank (FLIP, transforms only) instead of the list redrawing.
  useFlip(rankedRef, active.map((a) => a.linkId).join('|'));
  useFlip(asideRef, setAsideList.map((a) => a.linkId).join('|'));
  const totalApplicants = active.length + setAsideList.length;

  // Normalize the ACTIVE ranked list into the shared Compare shape (screenable facts only;
  // set-aside/withdrawn are excluded by construction — compare is for active ranked tenants).
  const comparePool = active.map((a, idx) => {
    const app = a.application || {};
    const coIncome = app.co_applicant?.annualIncome ?? app.co_applicant?.annual_income;
    return {
      id: a.linkId, rank: idx + 1, name: app.full_name || 'Applicant',
      overall: app.fit?.score ?? null,
      annualIncome: toNum(app.annual_income),
      householdIncome: incomeIsJoint(app) ? householdIncomeOf(app) : null, // labelled joint in Compare
      rentToIncome: toNum(app.rent_to_income_ratio),
      jobTenureYears: toNum(app.years_at_job),
      employer: app.employer || null,
      employmentType: ({ 'full-time': 'Full time', 'part-time': 'Part time', contract: 'Contract', 'self-employed': 'Self employed' })[app.employment_type] || employmentTypeFromTitle(app.job_title),
      yearsAtAddress: toNum(app.years_at_previous),
      currentRent: toNum(app.current_rent),
      references: Array.isArray(app.references) && !notShared(app, 'references') ? app.references.length : null,
      moveInDate: app.move_in_date || null,
      smoker: smokerLabel(app.smoker),
      pets: app.pets || null,
      // A referred copy (lib/referredCopy.js): the two answers were not shared, which is not the
      // same as not stated.
      smokerNotShared: notShared(app, 'smoker'),
      petsNotShared: notShared(app, 'pets'),
    };
  });

  const EMP_LABEL = { 'full-time': 'Full time', 'part-time': 'Part time', contract: 'Contract', 'self-employed': 'Self employed' };
  // A labelled, collapsible section inside the open card. Only the chevron moves (transform).
  // under: shown beneath the header whether or not the section is open (a party's check docs line).
  // "Anastasia Konstantinopoulou" as one unit: the two words never part. Longer names wrap as text.
  const wholeName = (name) => { const w = String(name || '').trim().split(/\s+/); return w.length === 2 ? w.join('\u00a0') : String(name || ''); };
  const renderSection = (a, key, title, defOpen, body, under = null) => {
    const on = sectionOpen(a.linkId, key, defOpen);
    return (
      <div key={key} style={{ borderTop: `1px solid ${C.rule}`, marginTop: 'var(--s-2)' }}>
        <button type="button" aria-expanded={on} aria-controls={`applicant-${a.linkId}-${key}`} onClick={() => toggleSection(a.linkId, key, defOpen)}
          style={{ width: '100%', minHeight: 44, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--s-2)', background: 'transparent', border: 'none', padding: 'var(--s-1) 0', cursor: 'pointer', font: 'inherit', color: C.inkMute, textAlign: 'left' }}>
          <span className={key.startsWith('party-') ? 'lv-party-title' : undefined} style={{ fontSize: 'var(--t-eyebrow)', fontWeight: 700, letterSpacing: 'var(--lv-title-ls, 0.08em)', textTransform: 'uppercase' }}>{noWidow(title)}</span>
          <span className={`m-chev ${on ? 'open' : ''}`} aria-hidden="true"><Icon name="chevronD" size={16} /></span>
        </button>
        {under}
        {on && <div id={`applicant-${a.linkId}-${key}`} style={{ paddingBottom: 'var(--s-3)' }}>{body}</div>}
      </div>
    );
  };
  // The work behind the number (docs/fit-v2.md): the basis line, the three pillars with assessed or
  // not assessed and each dated fact, then the check docs items, which never moved the number.
  // A fact line that reads the same as one above it is printed once: after a call to the employer
  // the income fact and the employer fact both say Employer confirmed by you. The number still
  // counts each fact (lib/fitScore.js).
  const factLine = (f) => noWidow([f.text, f.date].filter(Boolean).join(', ') + (f.context ? ', context' : ''));
  const factLines = (facts) => (facts || []).filter((f, i, all) => all.findIndex((g) => factLine(g) === factLine(f)) === i);
  const renderFit = (fit) => (
    <div data-fit-section="">
      {fit.basis ? <div data-fit-basis="" style={{ fontSize: 'var(--t-body-2)', color: C.ink, fontWeight: 600, lineHeight: 1.4, textWrap: 'balance' }}>{noWidow(fit.basis)}</div> : null}
      {fit.incomplete ? <div style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 1.4, marginTop: 'var(--s-1)', textWrap: 'balance' }}>{noWidow(fit.incomplete.next)}</div> : null}
      {/* The pillars: three columns where there is room; on a phone one column, each pillar's label
          and value on one line and its facts under them at full width (lv-pillars, below). */}
      <div className="lv-pillars" style={{ marginTop: 'var(--s-2)' }}>
        {(fit.pillars || []).map((p) => (
          <div key={p.name} className="lv-pillar" data-fit-pillar={p.name} data-fit-assessed={p.assessed ? 'yes' : 'no'} style={{ minWidth: 0 }}>
            <div style={{ fontSize: 'var(--t-eyebrow)', color: C.inkMute, fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase' }}>{p.label}</div>
            <div className="num lv-pillar-value" style={{ fontSize: 'var(--t-body-2)', color: p.assessed ? C.ink : C.inkMute, fontWeight: 600 }}>{p.assessed ? Number(p.value).toFixed(1) : 'Not assessed'}</div>
            {factLines(p.facts).slice(0, 4).map((f, i) => (
              <div key={`${f.text}-${i}`} style={{ fontSize: 'var(--t-eyebrow)', color: f.weight > 0 ? C.inkSoft : C.inkMute, lineHeight: 1.4, marginTop: 2, overflowWrap: 'anywhere', textWrap: 'balance' }}>{factLine(f)}</div>
            ))}
            {factLines(p.facts).length > 4 ? <div style={{ fontSize: 'var(--t-eyebrow)', color: C.inkMute, marginTop: 2 }}>{`${factLines(p.facts).length - 4} more`}</div> : null}
          </div>
        ))}
      </div>
      {Array.isArray(fit.flags) && fit.flags.length > 0 ? (
        <div data-fit-flags="" style={{ marginTop: 'var(--s-2)' }}>
          <div style={{ fontSize: 'var(--t-eyebrow)', color: C.inkMute, fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase' }}>Check docs</div>
          {fit.flags.map((f) => <div key={f.key + f.text} style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 1.4, marginTop: 2, textWrap: 'balance' }}>{noWidow(f.text)}</div>)}
        </div>
      ) : null}
    </div>
  );
  // Two columns, or one where half the width is under 160px (a phone), so a long value (an
  // employer, a job title) wraps across the card's width, never a word at a time.
  const renderRows = (rows) => (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(max(var(--lv-fact-min, 160px), calc((100% - var(--s-4)) / 2)), 1fr))', gap: 'var(--s-2) var(--s-4)' }}>
      {rows.map(([label, value]) => (
        <div key={label} data-fact={label} style={{ minWidth: 0 }}>
          <div style={{ fontSize: 'var(--t-eyebrow)', color: C.inkMute, fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase' }}>{noWidow(label)}</div>
          <div className="lv-fact-value" style={{ fontSize: 'var(--t-body-2)', color: C.ink, fontWeight: 600, overflowWrap: 'anywhere', marginTop: 'var(--s-1)', textWrap: 'balance' }}>{typeof value === 'string' ? <StackedLines text={value} /> : value}</div>
        </div>
      ))}
    </div>
  );

  // The red budget: the first active card with a primary action owns the page's one red button.
  const actionStates = ['new', 'matched', 'checked', 'mismatch', 'edited'];
  const primaryLinkId = (active.find((x) => actionStates.includes(applicantState({ junction: x, verification: x.docVerifications?.[0] || null }).state)) || {}).linkId || null;
  const renderApplicantCard = (a, { rank, isSetAside }) => {
    const fresh = isUnreviewed(a);
    const open = openId === a.linkId;
    const app = a.application || {};
    const fit = app.fit || null;
    const overall = fit ? fit.score : null;
    const missed = (fit?.criteria || []).filter((c) => c.status === 'missed').map((c) => c.detail);
    // Where this applicant is in the process (lib/applicantState.js). The collapsed card's body is
    // that state's next action and nothing else; the expanded card is unchanged.
    const st = applicantState({ application: app, junction: a, verification: a.docVerifications?.[0] || null, listing });
    // Told no, or looked at again: where they stand on the listing replaces the document line.
    const ps = processState(a);
    const docSt = ps ? null : st.state;
    const canWithdraw = canTransition(applicantStanding(a, listing).state, APPLICATION_STATE.WITHDRAWN_BY_APPLICANT);
    // The meter renders on every active card. Its colour carries the confidence: muted grey while
    // the Fit rests on stated facts, the editorial red once documents match or the realtor verified.
    const meterMuted = !!fit && (fit.label === 'stated' || fit.label === 'check docs');
    // On the listing's own clock: its province, else its realtor's (lib/dates.js).
    const shortDate = (iso) => formatListingDate(iso, listingProvince(listing, profile));
    const stop = (fn) => (e) => { e.stopPropagation(); fn(); };
    const isPrimaryCard = a.linkId === primaryLinkId;
    const primaryBtn = { display: 'block', width: '100%', minHeight: 44, marginTop: 'var(--s-2)', background: isPrimaryCard ? 'var(--action)' : 'transparent', color: isPrimaryCard ? C.onRed : C.ink, border: isPrimaryCard ? 'none' : `1.5px solid ${C.ink}`, borderRadius: 'var(--btn-radius)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer' };
    // A card's second action (Send again, Undo, Restore): the dashboard's outlined button
    // (components/dashboard/DashShell.js .ds-btn-line), under the card's one main action.
    const lineBtn = 'ds-btn ds-btn-line';
    const stateLine = { fontSize: 'var(--t-body-2)', color: C.inkSoft, marginTop: 'var(--s-1)', lineHeight: 1.35, paddingLeft: tracking ? 'var(--lv-indent)' : 0 };
    // The card's state as pills (components/ui.js StatusPills): short facts, never a sentence. The
    // card's own button carries the action, so no pill here is filled.
    const pills = (items) => <StatusPills label="Applicant status" items={items} style={{ marginTop: 'var(--s-2)', paddingLeft: tracking ? 'var(--lv-indent)' : 0 }} />;
    const facts = (label) => String(label || '').split(' · ').filter(Boolean);
    const confirmedBy = (by) => (!by || by === 'You' || by === String(profile?.full_name || '').trim() ? 'you' : by);
    const money = (n) => (n != null && n !== '' ? `$${Number(n).toLocaleString()}` : null);
    const coIncome = app.co_applicant?.annualIncome ?? app.co_applicant?.annual_income;
    const smokerLabel = app.smoker ? ({ no: 'Non-smoker', outdoor: 'Outdoor only', yes: 'Yes' }[app.smoker] || String(app.smoker)) : null;
    // Two applications from one person (lib/duplicates.js): one muted line under the state line, nothing merged.
    const dup = duplicateLine(a) ? <div style={{ ...stateLine, color: C.inkMute }}>{noWidow(duplicateLine(a))}</div> : null;
    const present = (rows) => rows.filter(([, v]) => v != null && v !== '');
    // The facts, grouped. A group with nothing in it does not render.
    const incomeRows = present([
      ['Income (before tax)', app.annual_income ? `${money(householdIncomeOf(app))}/yr${incomeIsJoint(app) ? ' (joint)' : ''}` : null],
      ['Applicant alone', incomeIsJoint(app) ? `${money(app.annual_income)}/yr` : null],
      ['After tax', notShared(app, 'net_income') ? NOT_SHARED : app.net_income ? `${money(app.net_income)}/yr${app.net_income_source === 'stated' ? ' (stated)' : ' (estimate)'}` : null],
      [app.employment_type === 'self-employed' ? 'Business' : 'Employer', app.employer ? `${app.employer}${app.employment_type ? ` · ${EMP_LABEL[app.employment_type] || app.employment_type}` : ''}` : null],
      ['Role', app.job_title || null],
      ['Tenure', app.years_at_job ? `${app.years_at_job} yrs` : null],
      ['Rent to income', app.rent_to_income_ratio != null ? `${app.rent_to_income_ratio}%` : null],
      // Credit: the report the applicant shared, as the reserved label plus provider and date; the
      // checklist below carries every fact. Never scored (lib/creditShared.js).
      ['Credit', (() => { const c = creditLines(a.docVerifications); return c.shared ? [c.label, c.lines[0]].filter(Boolean).join(' · ') : c.label; })()],
    ]);
    const tenancyRows = present([
      ['Current rent', notShared(app, 'current_rent') ? NOT_SHARED : app.current_rent ? `${money(app.current_rent)}/mo` : null],
      ['Years at address', app.years_at_previous ? `${app.years_at_previous} yrs` : null],
      // Landlord reference capture from the apply form (existing columns prev_landlord_name / prev_landlord_contact).
      ['Landlord reference', app.prev_landlord_name ? [app.prev_landlord_name, app.prev_landlord_contact].filter(Boolean).join(' · ') : 'None on file'],
      ['References', referenceCount(app) == null ? NOT_SHARED : Array.isArray(app.references) ? `${app.references.length} provided` : null],
    ]);
    const livingRows = present([
      ['Move in', app.move_in_date || null],
      // The applicant's own offer to pay rent upfront (db/030), in the words the profile's offer
      // uses. Never a requirement and never read by Fit; a referred copy does not carry it.
      [PREPAY_LABEL, notShared(app, 'prepay_months') ? null : prepayLine(app.prepay_months)],
      // A referred copy (lib/referredCopy.js): what the tenant did not share reads "Not shared",
      // never the form's blank ("Non-smoker", "None").
      ['Smoker', notShared(app, 'smoker') ? NOT_SHARED : smokerLabel],
      ['Pets', notShared(app, 'pets') ? NOT_SHARED : (app.pets || 'None')],
    ]);
    // The rank one active card carries the red edge (a red mark, C.red); everyone else sits on the sand.
    const first = rank === 1 && !isSetAside;
    const borderColor = first ? C.red : C.sand;
    const leftAction = !isSetAside ? { label: 'Set aside' } : null;
    const rightAction = isSetAside ? { label: 'Restore', tone: 'good' } : null;
    const ref = referrals[a.linkId];
    const refMap = { pending: 'Pending applicant approval', declined: 'Referral declined', approved: `Sent to ${ref?.to?.name || ref?.to?.email}`, expired: 'Referral expired', revoked: 'Referral revoked' };
    return (
      <SwipeCard key={a.linkId} flipKey={a.linkId} id={`applicant-${a.linkId}`} leftAction={leftAction} rightAction={rightAction}
        onCommit={(side) => onSwipeCommit(a, side)} departing={departing[a.linkId]?.side || null}
        hint={hintFor === a.linkId} onHintDone={() => setHintFor(null)}>
      {/* The whole card is the target: a tap anywhere opens or closes it; a control keeps its own action. */}
      <div data-press-host="" data-tap-card="" onClick={cardTap(() => toggleApplicant(a))} style={{
        minWidth: 0, cursor: 'pointer', WebkitTapHighlightColor: 'transparent',
        background: isSetAside ? C.paperDeep : C.card, border: `1px solid ${first ? C.red : C.rule}`, borderLeft: `4px solid ${borderColor}`,
        borderRadius: R.card, padding: 'var(--card-pad)',
      }}>
        {recent?.linkId === a.linkId && (
          <div data-no-swipe role="status" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--s-2)', marginBottom: 'var(--s-3)', padding: 'var(--s-1) var(--s-1) var(--s-1) var(--s-3)', background: C.paper, border: `1px solid ${C.rule}`, borderRadius: R.ctrl, fontSize: 'var(--t-body-2)', color: C.inkSoft }}>
            <span><strong style={{ color: C.ink }}>{recent.kind}.</strong> Not what you meant?</span>
            <button type="button" onClick={undoRecent} style={{ minHeight: 40, padding: '0 var(--gap-card)', background: 'transparent', color: C.ink, border: `1px solid ${C.ink}`, borderRadius: 'var(--btn-radius)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}>Undo</button>
          </div>
        )}
        {/* THE CARD AT REST. A div with a button role (a real button would be excluded from the drag
            gesture). Set aside: one muted line. Otherwise the header row, then the body for the
            applicant's state: their next action, nothing that does not apply. */}
        {st.state === 'set_aside' ? (
          <div role="button" tabIndex={0} data-press-to-host="" aria-expanded={open} aria-controls={`applicant-${a.linkId}-body`}
            onClick={() => toggleApplicant(a)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleApplicant(a); } }}
            style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--s-2)', minHeight: 44, cursor: 'pointer', WebkitTapHighlightColor: 'transparent' }}>
            {/* The name and its reason take the row; Restore and the chevron sit on the row below. */}
            <div style={{ flex: '1 1 100%', minWidth: 0 }}>
              <div style={{ fontSize: 'var(--t-body-2)', fontWeight: 700, color: C.inkSoft, lineHeight: 1.35, overflowWrap: 'anywhere' }}>{app.full_name || 'Applicant'}</div>
              {a.decisionReasonCode ? <div style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 'var(--lh-body)', marginTop: 'var(--s-1)', textWrap: 'balance' }}>{noWidow(stateLabel('set_aside', 'line', { reason: reasonLabel(a.decisionReasonCode) }))}</div> : null}
            </div>
            <button type="button" onClick={stop(() => restoreApplicant(a))} className={lineBtn} style={{ flexShrink: 0 }}>Restore</button>
            <span className={`m-chev ${open ? 'open' : ''}`} aria-hidden="true" style={{ flexShrink: 0, marginLeft: 'auto' }}><Icon name="chevronD" size={16} /></span>
          </div>
        ) : (
        <div role="button" tabIndex={0} data-press-to-host="" aria-expanded={open} aria-controls={`applicant-${a.linkId}-body`} className="lv-head"
          onClick={() => toggleApplicant(a)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleApplicant(a); } }}
          style={{ cursor: 'pointer', WebkitTapHighlightColor: 'transparent' }}>
          {/* At 1440 and wider the card is one row across the column (lv-head): the initials, the
              name with the lines under it, and the Fit with the card's action at the right. */}
          <span className="lv-av" aria-hidden="true">{markOf(app.full_name)}</span>
          {/* Row one: the name alone; a name longer than the row wraps, balanced, never cut short. Below
              345px the review dot sits in the card's padding (lv-dot), so the name has the row. */}
          <div className="lv-name-row" style={{ display: 'flex', alignItems: 'center', gap: 'var(--s-2)', minHeight: 26 }}>
            {tracking && <span className="lv-dot" aria-label={fresh ? 'Not yet reviewed' : undefined} title={fresh ? 'Not yet reviewed' : ''} style={{ width: 8, height: 8, borderRadius: '50%', background: fresh ? C.red : 'transparent', flexShrink: 0 }} />}
            <span className={adapter.kind === 'demo' ? 'lv-name-demo' : undefined} title={app.full_name || 'Applicant'} style={{ flex: 1, minWidth: 0, fontSize: 'var(--t-body)', fontWeight: 500, color: C.ink, letterSpacing: '-0.01em', lineHeight: 1.3 }}>{app.full_name || 'Applicant'}</span>
            {isSampleApplicant(a) ? <SampleTag /> : null}
          </div>
          {/* Row two: the meter, the Fit number and the label as one group at the right, the chevron at the far right. */}
          <div className="lv-fit-row" style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 'var(--s-2)', minHeight: 26, marginTop: 'var(--s-1)', paddingLeft: tracking ? 'var(--lv-indent)' : 0 }}>
            {overall != null ? (
              <AnimatedScore value={overall} index={rank ? rank - 1 : 0} refill={meterMuted ? 'muted' : 'full'} renderValue={(shown, target) => (
                <span data-fit-number="" style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--s-2)', flexShrink: 0 }} aria-label={`Fit ${Number(target).toFixed(1)} on ${fit.assessed} of ${fit.of}, ${fit.label}`}>
                  <TickMeter value={Math.round(shown * 10) / 10} size={11} showValue={false} muted={meterMuted} />
                  <span className="t-d3 num" style={{ color: C.ink, lineHeight: 1 }}>{Number(shown).toFixed(1)}</span>
                  <span style={{ fontSize: 'var(--t-eyebrow)', color: C.inkMute, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase' }}>{`on ${fit.assessed} of ${fit.of}`}</span>
                  <span style={{ fontSize: 'var(--t-eyebrow)', color: C.inkMute, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase' }}>{fit.label}</span>
                </span>
              )} />
            ) : fit && fit.incomplete ? (
              // The first guardrail (docs/fit-v2.md): Ability alone is never a number.
              <span data-fit-incomplete="" style={{ fontSize: 'var(--t-eyebrow)', color: C.inkMute, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', flexShrink: 0 }}>{fit.incomplete.line}</span>
            ) : (
              <span style={{ fontSize: 'var(--t-eyebrow)', color: C.inkMute, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', flexShrink: 0 }}>Rent share unknown</span>
            )}
            <span className={`m-chev ${open ? 'open' : ''}`} aria-hidden="true" style={{ flexShrink: 0 }}><Icon name="chevronD" size={16} /></span>
          </div>
          {fit && (fit.incomplete || fit.notAssessedLine) ? <div data-fit-coverage="" style={{ fontSize: 'var(--t-body-2)', color: C.inkMute, marginTop: 'var(--s-1)', lineHeight: 1.35, textWrap: 'balance', paddingLeft: tracking ? 'var(--lv-indent)' : 0 }}>{noWidow(fit.incomplete ? fit.incomplete.next : fit.notAssessedLine)}</div> : null}
          {/* The document checks (lib/documentIntegrity.js): the pill and the first sentence; the checklist holds the rest. */}
          <IntegrityLine report={a.docVerifications?.[0] || null} style={{ marginTop: 'var(--s-2)', paddingLeft: tracking ? 'var(--lv-indent)' : 0 }} />
          {docSt === 'matched' && (<>
            <div style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, marginTop: 'var(--s-1)', lineHeight: 1.35, textWrap: 'balance', paddingLeft: tracking ? 'var(--lv-indent)' : 0 }}>{synthesisLine(a)}</div>
            {missed.length > 0 && pills(missed)}
            {dup}
            {!open && <button type="button" onClick={stop(() => focusChecklist(a.linkId))} className="lv-act" style={primaryBtn}>Verify</button>}
          </>)}
          {docSt === 'verified' && (<>
            <div style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, marginTop: 'var(--s-1)', lineHeight: 1.35, textWrap: 'balance', paddingLeft: tracking ? 'var(--lv-indent)' : 0 }}>{synthesisLine(a)}</div>
            {pills([stateLabel('verified', 'line', { who: confirmedBy(a.confirmations?.employer?.by) }), st.since ? shortDate(st.since) : null])}
            {dup}
          </>)}
          {docSt === 'sent' && (<>
            {pills([stateLabel('sent', 'line'), st.since ? shortDate(st.since) : null])}
            {dup}
          </>)}
          {ps === APPLICATION_STATE.NOT_SELECTED && (<>
            {pills([stateLabel(APPLICATION_STATE.NOT_SELECTED, 'line')])}
            {dup}
          </>)}
          {ps === APPLICATION_STATE.RECONSIDERED && (<>
            {pills(facts(reconsideredLine(a.reconsiderReason)))}
            {inviteNotSent[a.linkId] && <div style={{ ...stateLine, color: C.ink }}>{RECONSIDER_COPY.emailNotSent}</div>}
            {dup}
            {undoFor === a.linkId && <div style={{ paddingLeft: tracking ? 'var(--lv-indent)' : 0 }}><button type="button" data-no-swipe onClick={stop(() => undoReconsider(a))} className={lineBtn} style={{ marginTop: 'var(--s-2)' }}>{RECONSIDER_COPY.undo}</button></div>}
          </>)}
          {/* The landlord's answer on the latest report snapshot, one line in the collapsed state. */}
          {!open && a.landlordAnswer && a.landlordAnswer.answer && (
            pills([`Landlord: ${answerLine(a.landlordAnswer.answer)}`, a.landlordAnswer.at ? shortDate(a.landlordAnswer.at) : null])
          )}
          {docSt === 'new' && (<>
            {pills([creditLines(a.docVerifications).shared ? CREDIT_ONLY_LINE : stateLabel('new', 'line')])}
            {dup}
            {!open && <button type="button" onClick={stop(() => focusApplicantDocs(a.linkId))} className="lv-act" style={primaryBtn}>Request documents</button>}
          </>)}
          {docSt === 'requested' && (<>
            {pills([stateLabel('requested', 'line'), st.since ? shortDate(st.since) : null, (() => { const n = a.docRequest?.nudgedAt; const last = Array.isArray(n) && n.length ? n[n.length - 1] : null; return last ? `nudged ${shortDate(last)}` : null; })()])}
            {dup}
            {!open && <div className="lv-act" style={{ paddingLeft: tracking ? 'var(--lv-indent)' : 0 }}><button type="button" onClick={stop(() => focusApplicantDocs(a.linkId))} className={lineBtn} style={{ marginTop: 'var(--s-2)' }}>Send again</button></div>}
          </>)}
          {docSt === 'checked' && (<>
            {pills(facts(stateLabel('checked', 'line')))}
            {dup}
            {!open && <button type="button" onClick={stop(() => openApplicant(a))} className="lv-act" style={primaryBtn}>Review documents</button>}
          </>)}
          {docSt === 'mismatch' && (<>
            {pills([stateLabel('mismatch', 'line')])}
            {dup}
            {!open && <button type="button" onClick={stop(() => openApplicant(a))} className="lv-act" style={primaryBtn}>Review documents</button>}
          </>)}
          {docSt === 'edited' && (<>
            {pills(facts(stateLabel('edited', 'line', { date: st.since ? shortDate(st.since) : '' })))}
            {dup}
            {!open && <button type="button" onClick={stop(() => openApplicant(a))} className="lv-act" style={primaryBtn}>Review documents</button>}
          </>)}
        </div>
        )}

        {/* The open body appears at once: nothing on the card fades or scales in. */}
        {/* The open card's body: its facts, emails, phone numbers and notes stay selectable on the
            tappable card (components/ui.js .rl-copy); its buttons keep none. */}
        {open && (<div id={`applicant-${a.linkId}-body`} className="rl-copy">
          {/* Status line: rank and marks that only matter once you are looking at this person. */}
          {/* The pills and the application number share the row; when they do not fit, the number goes under them at the right. */}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--s-2)', marginTop: 'var(--s-3)' }}>
            <StatusPills label="This applicant" style={{ flex: '1 1 auto', minWidth: 0 }} items={[
              rank != null && !isSetAside ? `Rank ${rank}` : null,
              isSetAside ? 'Set aside' : null,
              isFinalist(a) && !isSetAside ? 'Finalist' : null,
              ref ? (refMap[ref.status] || ref.status) : null,
              editedAfterVerification(app, a.docVerifications).edited ? 'Edited after documents' : null,
            ]} />
            <span style={{ fontSize: 'var(--t-eyebrow)', color: C.inkMute, fontFamily: 'monospace', marginLeft: 'auto', flexShrink: 0 }}>{app.application_number}</span>
          </div>
          {app.referral_meta && <ReferralCaution meta={app.referral_meta} compact />}
          {isSetAside && (
            <div style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, marginTop: 'var(--s-2)', padding: 'var(--s-1) var(--s-2)', background: C.paper, border: `1px solid ${C.rule}`, borderRadius: R.ctrl }}>
              <strong style={{ color: C.ink }}>Set aside:</strong> {reasonLabel(a.decisionReasonCode)}
              {a.decisionNotes ? `. ${a.decisionNotes}` : ''}
            </div>
          )}

          {/* THE FACTS, grouped. Fit, money and tenancy open by default; the rest on request. */}
          <div style={{ marginTop: 'var(--s-3)' }}>
            {fit && renderSection(a, 'fit', fitLine(fit) || 'Fit', true, renderFit(fit))}
            {incomeRows.length > 0 && renderSection(a, 'income', 'Income and employment', true, renderRows(incomeRows))}
            {tenancyRows.length > 0 && renderSection(a, 'tenancy', 'Tenancy and landlord reference', true, renderRows(tenancyRows))}
            {livingRows.length > 0 && renderSection(a, 'living', 'Living situation', false, renderRows(livingRows))}
          </div>

          {/* Before you apply (lib/prescreen.js): which of the listing's own terms the tenant
              confirmed at the start of the apply link, and which they did not, in plain lines. For
              the realtor only: it never moves the Fit or the rank, and it is on no landlord's report. */}
          {(() => {
            const pre = prescreenView(app.prescreen);
            if (!pre) return null;
            return (
              <div data-prescreen-line="" style={{ marginTop: 'var(--s-3)', paddingTop: 'var(--s-3)', borderTop: `1px solid ${C.rule}` }}>
                <div style={{ fontSize: 'var(--t-eyebrow)', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.inkMute }}>The listing's terms</div>
                {pre.lines.map((text) => <p key={text} data-prescreen-said="" style={{ margin: 'var(--s-1) 0 0', fontSize: 'var(--t-body-2)', color: C.ink, lineHeight: 'var(--lh-body)', textWrap: 'balance' }}>{noWidow(text)}</p>)}
              </div>
            );
          })()}

          {/* The people on this application (lib/parties.js): each under the primary with their role and
              standing, each opening to their own facts and documents with the same labels. Their income
              is stored and shown, never scored. */}
          {Array.isArray(a.parties) && (
            <div data-parties="" style={{ marginTop: 'var(--s-3)', borderTop: `1px solid ${C.rule}`, paddingTop: 'var(--s-3)' }}>
              <div style={{ fontSize: 'var(--t-eyebrow)', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.inkMute }}>People on this application</div>
              {a.parties.length === 0 ? <div style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 'var(--lh-body)', marginTop: 'var(--s-1)' }}>{app.full_name || 'The applicant'} alone</div> : null}
              {a.parties.map((p) => {
                const docsOf = (a.storedDocuments || []).filter((d) => d && !d.deletedAt && String(d.partyId || '') === String(p.id));
                const rows = present([
                  ['Employer', [p.employer || p.businessName, p.employmentType ? EMP_LABEL[p.employmentType] || p.employmentType : null].filter(Boolean).join(' · ') || null],
                  ['Role', p.jobTitle || null],
                  ['Tenure', p.yearsAtJob ? `${p.yearsAtJob} yrs` : null],
                  ['Income', p.annualIncome != null ? `${money(p.annualIncome)}/yr · ${p.label}` : null],
                  ['Documents', docsOf.length ? docsOf.map((d) => d.kind).join(' · ') : 'None held'],
                ]);
                const body = (
                  <div data-party-id={p.id}>
                    {p.status === 'submitted' ? renderRows(rows) : <div style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 'var(--lh-body)' }}>{noWidow(p.status === 'declined' ? 'Declined the invite.' : p.status === 'withdrawn' ? 'Withdrew from this application.' : 'Their form is not in yet.')}</div>}
                    {docsOf.length > 0 && (
                      <div className="rl-ctrl-row" style={{ marginTop: 'var(--s-3)' }}>
                        {docsOf.map((d) => <button key={d.id} type="button" onClick={stop(() => viewDocument(d))} aria-label={`View ${p.name}'s ${d.kind}`} style={{ minHeight: 44, padding: '0 var(--gap-card)', background: 'transparent', color: C.ink, border: `1.5px solid ${C.ink}`, borderRadius: 'var(--btn-radius)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>{`View ${d.kind}`}</button>)}
                      </div>
                    )}
                  </div>
                );
                // Commas, not separators: a wrapped title never starts or ends a line on a dot.
                // A name of two words is one unit (wholeName), so a long one takes a line of its own
                // and is never split with one word alone; below 345px the title's letters sit closer
                // (.lv-party-title) so that line fits a 320 screen.
                // That party's document checks, the same line as the primary's, under their own name.
                const checks = p.status === 'submitted' ? <IntegrityLine report={p.docVerifications?.[0] || null} style={{ paddingBottom: 'var(--s-2)' }} /> : null;
                return <div key={p.id} data-party-row={p.status} data-party={p.id}>{renderSection(a, `party-${p.id}`, `${wholeName(p.name)}, ${String(p.roleLabel).toLowerCase()}, ${String(p.statusLabel).toLowerCase()}`, false, body, checks)}</div>;
              })}
              <div style={{ fontSize: 'var(--t-body-2)', color: C.inkMute, lineHeight: 'var(--lh-body)', marginTop: 'var(--s-2)', textWrap: 'balance' }}>{noWidow(INVITE_CARD.householdLine)}</div>
            </div>
          )}

          <ScreeningChecklist applicant={a} listing={listing} profile={profile} onChange={(conf) => patchConfirmations(a.linkId, conf)} onReference={(resp) => setApplicants((prev) => prev.map((x) => (x.linkId === a.linkId ? { ...x, referenceResponse: resp } : x)))} heldDocuments={(a.storedDocuments || []).filter((d) => !d.partyId)} partyDocuments={(a.storedDocuments || []).filter((d) => d && d.partyId && !d.deletedAt)} onViewDocument={viewDocument} />

          {/* VERIFICATION (components/verification/VerificationSection.js): one heading over the three
              checks, in this order: the Rentletter check, Document matching, Checked for edits. Each
              keeps its own label, colour and wording. The realtor's own confirmations stay in the
              checklist above. */}
          <VerificationSection linkId={a.linkId} sample={isSampleApplicant(a) ? (app.full_name === SAMPLE_EDITED_NAME ? 'edited' : app.full_name === SAMPLE_CHECK_NAME ? 'checked' : '') : ''}>
          {/* The Rentletter check: the request (1 credit, behind its own confirm sheet), its state,
              and what Rentletter confirmed, apart from the realtor's own confirmations above. */}
          {isSampleApplicant(a) ? (
            // A sample applicant is never asked about and never checked: the second shows a finished
            // sample check, tagged, and the others show no check at all.
            app.full_name === SAMPLE_CHECK_NAME ? (
              <div data-verification-item="rentletter">
              <div data-sample-check="">
                <p style={{ margin: 'var(--s-4) 0 0' }}><SampleTag /></p>
                <CheckResult check={sampleRentletter.check} province={listingProvince(listing, profile)} />
              </div>
              </div>
            ) : null
          ) : (
            <RentletterCheck applicant={a} credits={credits} onChanged={async () => { await refreshApplicant(a.linkId); await reloadCredits(); }} />
          )}

          <ApplicantDocIntel
            listingId={listing.id}
            linkId={a.linkId}
            applicationId={app.id}
            applicantName={app.full_name}
            initialVerifications={a.docVerifications}
            initialArchived={a.docArchived}
            profileUpdatedAt={app.profile_updated_at}
            onSaved={(patch) => setApplicants((prev) => prev.map((x) => (x.linkId === a.linkId ? { ...x, ...patch } : x)))}
            onAnalyzed={() => refreshApplicant(a.linkId)}
            heldDocuments={Array.isArray(a.storedDocuments) ? a.storedDocuments.filter((d) => !d.partyId) : a.storedDocuments}
            realtorName={profile?.full_name}
            onViewDocument={viewDocument}
            onDeleteDocuments={() => deleteDocuments(a.linkId)}
            docRequest={a.docRequest || null}
            focus={focusDocIntel?.linkId === a.linkId || focusDocFor?.linkId === a.linkId ? (focusDocIntel || focusDocFor) : null}
          />

          {/* Checked for edits: what the edit check found in the credit report the tenant uploaded,
              in its own block, apart from every verified label. For the realtor only. */}
          <EditCheck applicant={a} />
          </VerificationSection>

          {/* The profile the tenant shared by applying with it (lib/profileShares.js): the whitelist and
              the facts read from documents, each view logged for the tenant. */}
          <SharedProfile linkId={a.linkId} hideOffer={!!a.application && !notShared(a.application, 'prepay_months') && a.application.prepay_months === 0} />

          {/* ACTIONS, after the facts. The drag is the fast path; these are the deliberate one. */}
          <div className="rl-ctrl-row" style={{ marginTop: 'var(--s-4)', paddingTop: 'var(--s-3)', borderTop: `1px solid ${C.rule}` }}>
            {isSetAside ? (
              <button onClick={() => restoreApplicant(a)}
                style={{ background: 'transparent', color: C.ink, border: `1.5px solid ${C.ink}`, borderRadius: 'var(--btn-radius)', padding: '0 var(--gap-card)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', minHeight: 44, fontFamily: 'inherit' }}>
                Restore
              </button>
            ) : (
              <button data-destructive="" onClick={() => openSetAside(a)} title="Record a screenable reason to set aside"
                style={{ background: 'transparent', color: C.ink, border: `1.5px solid ${C.ink}`, borderRadius: 'var(--btn-radius)', padding: '0 var(--gap-card)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', minHeight: 44, fontFamily: 'inherit' }}>
                Set aside
              </button>
            )}
            {offersReconsider(a, listing) && (
              <button type="button" onClick={() => openReconsider(a)}
                style={{ background: 'transparent', color: C.ink, border: `1.5px solid ${C.ink}`, borderRadius: 'var(--btn-radius)', padding: '0 var(--gap-card)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', minHeight: 44 }}>
                {RECONSIDER_COPY.action}
              </button>
            )}
            {offersShortlist(a) && (
              <button type="button" onClick={() => shortlistApplicant(a)}
                style={{ background: 'transparent', color: C.ink, border: `1.5px solid ${C.ink}`, borderRadius: 'var(--btn-radius)', padding: '0 var(--gap-card)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', minHeight: 44 }}>
                {RECONSIDER_COPY.shortlist}
              </button>
            )}
            {referralsEnabled() && !app.referral_meta && !['pending', 'approved'].includes(ref?.status) && ( // lib/features.js
              <button onClick={() => setReferFor(a)} title="Refer this applicant to another realtor. They must approve first"
                style={{ background: 'transparent', color: C.inkSoft, border: `1px solid ${C.ruleDark}`, borderRadius: 'var(--btn-radius)', padding: 'var(--s-2) var(--gap-card)', fontSize: 'var(--t-body-2)', fontWeight: 600, cursor: 'pointer', minHeight: 40 }}>
                Refer
              </button>
            )}
            {canWithdraw && <button data-destructive="" onClick={() => withdrawApplicant(a)} title="Tenant withdrew"
              style={{ background: 'transparent', color: C.ink, border: `1.5px solid ${C.ink}`, borderRadius: 'var(--btn-radius)', padding: '0 var(--gap-card)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', minHeight: 44, fontFamily: 'inherit' }}>
              Withdrew
            </button>}
          </div>
        </div>)}
      </div>
      </SwipeCard>
    );
  };

  return (
    <>
      <Head>
        <title>{displayLabel(l, 'Listing')} · Rentletter</title>
      </Head>
      <GlobalStyle />
      <MotionStyles />
      <div style={{ minHeight: '100vh', minHeight: '100dvh', background: 'var(--paper)', overflowX: 'clip' }}>
        {/* The shell (components/dashboard/DashShell.js): a listing has red actions of its own, so New listing is outlined here. */}
        <DashShell profile={profile} onAssistantAction={onNoticeAction} current="listings" newPrimary={false} locked={locked}>

        {/* The paywall: a column centred in the main area (DashShell ds-mid). */}
        {locked && <div className="ds-mid" style={{ maxWidth: 760, margin: '0 auto', padding: '0 var(--page-gutter)', '--ds-col': '696px' }}><Paywall entitlement={entitlement} profile={profile} /></div>}
        {/* At 1280 and wider the listing fills the main area in two columns (lv-cols below); under
            1280 it is this reading column, held at the main area's left from 1024. */}
        {!locked && <div className="ds-col lv-page" style={{ maxWidth: 760, margin: '0 auto', padding: 'var(--s-4) var(--page-gutter) var(--s-7)', '--ds-col': '696px' }}>
          <a {...linkProps(adapter.paths.home, { back: true })} style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--s-1)', fontSize: 'var(--t-body-2)', color: C.inkSoft, textDecoration: 'none', marginBottom: 'var(--s-4)' }}>
            <span style={{ transform: 'rotate(180deg)', display: 'inline-flex' }}><Icon name="arrow" size={15} /></span> All listings
          </a>
          {/* One screen, shown in one step (components/brand/Loader.js Reveal): the door until the
              applicants are in hand, then the listing and its applicants at once. */}
          {/* While the applicants load, the address carried from the tap stays as the title (components/nav/RouteLoader.js). */}
          <Reveal ready={applicantsLoaded} label="Loading the listing" placeholder={<><CarriedTitle listing={l} /><ScreenLoader label="Loading the listing" /></>} failed={applicantsWatch.failed ? <LoadFailed onRetry={applicantsWatch.again} /> : null}>

          {/* TWO COLUMNS from 1280 (lv-cols): at the left, flexible, the header card and the
              applicants; at the right (lv-side, 380 to 420px, staying on screen as the page scrolls)
              the landlord card, then the post kit and the details. Under 1280 the right column
              comes under the applicants. */}
          <div className="lv-cols">
          <div className="lv-main">
          {/* THE HEADER CARD: the listing as one paper card above the applicants. Address with
              Edit and Duplicate, the listing's facts and its criteria as pills, the invite link row. */}
          <section className="rl-card" style={{ padding: 'var(--card-pad)', minWidth: 0, overflow: cover ? 'hidden' : undefined }}>
            {/* The cover photo, at the top of the card from edge to edge, cropped to fill. */}
            {cover ? (
              <div data-listing-cover="" style={{ margin: 'calc(-1 * var(--card-pad)) calc(-1 * var(--card-pad)) var(--card-pad)', height: 'clamp(160px, 26vw, 300px)', background: C.paperDeep }}>
                <img src={cover} alt="" draggable={false} decoding="async" style={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover' }} />
              </div>
            ) : null}
            {/* The address and Edit share the row while the address keeps 220px; narrower (320), Edit
                drops below it and the address takes the card's width. */}
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: 'var(--s-3)' }}>
              <h1 className="t-d1" style={{ color: C.ink, overflowWrap: 'anywhere', minWidth: 0, flex: '1 1 220px', textWrap: 'balance' }}>
                {displayLabel(l, 'Untitled listing')}
              </h1>
              {/* Centred on the first line of the address: the line box is 28 * 1.15, the button 44. */}
              {/* Edit, and Duplicate: the new listing form filled from this one, the unit left empty. */}
              <span style={{ display: 'inline-flex', gap: 'var(--s-2)', flexShrink: 0, marginTop: -6 }}>
                <button onClick={() => setEditOpen(true)} style={{ minHeight: 44, padding: '0 var(--gap-card)', background: 'transparent', color: C.ink, border: `1.5px solid ${C.ink}`, borderRadius: 'var(--btn-radius)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0 }}>Edit</button>
                <button type="button" data-duplicate-listing="" onClick={() => go(`${adapter.paths.home}${adapter.paths.home.includes('?') ? '&' : '?'}duplicate=${encodeURIComponent(listing.id)}`, { back: true })} style={{ minHeight: 44, padding: '0 var(--gap-card)', background: 'transparent', color: C.ink, border: `1px solid ${C.ruleDark}`, borderRadius: 'var(--btn-radius)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0 }}>Duplicate</button>
              </span>
            </div>
            {/* The listing's facts, then its criteria: one pill each (components/ui.js StatusPills). */}
            {/* Archived (db/025): its link takes no applications; everything on it stays readable. */}
            {archived ? (
              <div data-listing-archived="" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--s-2) var(--s-3)', marginTop: 'var(--s-3)', padding: 'var(--s-2) var(--s-2) var(--s-2) var(--s-3)', borderRadius: 'var(--card-radius)', background: C.paperDeep }}>
                <span style={{ fontSize: 'var(--t-body-2)', color: C.ink, lineHeight: 'var(--lh-body)', textWrap: 'balance' }}>Archived. Its link takes no applications.</span>
                <button type="button" onClick={() => setArchived(false)} disabled={archiveBusy} style={{ minHeight: 44, padding: '0 var(--gap-card)', background: C.card, color: C.ink, border: `1px solid ${C.ruleDark}`, borderRadius: 'var(--btn-radius)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}><Pending busy={archiveBusy} label="Restoring the listing">Restore</Pending></button>
              </div>
            ) : null}
            <StatusPills label="The listing" style={{ marginTop: 'var(--s-3)' }} items={[
              !listingOpen(l) ? [listingStanding(l).withdrawn ? 'Closed' : 'Leased', listingStanding(l).closedAt ? formatListingDate(listingStanding(l).closedAt, listingProvince(l, profile)) : null].filter(Boolean).join(' ') : null,
              l.monthly_rent ? `$${Number(l.monthly_rent).toLocaleString('en-CA')} per month` : 'Rent not set',
              // The newer facts (db/030) only on a listing that carries their columns.
              'dens' in l && listingOpen(l) ? availabilityLabel(l) || null : null,
              formatUnit(l.bedrooms, l.dens) || null,
              formatBaths(l.bathrooms) || null,
              'dens' in l ? formatSqft(l.square_feet) || null : null,
              'dens' in l ? parkingLabel(l.parking_included, l.parking_details) : null,
            ]} />
            {/* The short description tenants read, as plain text with its line breaks kept. */}
            {l.description ? <p data-listing-description="" style={{ margin: 'var(--s-3) 0 0', fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 'var(--lh-body)', whiteSpace: 'pre-line', overflowWrap: 'anywhere', textWrap: 'pretty', maxWidth: '68ch' }}>{l.description}</p> : null}
            {criteria.length ? (
              <StatusPills label="Criteria" items={criteria} style={{ marginTop: 'var(--s-2)' }} />
            ) : (
              <div style={{ fontSize: 'var(--t-body-2)', color: C.inkMute, marginTop: 'var(--s-3)' }}>No criteria set</div>
            )}
            {/* The sample listing says what it is, with its own way out, and has no link to share. */}
            {sample ? (
              <div data-sample-banner="" style={{ display: 'grid', gap: 'var(--s-3)', justifyItems: 'start', marginTop: 'var(--gap-card)', padding: 'var(--s-4)', border: `1px dashed ${C.ruleDark}`, borderRadius: R.ctrl }}>
                <SampleTag />
                <p style={{ margin: 0, fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 'var(--lh-body)', textWrap: 'balance' }}>{noWidow('This listing, its applicants and their documents are a sample. Nothing in it is real, and nothing in it is sent.')}</p>
                <RemoveSample onRemoved={() => go(adapter.paths.home)} />
              </div>
            ) : null}
            {/* The invite link, one tap away: the URL in the field, Copy inside the row at the right. */}
            <div className="rl-ctrl-row" style={{ marginTop: 'var(--gap-card)' }}>
              {sample ? (
                <button type="button" onClick={() => setSampleNote(SAMPLE_LINES.share)} data-sample-share="" style={{ minHeight: 44, padding: '0 var(--gap-card)', background: 'transparent', color: C.ink, border: `1.5px solid ${C.ink}`, borderRadius: 'var(--btn-radius)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Get invite link</button>
              ) : !listingOpen(l) ? (
                <div style={{ display: 'flex', alignItems: 'center', minHeight: 44, padding: '0 var(--s-3)', flex: 1, borderRadius: R.ctrl, border: `1px solid ${C.rule}`, background: C.paperDeep, color: C.inkSoft, fontSize: 'var(--t-body-2)', fontWeight: 600 }}>Invite link closed</div>
              ) : inviteShareUrl ? (
                <>
                  <input readOnly value={inviteShareUrl} onFocus={(e) => e.target.select()} aria-label="Invite link" title={inviteShareUrl}
                    style={{ flex: 1, minWidth: 0, minHeight: 44, padding: '0 var(--s-3)', fontSize: 'var(--t-body)', borderRadius: 'var(--card-radius)', border: `1px solid ${C.ruleDark}`, background: C.paperDeep, color: C.ink, textOverflow: 'ellipsis' }} />
                  <button onClick={copy} style={{ minHeight: 44, minWidth: 72, padding: '0 var(--gap-card)', background: 'transparent', color: C.ink, border: `1.5px solid ${C.ink}`, borderRadius: 'var(--btn-radius)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0 }}>{copied ? 'Copied' : 'Copy'}</button>
                </>
              ) : (
                <button onClick={() => getInvite(false)} disabled={inviteLoading} style={{ minHeight: 44, padding: '0 var(--gap-card)', background: 'transparent', color: C.ink, border: `1.5px solid ${C.ink}`, borderRadius: 'var(--btn-radius)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}><Pending busy={inviteLoading} label="Creating your invite link">Get invite link</Pending></button>
              )}
            </div>
            {error && (
              <div style={{ marginTop: 'var(--s-3)', padding: 'var(--s-3) var(--s-4)', background: C.dangerTint, borderRadius: R.ctrl, borderLeft: `3px solid ${C.red}`, fontSize: 'var(--t-body-2)', color: C.ink }}>{error}</div>
            )}
            {/* NOT REACHED: after a status change, whoever the messages did not reach, by name, with the one reason. */}
            {notReached.length > 0 && (
              <div id="not-reached" role="status" style={{ marginTop: 'var(--s-3)', padding: 'var(--s-3) var(--s-4)', background: C.paperDeep, borderRadius: R.ctrl, borderLeft: `3px solid ${C.ink}`, fontSize: 'var(--t-body-2)', color: C.ink, lineHeight: 'var(--lh-body)' }}>
                <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 'var(--s-3)' }}>
                  <span style={{ fontWeight: 700 }}>Not reached</span>
                  <button type="button" onClick={() => setNotReached([])} aria-label="Dismiss" style={{ minHeight: 44, padding: '0 var(--s-2)', background: 'transparent', border: 'none', color: C.inkSoft, fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer' }}>Dismiss</button>
                </div>
                <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
                  {notReached.map((n, i) => (
                    <li key={i} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: '0 var(--s-3)', minHeight: 32 }}>
                      <span style={{ fontWeight: 600, minWidth: 0, overflowWrap: 'anywhere' }}>{noWidow(n.name)}</span>
                      <span style={{ color: C.inkSoft, flexShrink: 0 }}>{n.reason === 'no_email' ? 'No email on file' : n.reason === 'preview' ? 'Demo: nothing is sent' : n.reason === 'no_mailer' ? 'Email is off' : 'Email did not go out'}</span>
                    </li>
                  ))}
                </ul>
                <div style={{ color: C.inkSoft, marginTop: 'var(--s-2)' }}>Reach them another way.</div>
              </div>
            )}
          </section>

          {/* WHO GOT IT: the existing bottom sheet; the radio list is its body. Confirm is the one red button on it. */}
          <ConfirmSheet open={rentedOpen} title="Who got it?" confirmLabel="Confirm" cancelLabel="Cancel" busy={statusBusy} busyLabel="Marking the listing leased" onConfirm={confirmRented} onCancel={() => { setRentedOpen(false); setDeadEnd(null); }}
            footer={deadEnd && deadEnd.linkId === rentedPick ? (() => {
              const who = applicants.find((x) => x.linkId === deadEnd.linkId);
              return (
                <div role="status" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--s-3)', marginTop: 'var(--s-3)', paddingTop: 'var(--s-3)', borderTop: `1px solid ${C.rule}` }}>
                  <span style={{ fontSize: 'var(--t-body)', color: C.ink, lineHeight: 1.35 }}>{deadEnd.kind === 'shortlist' ? RECONSIDER_COPY.deadEndShortlist : RECONSIDER_COPY.deadEnd}</span>
                  <button type="button" onClick={() => (deadEnd.kind === 'shortlist' ? shortlistApplicant(who) : openReconsider(who))} disabled={!who}
                    style={{ flexShrink: 0, background: 'transparent', color: C.ink, border: `1.5px solid ${C.ink}`, borderRadius: 'var(--btn-radius)', padding: '0 var(--gap-card)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', minHeight: 44 }}>
                    {deadEnd.kind === 'shortlist' ? RECONSIDER_COPY.shortlist : RECONSIDER_COPY.action}
                  </button>
                </div>
              );
            })() : null}
            body={(
              <span style={{ display: 'block' }}>
                <span role="radiogroup" aria-label="Who got the unit" style={{ display: 'block' }}>
                  {active.map((a) => {
                    const fit = a.application?.fit;
                    return (
                      <label key={a.linkId} style={{ display: 'flex', alignItems: 'center', gap: 'var(--s-3)', minHeight: 44, cursor: 'pointer', color: C.ink, fontSize: 'var(--t-body)' }}>
                        <input type="radio" name="rented-pick" checked={rentedPick === a.linkId} onChange={() => { setRentedPick(a.linkId); setDeadEnd(null); }} style={{ width: 20, height: 20, margin: 0, accentColor: C.ink, flexShrink: 0 }} />
                        {/* The name, and its Fit beside it, or under it when the two do not fit on one line. */}
                        <span style={{ flex: 1, minWidth: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: '0 var(--s-3)' }}>
                          <span style={{ minWidth: 0 }}>{a.application?.full_name || 'Applicant'}</span>
                          {fit && fit.score != null && <span className="num" style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, whiteSpace: 'nowrap' }}>{fitLine(fit)} ({fit.label})</span>}
                        </span>
                      </label>
                    );
                  })}
                  <label style={{ display: 'flex', alignItems: 'center', gap: 'var(--s-3)', minHeight: 44, cursor: 'pointer', color: C.ink, fontSize: 'var(--t-body)' }}>
                    <input type="radio" name="rented-pick" checked={rentedPick === 'outside'} onChange={() => { setRentedPick('outside'); setDeadEnd(null); }} style={{ width: 20, height: 20, margin: 0, accentColor: C.ink, flexShrink: 0 }} />
                    <span>Someone outside Rentletter</span>
                  </label>
                </span>
                <label style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--s-3)', minHeight: 44, marginTop: 'var(--s-2)', paddingTop: 'var(--s-3)', borderTop: `1px solid ${C.rule}`, cursor: 'pointer', color: C.ink, fontSize: 'var(--t-body-2)', lineHeight: 'var(--lh-body)' }}>
                  <input type="checkbox" checked={rentedNotify} onChange={(e) => setRentedNotify(e.target.checked)} style={{ width: 20, height: 20, margin: '1px 0 0', accentColor: C.ink, flexShrink: 0 }} />
                  <span style={{ textWrap: 'balance' }}>Let the others know and ask if they want to be kept for similar units</span>
                </label>
              </span>
            )} />

          {/* DELETE and WITHDRAW: the confirm sheet, destructive wording, the danger red on the action. */}
          {delCheck.deletable ? (
            <ConfirmSheet open={deleteOpen} danger title="Delete this listing?" confirmLabel="Delete listing" cancelLabel="Keep it" busy={deleteBusy} busyLabel="Deleting the listing" onConfirm={remove} onCancel={() => setDeleteOpen(false)}
              body={delCheck.tests ? 'Its test applications go with it, and the invite link stops working. This cannot be undone.' : 'The invite link stops working. This cannot be undone.'} />
          ) : (
            <ConfirmSheet open={deleteOpen} title="This listing cannot be deleted" confirmLabel={archivable && !archived ? 'Archive it' : 'Close'} cancelLabel="Keep it" busy={archiveBusy} busyLabel="Archiving the listing" onConfirm={() => (archivable && !archived ? setArchived(true) : setDeleteOpen(false))} onCancel={() => setDeleteOpen(false)}
              body={NOT_DELETABLE_LINE} />
          )}
          <ConfirmSheet open={!!withdrawFor} danger title={`Mark ${withdrawFor?.application?.full_name || 'this applicant'} as withdrawn?`} confirmLabel="Mark withdrawn" cancelLabel="Cancel" onConfirm={confirmWithdraw} onCancel={() => setWithdrawFor(null)}
            body="Only when the tenant told you they withdrew. It removes them from your ranked list." />

          {/* WHY LOOK AGAIN: three screenable, factual reasons about the deal, never about the person. */}
          <ConfirmSheet open={!!reconsiderFor} cardRadius title={RECONSIDER_COPY.sheetTitle} confirmLabel={RECONSIDER_COPY.confirm} cancelLabel="Cancel" busy={reconsiderBusy} busyLabel="Saving" onConfirm={confirmReconsider} onCancel={() => setReconsiderFor(null)}
            body={(
              <span role="radiogroup" aria-label={RECONSIDER_COPY.sheetTitle} style={{ display: 'block' }}>
                {RECONSIDER_REASONS.map((code) => (
                  <label key={code} style={{ display: 'flex', alignItems: 'center', gap: 'var(--s-3)', minHeight: 44, cursor: 'pointer', color: C.ink, fontSize: 'var(--t-body)' }}>
                    <input type="radio" name="reconsider-reason" checked={reconsiderReason === code} onChange={() => setReconsiderReason(code)} style={{ width: 20, height: 20, margin: 0, accentColor: C.ink, flexShrink: 0 }} />
                    <span style={{ flex: 1, minWidth: 0, textWrap: 'balance' }}>{RECONSIDER_REASON_LABELS[code]}</span>
                  </label>
                ))}
              </span>
            )} />

          {/* Where the listing is: the dark map of the building, under the header card, for a listing
              whose address was picked (components/maps/ListingMap.js). Without a point, nothing and no gap. */}
          {locationOf(l) ? <ListingMap address={displayAddress(l)} location={locationOf(l)} label={displayLabel(l, 'the listing')} style={{ marginTop: 'var(--gap-section)' }} /> : null}

          <div style={{ height: 'var(--gap-section)' }} aria-hidden="true" />

          {/* ── APPLICANTS. One title, one count, one line of state. The cards do the rest. ── */}
          <section className="rl-card" style={{ padding: 'var(--card-pad)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 'var(--s-3)', marginBottom: 'var(--s-1)' }}>
              <h2 className="t-d2" style={{ color: C.ink }}>Applicants</h2>
              <span className="t-d3 num" style={{ color: C.ink }}>{active.length}</span>
            </div>
            {statePills(active).length > 0 && <StatusPills label="Applicants by state" items={statePills(active)} style={{ marginBottom: 'var(--s-3)' }} />}

            {totalApplicants === 0 ? (
              <div style={{ padding: 'var(--s-5)', textAlign: 'center', background: C.paperDeep, border: `1px dashed ${C.sand}`, borderRadius: R.card, marginTop: 'var(--s-3)' }}>
                <div style={{ display: 'inline-flex', marginBottom: 'var(--s-3)', color: C.inkMute }}><Icon name="users" size={28} /></div>
                <div style={{ fontSize: 'var(--t-body)', fontWeight: 700, color: C.ink, marginBottom: 'var(--s-1)' }}>No applicants yet</div>
                <p style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 1.55, maxWidth: 380, margin: '0 auto' }}>
                  Share your invite link above. As tenants apply, they appear here ranked against your stated criteria, best fit first.
                </p>
              </div>
            ) : compareOpen ? (
              <CompareTenants pool={comparePool} unitRules={{ pets: listing?.allows_pets, smoking: listing?.allows_smoking }} onClose={() => setCompareOpen(false)} />
            ) : (
              <>
                {hintText && (
                  <p style={{ fontSize: 'var(--t-body-2)', color: C.inkMute, lineHeight: 1.5, marginBottom: 'var(--s-3)', textWrap: 'balance' }}>Tip: push a card left to set it aside. Push a set aside card right to restore it.</p>
                )}
                <div ref={rankedRef} data-ranked-list="" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 'var(--s-2)' }}>
                  {active.map((a, idx) => (
                    <React.Fragment key={a.linkId}>
                      {renderApplicantCard(a, { rank: idx + 1, isSetAside: false })}
                    </React.Fragment>
                  ))}
                </div>
                {active.length >= 2 && (
                  <button type="button" onClick={() => setCompareOpen(true)} style={{ marginTop: 'var(--s-4)', minHeight: 44, padding: '0 var(--gap-card)', background: 'transparent', color: C.ink, border: `1.5px solid ${C.ink}`, borderRadius: 'var(--btn-radius)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Compare</button>
                )}

                {setAsideList.length > 0 && (
                  <div style={{ marginTop: 'var(--gap-section)' }}>
                    <div style={{ fontSize: 'var(--t-eyebrow)', color: C.inkMute, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 'var(--s-1)' }}>Set aside ({setAsideList.length})</div>
                    <p style={{ fontSize: 'var(--t-body-2)', color: C.inkMute, lineHeight: 1.5, marginBottom: 'var(--s-3)', textWrap: 'balance' }}>
                      Set aside for the screenable reasons noted. Still shown to your landlord, at the bottom.
                    </p>
                    <div ref={asideRef} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 'var(--s-2)' }}>
                      {setAsideList.map((a) => renderApplicantCard(a, { rank: null, isSetAside: true }))}
                    </div>
                  </div>
                )}
              </>
            )}
          </section>

          </div>
          <aside className="lv-side" data-stuck="" aria-label="The landlord and the listing">
          {/* LANDLORD (once anyone has applied): Send, the PDF and the text under it, then the sent
              line. Signed by and the landlord's details live in the Details fold under it. Send is
              red when no card owns the red on this page, ink otherwise. */}
          {totalApplicants > 0 && (
            <section id="report" className="rl-card" style={{ padding: 'var(--card-pad)', scrollMarginTop: 'calc(var(--ds-bar-h, 0px) + 16px)' }}>
              <h2 className="t-d2" style={{ color: C.ink, margin: '0 0 var(--gap-line)', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--s-2)' }}>Landlord{sample ? <SampleTag /> : null}</h2>
              <div className="rl-ctrl-row">
                <button type="button" onClick={openSend} aria-haspopup="dialog" className="rl-btn" data-send-open=""
                  style={{ flex: '1 1 100%', minHeight: 44, background: primaryLinkId ? C.inkFill : 'var(--action)', color: primaryLinkId ? C.onInk : C.onRed, border: 'none', borderRadius: 'var(--btn-radius)', padding: '0 var(--gap-card)', fontSize: 'var(--t-body)', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
                  {l.landlord_name ? `Send to ${String(l.landlord_name).trim().split(/\s+/)[0]}` : 'Send report'}
                </button>
                <ReportDeparture token={departToken} onDone={() => setDepartToken(0)} />
              </div>
              {/* From the latest snapshot once one exists; the live preview before any send. Two quiet
                  buttons under Send, side by side at every width (as the Profile's logo actions,
                  components/dashboard/ProfileEditorBody.js pe-acts): Copy text reads Copied in place. */}
              <div className="lv-ll-acts" data-landlord-acts="">
                <button type="button" onClick={downloadPdf} disabled={pdfBusy} className="ds-btn ds-btn-quiet"><Pending busy={pdfBusy} label="Building the report PDF">Download PDF</Pending></button>
                <button type="button" onClick={copyText} disabled={textBusy} className="ds-btn ds-btn-quiet"><Pending busy={textBusy} label="Writing the report text">{textCopied ? 'Copied' : 'Copy text'}</Pending></button>
              </div>
              {/* The latest frozen report: when it went, how often it was opened, how many want to meet. The
                  day it went reads on the listing's clock, in its own province or its realtor's (lib/dates.js). */}
              {l.snapshot && sentPills(l.snapshot, listingProvince(l, profile)) && (
                <div style={{ marginTop: 'var(--s-2)', display: 'flex', alignItems: 'center', gap: 'var(--s-2) var(--s-3)', flexWrap: 'wrap' }}>
                  <StatusPills label="The report" items={sentPills(l.snapshot, listingProvince(l, profile))} />
                  <a href={`https://rentletter.ca/r/${l.snapshot.token}`} target="_blank" rel="noopener" onClick={() => setBrandHint(true)} className="ds-btn ds-btn-line" data-press="">View as landlord</a>
                </div>
              )}
              {brandHint && needsBrandingHint(profile) && (
                <div style={{ margin: 'var(--s-2) 0 0' }}>
                  <p style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 'var(--lh-body)', margin: 0, textWrap: 'balance' }}>{`${BRANDING_HINT} ${BRANDING_HINT_LINK}`}</p>
                  <a {...linkProps(adapter.paths.profile)} className="ds-btn ds-btn-line" data-press="" style={{ marginTop: 'var(--s-2)' }}>Open your profile</a>
                </div>
              )}
              {sendMsg && (
                <div style={{ marginTop: 'var(--s-2)', fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 'var(--lh-body)', textWrap: 'balance' }}>{sendMsg}</div>
              )}
            </section>
          )}
          {/* THE REFERENCE CARD: the post kit and the details, each a 44px toggle row with its fold
              under it, as they were under the invite row. */}
          <section className="rl-card lv-ref" style={{ padding: 'var(--card-pad)', paddingTop: 'var(--s-2)', paddingBottom: 'var(--s-2)', minWidth: 0 }}>
            {/* THE POST KIT: a 44px toggle row under the invite row, hidden with it when the listing
                is rented or closed. Open: the short link, three texts and the QR, each with an ink
                outlined Copy at the right that reads Copied for two seconds. */}
            {listingOpen(l) && inviteShareUrl && (
              <>
                <button type="button" onClick={() => setKitOpen((o) => !o)} aria-expanded={kitOpen} aria-controls="listing-post-kit"
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', minHeight: 44, marginTop: 'var(--gap-card)', padding: 0, background: 'transparent', border: 'none', borderTop: `1px solid ${C.rule}`, borderRadius: 0, color: C.ink, fontSize: 'var(--t-body)', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }}>
                  <span>{kitOpen ? 'Hide post kit' : 'Post kit'}</span>
                  <span className={`m-chev ${kitOpen ? 'open' : ''}`} aria-hidden="true" style={{ flexShrink: 0 }}><Icon name="chevronD" size={16} /></span>
                </button>
                <div id="listing-post-kit" className={`lv-fold ${kitOpen ? 'lv-fold-open' : ''}`} aria-hidden={!kitOpen}>
                  <div>
                    <div style={{ paddingTop: 'var(--s-3)', borderTop: `1px solid ${C.rule}` }} inert={!kitOpen}>
                      {[
                        ['Short link', kitShort || 'Short link on its way', 'short'],
                        ['Description', kitTexts.description, 'description'],
                        ['Instagram bio', kitTexts.instagram, 'instagram'],
                        ['Saved reply', kitTexts.reply, 'reply'],
                      ].map(([label, text, key]) => (
                        <div key={key} data-kit-item={label} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gridTemplateAreas: '"label copy" "text text"', alignItems: 'center', gap: 'var(--s-1) var(--s-3)', padding: 'var(--s-2) 0', borderBottom: `1px solid ${C.rule}` }}>
                          <div style={{ gridArea: 'label', fontSize: 'var(--t-eyebrow)', color: C.inkMute, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase' }}>{label}</div>
                          {/* The text under its label and Copy, at the card's full width; the link on its own line (kitDisplay). */}
                          <div data-kit-text style={{ gridArea: 'text', fontSize: 'var(--t-body)', color: C.ink, lineHeight: 'var(--lh-body)', overflowWrap: 'anywhere' }}>{kitDisplay(text)}</div>
                          <button type="button" onClick={() => kitCopy(key, kitShort ? text : '')} disabled={!kitShort} aria-label={`Copy ${label.toLowerCase()}`}
                            style={{ gridArea: 'copy', minHeight: 44, minWidth: 84, padding: '0 var(--gap-card)', background: 'transparent', color: kitShort ? C.ink : C.inkMute, border: `1.5px solid ${kitShort ? C.ink : C.rule}`, borderRadius: 'var(--btn-radius)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: kitShort ? 'pointer' : 'default', fontFamily: 'inherit' }}>
                            {kitCopied === key ? 'Copied' : 'Copy'}
                          </button>
                        </div>
                      ))}
                      <div data-kit-item="QR" style={{ display: 'flex', alignItems: 'center', gap: 'var(--s-4)', padding: 'var(--s-3) 0 0', flexWrap: 'wrap' }}>
                        <div data-kit-qr aria-label={kitShort ? `QR code for ${kitShort}` : 'QR code'} role="img"
                          style={{ width: 160, height: 160, padding: 12, background: C.paper, border: `1px solid ${C.rule}`, borderRadius: R.ctrl, boxSizing: 'border-box', flexShrink: 0 }}
                          dangerouslySetInnerHTML={{ __html: kitShort ? kitQrSvg().replace('<svg ', '<svg style="display:block;width:100%;height:100%" ') : '' }} />
                        <div style={{ flex: 1, minWidth: 140 }}>
                          <div style={{ fontSize: 'var(--t-eyebrow)', color: C.inkMute, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 'var(--s-2)' }}>QR</div>
                          <div style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 'var(--lh-body)', marginBottom: 'var(--s-2)', textWrap: 'balance' }}>Opens the short link. Print it on the sign or the sheet.</div>
                          <button type="button" onClick={saveQr} disabled={!kitShort}
                            style={{ minHeight: 44, padding: '0 var(--gap-card)', background: 'transparent', color: kitShort ? C.ink : C.inkMute, border: `1.5px solid ${kitShort ? C.ink : C.rule}`, borderRadius: 'var(--btn-radius)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: kitShort ? 'pointer' : 'default', fontFamily: 'inherit' }}>Save QR</button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}
            {/* The toggle row: full width, 44px, hairline above, the applicant cards' chevron. */}
            <button type="button" onClick={() => setDetailsOpen((o) => !o)} aria-expanded={detailsOpen} aria-controls="listing-details"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', minHeight: 44, marginTop: 'var(--gap-card)', padding: 0, background: 'transparent', border: 'none', borderTop: `1px solid ${C.rule}`, borderRadius: 0, color: C.ink, fontSize: 'var(--t-body)', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }}>
              <span>{detailsOpen ? 'Hide details' : 'Details'}</span>
              <span className={`m-chev ${detailsOpen ? 'open' : ''}`} aria-hidden="true" style={{ flexShrink: 0 }}><Icon name="chevronD" size={16} /></span>
            </button>
            {/* THE DETAILS FOLD, inside the card: the reference, closed on every visit. Height animates
                on the settle curve (grid rows 0fr to 1fr); reduced motion snaps. */}
            <div id="listing-details" className={`lv-fold ${detailsOpen ? 'lv-fold-open' : ''}`} aria-hidden={!detailsOpen}>
              <div>
                <div style={{ paddingTop: 'var(--s-3)', borderTop: `1px solid ${C.rule}` }} inert={!detailsOpen}>
                  <div style={{ fontSize: 'var(--t-eyebrow)', color: C.inkMute, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 'var(--s-3)' }}>Unit & preferences</div>
                  <Row label="Address" value={displayAddress(l) || 'not set'} />
                  <Row label="Monthly rent" value={l.monthly_rent ? `$${Number(l.monthly_rent).toLocaleString()}` : 'not set'} />
                  {l.property_type ? <Row label="Property type" value={propertyTypeLabel(l.property_type)} /> : null}
                  <Row label="Bedrooms" value={formatUnit(l.bedrooms) || 'not set'} />
                  {l.bathrooms ? <Row label="Bathrooms" value={formatBaths(l.bathrooms)} /> : null}
                  {/* Pets: allowed, or allowed with restrictions and the note. No line until one is chosen. */}
                  {petsChoice(l.allows_pets) ? <Row label="Pets" value={petsChoice(l.allows_pets) === 'restricted' && l.pets_note ? `Allowed with restrictions: ${l.pets_note}` : petsLabel(l.allows_pets).replace(/^Pets a/, 'A')} /> : null}
                  <Row label="Smoking" value={l.allows_smoking === 'yes' ? 'Allowed' : l.allows_smoking === 'outdoor' ? 'Outdoor only' : 'Not allowed'} />
                  <Row label="Parking" value={l.parking_included === 'yes' ? 'Included' : 'Not included'} />
                  <Row label="Max rent to income" value={`${capOf(l)}%`} />
                  <Row label="Landlord reference req." value={yn(l.pref_requires_landlord_reference)} />
                  <Row label="Employer verification req." value={yn(l.pref_requires_employer_verification)} />
                  <Row label="Credit report asked" value={yn(l.pref_ask_credit_report)} />
                  <Row label="Guarantor accepted" value={yn(l.pref_guarantor_accepted !== false)} />
                  {/* BOARD DETAILS: the rows lib/boardDetails.js returns, as returned (the entered
                      values, Heat, Hydro and Water always; no deposit is shown). */}
                  <div data-board-rows="" style={{ marginTop: 'var(--s-4)' }}>
                    <div style={{ fontSize: 'var(--t-eyebrow)', color: C.inkMute, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 'var(--s-2)' }}>Board details</div>
                    {boardRows(l, profile?.province).map(([label, value]) => <Row key={label} label={label} value={value} />)}
                  </div>
                  {l.pref_notes && (
                    <div style={{ marginTop: 'var(--s-3)', fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 'var(--lh-body)', textWrap: 'balance' }}>
                      <strong style={{ color: C.ink }}>Notes:</strong> {l.pref_notes}
                    </div>
                  )}
                  {/* Signed by: the name on this report and every report after it, with its Change link. */}
                  <div style={{ marginTop: 'var(--s-4)', paddingTop: 'var(--s-3)', borderTop: `1px solid ${C.rule}` }}>
                    <div style={{ fontSize: 'var(--t-eyebrow)', color: C.inkMute, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 'var(--s-2)' }}>Signed by</div>
                    {sigEditing ? (
                      <div style={{ display: 'flex', gap: 'var(--s-2)', alignItems: 'center', flexWrap: 'wrap' }}>
                        <input value={sigDraft} onChange={(e) => setSigDraft(e.target.value)} maxLength={SIGNATURE_MAX} autoCapitalize="words" autoComplete="off" aria-label="Signing name on reports" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveSignature(); } if (e.key === 'Escape') setSigEditing(false); }}
                          style={{ flex: '1 1 200px', minWidth: 0, padding: '0 var(--s-3)', fontSize: 'var(--t-body)', border: `1px solid ${C.ruleDark}`, borderRadius: R.ctrl, background: C.card, color: C.ink, minHeight: 44 }} />
                        <button type="button" onClick={saveSignature} disabled={sigBusy} style={{ background: 'transparent', color: C.ink, border: `1.5px solid ${C.ink}`, borderRadius: 'var(--btn-radius)', padding: '0 var(--gap-card)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', minHeight: 44, fontFamily: 'inherit' }}><Pending busy={sigBusy} label="Saving your signature">Save</Pending></button>
                        <button type="button" onClick={() => setSigEditing(false)} disabled={sigBusy} style={{ background: 'transparent', border: 'none', padding: '0 var(--s-2)', fontSize: 'var(--t-body-2)', fontWeight: 700, color: C.inkSoft, cursor: 'pointer', minHeight: 44, fontFamily: 'inherit' }}>Cancel</button>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--s-3)', minHeight: 44, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 'var(--t-body-2)', color: C.ink, fontWeight: 600, overflowWrap: 'anywhere' }}>{signingName(profile)}</span>
                        <button type="button" onClick={() => { setSigDraft(signingName(profile, '')); setSigEditing(true); }} className="ds-btn ds-btn-line">Change</button>
                      </div>
                    )}
                    <div style={{ fontSize: 'var(--t-body-2)', color: C.inkMute, lineHeight: 'var(--lh-body)', textWrap: 'balance' }}>The name that signs this report and every report after it.</div>
                  </div>
                  {/* The landlord client: name, email, phone from the listing; Edit listing adds them. */}
                  <div style={{ marginTop: 'var(--s-4)', paddingTop: 'var(--s-3)', borderTop: `1px solid ${C.rule}` }}>
                    <div style={{ fontSize: 'var(--t-eyebrow)', color: C.inkMute, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 'var(--s-2)' }}>Landlord client</div>
                    {(l.landlord_name || l.landlord_email || l.landlord_phone) ? (
                      <>
                        {l.landlord_name && <div style={{ fontSize: 'var(--t-body-2)', color: C.ink, overflowWrap: 'anywhere' }}>{l.landlord_name}</div>}
                        {l.landlord_email && <div style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, overflowWrap: 'anywhere' }}>{l.landlord_email}</div>}
                        {l.landlord_phone && <div style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, overflowWrap: 'anywhere' }}>{l.landlord_phone}</div>}
                      </>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--s-2) var(--s-3)', flexWrap: 'wrap' }}><span style={{ fontSize: 'var(--t-body-2)', color: C.inkMute, lineHeight: 'var(--lh-body)' }}>Not set.</span><button type="button" onClick={() => setEditOpen(true)} className="ds-btn ds-btn-line">Edit listing</button></div>
                    )}
                  </div>
                  {/* The invite link row: URL, Copy, then Regenerate link and Add by application number, two outlined buttons. */}
                  <div style={{ marginTop: 'var(--s-4)', paddingTop: 'var(--s-3)', borderTop: `1px solid ${C.rule}` }}>
                    <div style={{ fontSize: 'var(--t-eyebrow)', color: C.inkMute, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 'var(--s-2)' }}>Invite link</div>
                    {!listingOpen(l) ? (
                      <div style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 'var(--lh-body)', minHeight: 44, display: 'flex', alignItems: 'center' }}>Invite link closed. Reopen the listing to take applications again.</div>
                    ) : inviteShareUrl ? (
                      <div className="rl-ctrl-row">
                        <input readOnly value={inviteShareUrl} onFocus={(e) => e.target.select()} aria-label="Invite link"
                          style={{ flex: 1, minWidth: 200, minHeight: 44, padding: '0 var(--s-3)', fontSize: 'var(--t-body)', borderRadius: 'var(--card-radius)', border: `1px solid ${C.ruleDark}`, background: C.paperDeep, color: C.ink }} />
                        <button onClick={copy} style={{ minHeight: 44, padding: '0 var(--gap-card)', background: 'transparent', color: C.ink, border: `1.5px solid ${C.ink}`, borderRadius: 'var(--btn-radius)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>{copied ? 'Copied' : 'Copy'}</button>
                      </div>
                    ) : (
                      <button onClick={() => getInvite(false)} disabled={inviteLoading} style={{ minHeight: 44, padding: '0 var(--gap-card)', background: 'transparent', color: C.ink, border: `1.5px solid ${C.ink}`, borderRadius: 'var(--btn-radius)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}><Pending busy={inviteLoading} label="Creating your invite link">Get invite link</Pending></button>
                    )}
                    {/* The two buttons share one row and, on a phone, one width (R2, components/ui.js rl-ctrl-row). */}
                    <div className="rl-ctrl-row" style={{ marginTop: 'var(--s-1)' }}>
                      {inviteShareUrl && listingOpen(l) && <button onClick={() => getInvite(true)} disabled={inviteLoading} className="ds-btn ds-btn-line"><Pending busy={inviteLoading} label="Making a new link">Regenerate link</Pending></button>}
                      <button type="button" onClick={() => setAddOpen((o) => !o)} aria-expanded={addOpen} className="ds-btn ds-btn-line">Add by application number</button>
                    </div>
                    {addOpen && (
                      <div className="rl-ctrl-row" style={{ marginTop: 'var(--gap-card)' }}>
                        <input value={addRL} onChange={(e) => setAddRL(e.target.value)} placeholder="RL-2026-XXXX-XXXX" aria-label="Application number"
                          onKeyDown={(e) => e.key === 'Enter' && addApplicant()}
                          style={{ flex: 1, minWidth: 180, minHeight: 44, padding: '0 var(--s-3)', fontSize: 'var(--t-body)', borderRadius: 'var(--card-radius)', border: `1px solid ${C.ruleDark}`, background: C.paper, color: C.ink }} />
                        <button onClick={addApplicant} disabled={addLoading || !addRL.trim()} style={{ minHeight: 44, padding: '0 var(--gap-card)', background: (addLoading || !addRL.trim()) ? C.sand : C.inkFill, color: (addLoading || !addRL.trim()) ? C.paper : C.onInk, border: 'none', borderRadius: 'var(--btn-radius)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: (addLoading || !addRL.trim()) ? 'default' : 'pointer', fontFamily: 'inherit' }}><Pending busy={addLoading} label="Adding the applicant">Add</Pending></button>
                      </div>
                    )}
                  </div>
                  {/* FORM DATA (docs/form-data.md): once an applicant holds the listing, every value an agreement
                      to lease asks for, ready to copy. Absent until then. */}
                  {tenantHeld && (
                    <div data-form-data-row="" style={{ marginTop: 'var(--s-4)', paddingTop: 'var(--s-3)', borderTop: `1px solid ${C.rule}` }}>
                      <div style={{ fontSize: 'var(--t-eyebrow)', color: C.inkMute, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 'var(--s-2)' }}>Form data</div>
                      <div style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 'var(--lh-body)', marginBottom: 'var(--s-2)', textWrap: 'balance' }}>{noWidow('The accepted tenant, the premises, the term, the rent and deposits, the brokerages, each ready to copy.')}</div>
                      <button type="button" onClick={() => setFormDataOpen(true)} style={{ minHeight: 44, padding: '0 var(--gap-card)', background: 'transparent', color: C.ink, border: `1.5px solid ${C.ink}`, borderRadius: 'var(--btn-radius)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Form data</button>
                    </div>
                  )}
                  {/* Mark as leased (or Reopen): ink outlined, 44px, above Delete. */}
                  <div style={{ marginTop: 'var(--s-4)', paddingTop: 'var(--s-3)', borderTop: `1px solid ${C.rule}` }}>
                    {listingOpen(l) ? (
                      <button data-destructive="" type="button" onClick={() => { if (sample) { setSampleNote(SAMPLE_LINES.leased); return; } setRentedPick(active.length ? active[0].linkId : 'outside'); setRentedNotify(true); setRentedOpen(true); }} disabled={statusBusy}
                        style={{ minHeight: 44, padding: '0 var(--gap-card)', background: 'transparent', color: C.ink, border: `1.5px solid ${C.ink}`, borderRadius: 'var(--btn-radius)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Mark as leased</button>
                    ) : (
                      <button type="button" onClick={() => setStatus(LEGACY_LISTING_STATUS.ACTIVE)} disabled={statusBusy}
                        style={{ minHeight: 44, padding: '0 var(--gap-card)', background: 'transparent', color: C.ink, border: `1.5px solid ${C.ink}`, borderRadius: 'var(--btn-radius)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}><Pending busy={statusBusy} label="Reopening the listing">Reopen listing</Pending></button>
                    )}
                  </div>
                  {/* Archive (once db/025 has run), then Delete, last and alone, in the danger colour;
                      the confirm sheet below asks first. */}
                  <div style={{ marginTop: 'var(--s-4)', paddingTop: 'var(--s-3)', borderTop: `1px solid ${C.rule}`, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--s-2) var(--gap-card)' }}>
                    {archivable ? (
                      <button type="button" onClick={() => setArchived(!archived)} disabled={archiveBusy} data-listing-archive=""
                        style={{ minHeight: 44, padding: '0 var(--gap-card)', background: 'transparent', color: C.ink, border: `1.5px solid ${C.ink}`, borderRadius: 'var(--btn-radius)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}><Pending busy={archiveBusy} label={archived ? 'Restoring the listing' : 'Archiving the listing'}>{archived ? 'Restore listing' : 'Archive listing'}</Pending></button>
                    ) : null}
                    {sample ? <RemoveSample onRemoved={() => go(adapter.paths.home)} /> : <button data-destructive="" onClick={() => setDeleteOpen(true)} className="ds-btn ds-btn-line" style={{ color: C.danger, borderColor: C.danger }}>Delete listing</button>}
                  </div>
                </div>
              </div>
            </div>
          </section>
          </aside>
          </div>
          </Reveal>
        </div>}

        <ListingSetupModal open={editOpen} mode="edit" initial={listing} activeApplicants={active.length} realtorProvince={profile?.province || null} prefill={{ listing_brokerage_name: profile?.brokerage || null, listing_brokerage_address: profile?.brokerage_address || null, listing_brokerage_phone: profile?.phone || null }} onCancel={() => { setEditOpen(false); backFromEdit(); }} onSave={saveEdit} saving={saving} />
        <FormDataSheet open={formDataOpen} listingId={listing.id} onClose={() => setFormDataOpen(false)} />
        {/* Send: nothing goes to the landlord until Send to the landlord is pressed in this sheet. */}
        <SampleNote line={sampleNote} onClose={() => setSampleNote('')} />
        <SendReportSheet listing={sendOpen ? listing : null} applicants={applicants} profile={profile} onClose={() => setSendOpen(false)} onSent={onSent} onAddEmail={addEmailFromSend} onProfile={setProfile} />

        {referralsEnabled() && (
        <ReferModal open={!!referFor} listingId={listing.id} applicant={referFor} onClose={() => setReferFor(null)}
          onCreated={(ref) => { setReferrals((m) => ({ ...m, [referFor.linkId]: ref })); setReferFor(null); }} />
      )}
      {/* Set aside: an OHRC safe, screenable reason is REQUIRED. A chosen reason or a typed note is
          unsaved input: a tap on the dimmed page asks before dropping it. */}
      <Sheet open={!!setAsideFor} onClose={() => setSetAsideFor(null)} label="Set aside" panelClassName="rl-modal" maxWidth={460}
        dirty={!!setAsideCode || !!setAsideNote.trim()} discardTitle="Discard this reason?">
        {setAsideFor ? (
          <div style={{ padding: '4px var(--s-4) var(--s-4)' }}>
              <div data-sheet-drag="" style={{ fontSize: 'var(--t-eyebrow)', color: C.redText, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', marginBottom: 'var(--s-2)' }}>Set aside</div>
              <h3 data-sheet-drag="" style={{ fontSize: 'var(--t-d3)', fontWeight: 800, color: C.ink, letterSpacing: '-0.02em', marginBottom: 'var(--s-2)' }}>
                {setAsideFor.application?.full_name || 'Applicant'}
              </h3>
              <p style={{ fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 1.55, marginBottom: 'var(--s-4)' }}>
                Choose a screenable reason. They stay in the list (sorted to the bottom) with this reason recorded, your defensible paper trail. This is not a rejection.
              </p>
              <label style={{ display: 'block', fontSize: 'var(--t-eyebrow)', color: C.inkSoft, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', marginBottom: 'var(--s-1)' }}>Reason (required)</label>
              <select value={setAsideCode} onChange={(e) => setSetAsideCode(e.target.value)}
                style={{ width: '100%', padding: 'var(--s-3) var(--s-3)', fontSize: 'var(--t-body)', borderRadius: 'var(--card-radius)', border: `1px solid ${C.ruleDark}`, background: C.paper, color: C.ink, marginBottom: 'var(--s-3)' }}>
                <option value="">Select a reason…</option>
                {SET_ASIDE_REASONS.map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}
              </select>
              <label style={{ display: 'block', fontSize: 'var(--t-eyebrow)', color: C.inkSoft, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', marginBottom: 'var(--s-1)' }}>
                Note {setAsideCode === 'other_screenable' ? '(required)' : '(optional)'}
              </label>
              <textarea value={setAsideNote} onChange={(e) => setSetAsideNote(e.target.value)} rows={3}
                placeholder="e.g. rent share 55% against your 40% cap"
                style={{ width: '100%', padding: 'var(--s-3) var(--s-3)', fontSize: 'var(--t-body)', borderRadius: 'var(--card-radius)', border: `1px solid ${C.ruleDark}`, background: C.paper, color: C.ink, resize: 'vertical', fontFamily: 'inherit', marginBottom: 'var(--s-2)' }} />
              <p style={{ fontSize: 'var(--t-eyebrow)', color: C.inkMute, lineHeight: 1.5, marginBottom: 'var(--s-4)' }}>
                Use only screenable facts (income, references, tenancy, occupancy). Never protected grounds.
              </p>
              {/* The two actions share one width, one height and one gap (R2), as on the confirm sheet. */}
              <div style={{ display: 'flex', gap: 'var(--s-2)', flexWrap: 'wrap' }}>
                <button data-destructive="" onClick={confirmSetAside}
                  disabled={!setAsideCode || (setAsideCode === 'other_screenable' && !setAsideNote.trim())}
                  style={{ flex: '1 1 0', minWidth: 0, minHeight: 48, background: (!setAsideCode || (setAsideCode === 'other_screenable' && !setAsideNote.trim())) ? C.sand : C.redFill, color: (!setAsideCode || (setAsideCode === 'other_screenable' && !setAsideNote.trim())) ? C.paper : C.onRed, border: '1px solid transparent', borderRadius: 'var(--btn-radius)', padding: 'var(--s-3)', fontSize: 'var(--t-body-2)', fontWeight: 700, cursor: (!setAsideCode || (setAsideCode === 'other_screenable' && !setAsideNote.trim())) ? 'not-allowed' : 'pointer' }}>
                  Set aside
                </button>
                <button onClick={() => setSetAsideFor(null)}
                  style={{ flex: '1 1 0', minWidth: 0, minHeight: 48, background: 'transparent', color: C.inkSoft, border: `1px solid ${C.ruleDark}`, borderRadius: 'var(--btn-radius)', padding: 'var(--s-3)', fontSize: 'var(--t-body-2)', fontWeight: 600, cursor: 'pointer' }}>
                  Cancel
                </button>
              </div>
          </div>
        ) : null}
      </Sheet>
      </DashShell>
      </div>
      <DocumentViewer doc={viewer} onClose={() => setViewer(null)} />
      {/* A quick action that failed on the server: the screen already went back; this says so,
          wherever the realtor is on the page. Fixed to the screen, so drawn on the body, outside
          the page that slides and scales (components/FloatLayer.js). */}
      <FloatLayer><div role="status" aria-live="polite" className="lv-toast rl-glass rl-glass-ink" data-toast={toast ? '' : undefined}>{toast}</div></FloatLayer>
      <style jsx>{`
        @media (max-width: 344.98px) { :global(.lv-party-title) { --lv-title-ls: 0.03em; } }
        .lv-toast:empty { display: none; }
        .lv-toast { position: fixed; left: 50%; bottom: calc(16px + var(--safe-bottom)); translate: -50% 0; z-index: 900; max-width: min(520px, calc(100vw - 32px)); padding: 12px 16px; border-radius: ${R.card}px; color: ${C.instText}; font-size: var(--t-body-2); line-height: var(--lh-body); text-wrap: balance; }
        /* A toast floats over the page: the ink glass (components/ui.js), with its own lift. */
        .lv-toast.rl-glass { box-shadow: inset 0 1px 0 var(--glass-hi), 0 0 0 1px var(--glass-edge), ${SH.raised}; }
        /* The right column: under 1280 it comes under the applicants, one card after another. */
        :global(.lv-side) { display: flex; flex-direction: column; gap: var(--gap-section); margin-top: var(--gap-section); min-width: 0; }
        /* The Landlord card's PDF and text: two quiet buttons 8px under Send, side by side and as
           wide as each other at every width, 44px high, 8px apart, on a faint ink tone so each reads
           as a button, never as loose text (the Profile's logo actions,
           components/dashboard/ProfileEditorBody.js pe-acts). Under 345px, where the page's gutter
           and the card's padding step down to 12px (components/ui.js), the buttons' padding does
           too, so Download PDF stays inside its button's padding. */
        :global(.lv-ll-acts) { display: flex; gap: var(--s-2); margin-top: var(--s-2); }
        :global(.lv-ll-acts > .ds-btn.ds-btn-quiet) { flex: 1 1 0; min-width: 0; min-height: 44px; background: rgba(var(--c-ink-rgb), 0.05); }
        @media (max-width: 344.98px) { :global(.lv-ll-acts > .ds-btn.ds-btn-quiet) { padding: 0 var(--s-3); } }
        @media (hover: hover) {
          :global(.lv-ll-acts > .ds-btn.ds-btn-quiet:not(:disabled):hover) { background: rgba(var(--c-ink-rgb), 0.09); }
        }
        /* The reference card's first toggle row needs no hairline above it. */
        :global(.lv-ref > button:first-child) { margin-top: 0 !important; border-top: none !important; }
        /* 1280 and wider: the main area's whole width in two columns, the right one 380 to 420px and
           staying on screen under the shell's header (76px: the search bar and its padding) as the
           page scrolls; taller than the window, it scrolls in its place. */
        @media (min-width: 1280px) {
          :global(.ds .ds-main .ds-col.lv-page) { max-width: none !important; box-sizing: border-box !important; }
          :global(.lv-cols) { display: grid; grid-template-columns: minmax(0, 1fr) clamp(380px, 26vw, 420px); column-gap: var(--s-5); align-items: start; }
          /* The left column is at its narrowest from 1280 to about 1340: an open card's facts take
             two to a row only where each has 260px, so a long employer or landlord holds one line. */
          :global(.lv-cols) { --lv-fact-min: 260px; }
          :global(.lv-side) { position: sticky; top: calc(76px + var(--s-4)); gap: var(--s-4); margin: -4px -6px 0; padding: 4px 6px var(--s-4); max-height: calc(100vh - 76px - var(--s-4)); overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; }
        }
        /* The applicant card at 1440 and wider: one row across the column. The initials, then the
           name with the lines under it, then the Fit and the card's action at the right. */
        :global(.lv-av) { display: none; }
        @media (min-width: 1440px) {
          :global(.lv-head) { display: grid; grid-template-columns: 40px minmax(0, 1fr) auto; column-gap: var(--s-4); align-items: start; }
          :global(.lv-head > *) { grid-column: 2; }
          :global(.lv-head > .lv-av) { display: inline-flex; align-items: center; justify-content: center; grid-column: 1; grid-row: 1 / span 3; width: 40px; height: 40px; border-radius: 50%; background: ${C.paperDeep}; color: ${C.ink}; font-size: 13px; font-weight: 800; letter-spacing: 0.02em; }
          :global(.lv-head > .lv-fit-row) { grid-column: 3; grid-row: 1; margin-top: 0 !important; padding-left: 0 !important; }
          :global(.lv-head > .lv-act) { grid-column: 3; grid-row: 2 / span 3; justify-self: end; align-self: start; padding-left: 0 !important; }
          :global(.lv-head > button.lv-act) { width: auto !important; min-width: 200px; padding: 0 var(--gap-card) !important; }
        }
        .lv-fold { display: grid; grid-template-rows: 0fr; }
        .lv-fold.lv-fold-open { grid-template-rows: 1fr; }
        .lv-fold > div { overflow: hidden; min-height: 0; }
        @media (prefers-reduced-motion: no-preference) { .lv-fold { transition: grid-template-rows ${DURATION.base}ms ${CURVE.settle}; } }
        :global(.lv-pillars) { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--s-2) var(--s-3); }
        :global(.lv-pillar-value) { margin-top: var(--s-1); }
        @media (max-width: 640px) {
          :global(.lv-pillars) { grid-template-columns: minmax(0, 1fr); gap: var(--s-3); }
          :global(.lv-pillar) { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: baseline; column-gap: var(--s-3); }
          :global(.lv-pillar-value) { margin-top: 0; text-align: right; }
          :global(.lv-pillar > :nth-child(n + 3)) { grid-column: 1 / -1; }
        }
        @media (max-width: 344.98px) { :global(.lv-kit-link) { font-size: var(--t-body-2); } }
        /* Below 345px a fact's value is 13px, so a four word employer holds two words a line at 320;
           in the sandbox the applicant's name on the card is 14px, for its four word demo name. */
        @media (max-width: 344.98px) { :global(.lv-fact-value) { font-size: 13px !important; } :global(.lv-name-demo) { font-size: var(--t-body-2) !important; } }
        /* The review dot's column: 18px under the dot at the name, so every line of the card starts
           where the name does. Below 345px the dot sits in the card's padding instead, beside the
           name, and the card's lines start at its edge: the name and the lines under it have the row. */
        :global(:root) { --lv-indent: 18px; }
        @media (max-width: 344.98px) {
          :global(:root) { --lv-indent: 0px; }
          :global(.lv-name-row) { position: relative; }
          :global(.lv-dot) { position: absolute; left: calc(-1 * var(--card-pad) + 2px); top: calc(50% - 4px); }
        }
      `}</style>
    </>
  );
}
