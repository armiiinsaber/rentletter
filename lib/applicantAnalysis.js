// lib/applicantAnalysis.js
// SERVER-ONLY shared helpers for the document intelligence routes.
// Authorizes that the signed-in realtor owns the listing (RLS read on `listings`) and the
// applicant link belongs to it, then loads the application body (owner_token + cover_letter
// stripped). Also: strict-JSON parsing and OHRC screenable-fact shaping. Never import on the
// client.
//
// This file is the SINGLE analysis engine shared by BOTH document paths — the realtor upload
// (/api/applicants/analyze-file, one file per request) and the tenant self-upload (/api/upload/analyze-file,
// one document per request) — so the persisted result is the same shape no matter who uploaded.
// PROCESS-AND-DISCARD: raw document bytes
// live ONLY in `runDocumentAnalysis`'s memory for the single Claude call and are nulled before
// it returns; nothing raw is ever written to disk, Storage, or logs.
import { clampCap } from './listingForm.js';
import Anthropic from '@anthropic-ai/sdk';
import { nameOnDocMatches, resolveNameMatch, authorityComparisons, crossReference } from './documentAuthority.js';
import { isCreditKind, shapeCreditDocument } from './creditShared.js';
import { referenceCount } from './referredCopy.js';

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

export const ALLOWED_DOC_MIME = ['image/jpeg', 'image/png', 'application/pdf'];
export const MAX_DOCS = 6;
export const MAX_TOTAL_BYTES = 25 * 1024 * 1024; // 25MB across all files (decoded)

// Authorize + load. Returns { listing, junction, application } or null if the realtor
// doesn't own the listing (RLS) or the link isn't on it. Selecting '*' tolerates the
// doc_verifications column being absent until the SQL is run.
export async function authorizeApplicant(serverClient, admin, listingId, linkId) {
  if (!listingId || !linkId) return null;
  const { data: listing } = await serverClient
    .from('listings').select('*').eq('id', listingId).maybeSingle();
  if (!listing) return null; // RLS: not the owner (or no such listing)
  const { data: junction } = await admin
    .from('listing_applicants')
    .select('*, application:applications(*)')
    .eq('id', linkId)
    .eq('listing_id', listingId)
    .maybeSingle();
  if (!junction) return null;
  const application = { ...(junction.application || {}) };
  delete application.owner_token;  // never expose to the realtor
  delete application.cover_letter; // not needed for analysis
  return { listing, junction, application };
}

// Compact, SCREENABLE-ONLY facts the AI may reason over. Deliberately excludes any
// field that could touch an OHRC protected ground (age, DOB, family status, etc.).
export function screenableFacts(application, listing) {
  const a = application || {};
  const l = listing || {};
  const coIncome = a.co_applicant?.annualIncome ?? a.co_applicant?.annual_income ?? null;
  return {
    statedName: a.full_name || null,
    statedAnnualIncome: a.annual_income ?? null,
    statedHouseholdIncome: coIncome != null ? (Number(a.annual_income) || 0) + Number(coIncome) : null,
    statedEmployer: a.employer || null,
    statedJobTitle: a.job_title || null,
    statedEmploymentTenureYears: a.years_at_job ?? null,
    statedCurrentRent: a.current_rent ?? null,
    rentToIncomePct: a.rent_to_income_ratio ?? null,
    yearsAtPreviousAddress: a.years_at_previous ?? null,
    referencesProvided: referenceCount(a), // null on a referred copy whose references were not shared: unknown, never 0
    hasPreviousLandlordReference: !!a.prev_landlord_name,
    unitMonthlyRent: l.monthly_rent ?? null,
    // The cap as Fit reads it: 25 to 50, never a stored value outside that (lib/listingForm.js).
    unitMaxRentToIncomePref: l.pref_rent_to_income_max_pct == null ? null : clampCap(l.pref_rent_to_income_max_pct),
  };
}

// ── Name-match safeguard ──────────────────────────────────────────────────────────────────────
// The per document matcher lives in lib/documentAuthority.js (nameOnDocMatches); the analysis
// uses resolveNameMatch there, which weighs each document by its authority on the name.
// Aggregate across all document names → 'match' | 'mismatch' | 'unclear'. Any clearly-different
// name → mismatch; else at least one confirmed match → match; else unclear.
export function computeNameMatch(applicantName, documentNames) {
  const names = (documentNames || []).filter((n) => typeof n === 'string' && n.trim());
  if (!String(applicantName || '').trim() || names.length === 0) return 'unclear';
  const results = names.map((n) => nameOnDocMatches(applicantName, n));
  if (results.some((r) => r === false)) return 'mismatch';
  if (results.some((r) => r === true)) return 'match';
  return 'unclear';
}

// Parse a strict JSON object from a model reply (tolerating stray fences/prose).
export function parseJsonObject(text) {
  let t = String(text || '').trim();
  t = t.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try { return JSON.parse(t.slice(start, end + 1)); } catch (e) { return null; }
}

// Defence-in-depth: detect obvious OHRC protected-ground language so a caller can
// refuse to persist anything that slipped past the prompt. (The prompt is the primary
// guard; this is a backstop, not a scrubber.)
const PROTECTED_PATTERNS = [
  /\b(race|racial|ethnic(?:ity)?|ancestry|skin colour|colored|nationality|national origin|place of origin|immigrant|citizenship)\b/i,
  /\b(religio(?:n|us)|creed|christian|muslim|jewish|hindu|sikh|buddhist|faith)\b/i,
  /\b(\d{2,3}\s*years?\s*old|elderly|young(?:er)?|middle-aged|retiree|age\b)\b/i,
  /\b(married|single|divorced|widow(?:ed)?|spouse|husband|wife|couple|boyfriend|girlfriend|partner)\b/i,
  /\b(pregnan|children|kids|child\b|family status|dependents|son|daughter|baby|infant)\b/i,
  /\b(disab(?:led|ility)|wheelchair|mental health|handicap|medical condition)\b/i,
  /\b(gender|male\b|female\b|transgender|sexual orientation|gay|lesbian|lgbt)\b/i,
  /\b(welfare|public assistance|social assistance|disability benefits|ODSP|Ontario Works)\b/i,
];
export function containsProtectedLanguage(text) {
  const s = String(text || '');
  return PROTECTED_PATTERNS.some((re) => re.test(s));
}

// ── Document analysis engine (shared by realtor-upload + tenant-upload) ───────────────────────
const DOC_ANALYSIS_SYSTEM_PROMPT = `You are a meticulous rental document reading assistant for a Canadian realtor. The realtor has uploaded one or more documents for a SINGLE rental applicant. Read EVERY document and return ONE organized, factual document report.

YOUR TASKS
(a) CATEGORIZE each document. The COMMON types — categorize into one of these whenever the document matches — are: "pay stub", "employment letter", "credit report", "bank statement", "government ID", "reference letter". These cover the large majority of uploads. (A "credit report" is a consumer/credit report from a bureau — Equifax, TransUnion, or Experian — showing a credit score and/or tradelines.)
- Do NOT limit yourself to that list. Read and understand EVERY document. If a document is a real supporting document of a different type (e.g. utility bill, tax document / T4, offer letter), categorize it accurately with a clear, specific label (e.g. "utility bill", "tax document (T4)") and extract its relevant screenable facts.
- If a document does NOT appear to be a relevant rental-screening document — blank, unreadable, unrelated, or clearly not about this applicant — set its documentType to "Other / Unrecognized", set "unrecognized": true, and briefly note in "notes" what it appears to be so the realtor knows it may not be a valid supporting document. Do NOT invent any facts from an unclear document.
- Always prefer the specific named category when it fits; use a clear custom label otherwise; only fall back to "Other / Unrecognized" when it genuinely isn't a recognizable supporting document. Set "unrecognized": true ONLY in that fallback case; otherwise false.
(b) EXTRACT only SCREENABLE, FACTUAL fields that are PRINTED on each document. You extract; the software computes and compares. For a PAY DOCUMENT (pay stub, pay statement, earnings statement) copy exactly what is printed: the employer, the employee name as printed, the pay period start date, the pay period end date, the pay date, the GROSS pay for that period, the TOTAL deductions for that period only if a total is printed (deductionsForPeriod), the NET pay for that period (netForPeriod), the year to date GROSS only if printed (ytdGross), the regular hourly rate if printed, the hours for the period if printed, and the pay frequency ONLY if the document prints it. Never add up line items to make a total; a total that is not printed is null. Do NOT annualize. Do NOT compute a monthly or yearly figure. Do NOT multiply, average, or choose between stubs. Do NOT guess a frequency from the dates; leave payFrequency null unless the word is printed. Any field you cannot read off the page is null, never estimated. For an EMPLOYMENT LETTER or OFFER LETTER copy the employer, the employee name, the job title, the employment type (full-time/part-time/contract), the employment start date as printed (startDate), and the annual salary only if a yearly figure is literally printed (annualSalaryPrinted); otherwise null. For a T4 or NOTICE OF ASSESSMENT copy the employer and the total employment income printed for the year (annualSalaryPrinted). For a BANK STATEMENT copy the account holder name, the statement end date (documentDate) and the closing balance as printed (closingBalance), nothing else: no transactions, no payees, no account numbers. For a GOVERNMENT ID copy the name only.
- For a CREDIT REPORT (the applicant's own report from Equifax, TransUnion, Borrowell, Credit Karma or a bank's app) read exactly this and nothing more: the provider (into provider), the report date as printed (reportDate), the name as printed (applicantName), the credit SCORE as a number (creditScore) and the scale it is on as printed, for example "300 to 900" (scoreScale), the number of open accounts (openAccounts), the number of accounts in collections (collections), whether a bankruptcy or consumer proposal is listed (bankruptcyOrProposal, true or false), every late payment in the last 24 months as a list of months "YYYY-MM" (latePayments, an empty list when none), and the current address as printed (currentAddress; the software only checks it against the application and never keeps it). Read NOTHING else from a credit report: no account numbers, no balances, no limits, no inquiries, no employer history, no previous addresses, no notes. The software never scores a credit report.
- Capture nothing beyond these screenable facts.
(c) Do NOT cross reference the documents against each other and do NOT compare them to the application. The software decides which document is the authority on each fact, annualizes every pay document, and compares employer, title, start date and income itself. Return no comparisons.
(d) Give a brief, neutral overall summary of what the documents are and a confidence level for how legible they were. The summary never weighs income against the application and never describes credit report contents at all.

OHRC COMPLIANCE — ABSOLUTE, NON-NEGOTIABLE
- NEVER extract, infer, transcribe, or comment on any Ontario Human Rights Code protected ground: age, date of birth, race, colour, ancestry, place of origin, citizenship, ethnic origin, creed/religion, sex/gender, sexual orientation, gender identity, marital status, family status (children/dependants/pregnancy), disability, or receipt of public assistance.
- A government ID may show a birth date, photo, sex, or address. IGNORE all of it except the NAME (for identity cross-reference only). Do NOT output age, DOB, sex, photo description, or any physical/personal characteristic. If you catch yourself about to write any protected attribute, omit it.
- Speak only to money, employment, dates, references, and document consistency.

CONSISTENCY / HONESTY
- Report only what is actually legible. If a field is unreadable or absent, use null and note it. Do NOT invent numbers. Frame discrepancies factually and calmly (state the two values), never as an accusation.

OUTPUT — STRICT JSON ONLY. First character "{", last "}". No prose, no markdown, no code fences.
{
  "documents": [
    { "filename": "<the provided filename>", "documentType": "<pay stub | employment letter | credit report | bank statement | government ID | reference letter | tax document (T4) | notice of assessment | a clear specific custom label | Other / Unrecognized>", "unrecognized": <true if it is not a recognizable supporting document, else false>, "extracted": { "applicantName": <string|null, the name exactly as printed>, "employer": <string|null>, "employmentType": <string|null>, "jobTitle": <string|null>, "startDate": <string|null, employment or offer letter only, the start date as printed>, "periodStart": <string|null, the pay period start as printed>, "periodEnd": <string|null>, "payDate": <string|null>, "grossForPeriod": <number|null, the gross pay for that period only>, "deductionsForPeriod": <number|null, the printed total deductions for that period>, "netForPeriod": <number|null, the printed net pay for that period>, "ytdGross": <number|null, the printed year to date gross>, "regularRate": <number|null, hourly rate if printed>, "hours": <number|null, hours for the period if printed>, "payFrequency": <string|null, only if the word is printed>, "annualSalaryPrinted": <number|null, a letter's printed yearly salary, or a T4 / notice of assessment total employment income>, "documentDate": <string|null>, "closingBalance": <number|null, bank statement only>, "provider": <string|null, credit report only: Equifax, TransUnion, Borrowell, Credit Karma, the bank's name>, "reportDate": <string|null, credit report only>, "creditScore": <number|null, credit report only>, "scoreScale": <string|null, credit report only, as printed, e.g. "300 to 900">, "openAccounts": <number|null, credit report only>, "collections": <number|null, credit report only>, "bankruptcyOrProposal": <boolean|null, credit report only>, "latePayments": <["YYYY-MM"]|null, credit report only, the last 24 months>, "currentAddress": <string|null, credit report only> }, "notes": "<short factual note; for Other / Unrecognized say what it appears to be; for a credit report, an empty string>" }
  ],
  "overallSummary": "<one or two neutral sentences>",
  "confidence": "high" | "medium" | "low"
}
Output the JSON now.`;

// Runs the ONE multi-document Claude vision analysis for a single applicant and returns the
// structured `run` (the exact object shape persisted into listing_applicants.doc_verifications).
// `files` are base64 { name, type, data } already validated to ALLOWED_DOC_MIME by the caller.
// PROCESS-AND-DISCARD: the raw bytes are used only for this single call and nulled in `finally`.
// Throws Error with a `.code` ('config' | 'ai_error' | 'unreadable') on failure — the caller
// decides how to surface it. Callers must never log or persist anything but the returned run.
export async function runDocumentAnalysis({ files, application, listing }) {
  if (!process.env.ANTHROPIC_API_KEY) { const e = new Error('AI service not configured.'); e.code = 'config'; throw e; }
  const list = Array.isArray(files) ? files : [];
  const facts = screenableFacts(application, listing);
  const hasPdf = list.some((f) => String(f.type).toLowerCase() === 'application/pdf');

  // Build ONE multimodal message: each document as an image/document block (labelled with its
  // filename) followed by the stated-values + instruction text. `content` holds raw bytes only
  // transiently, in memory, for this single call.
  const content = [];
  list.forEach((f, i) => {
    const mime = String(f.type).toLowerCase();
    const filename = String(f.name || `document-${i + 1}`).slice(0, 120);
    content.push({ type: 'text', text: `DOCUMENT ${i + 1} · filename: "${filename}"` });
    if (mime === 'application/pdf') {
      content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: String(f.data) } });
    } else {
      content.push({ type: 'image', source: { type: 'base64', media_type: mime, data: String(f.data) } });
    }
  });
  // The application's stated values never reach the model: every comparison is made in code
  // (lib/documentAuthority.js), so the model has nothing to agree with.
  content.push({ type: 'text', text: `Read ALL ${list.length} document(s) and return the STRICT JSON report now.` });

  let parsed;
  let aiErr = null;
  try {
    const message = await anthropic.messages.create(
      {
        model: 'claude-sonnet-4-6',
        max_tokens: 3000,
        // Prompt caching on the static system block (volatile data stays in the user turn).
        // Note: Sonnet 4.6 only caches prefixes ≥2048 tokens; this prompt (~1.5k) is below
        // that today, so the marker is a free no-op that becomes live if the prompt grows.
        system: [{ type: 'text', text: DOC_ANALYSIS_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content }],
      },
      hasPdf ? { headers: { 'anthropic-beta': 'pdfs-2024-09-25' } } : undefined,
    );
    const raw = message.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    parsed = parseJsonObject(raw);
  } catch (e) {
    // Log ONLY the error message — never the file bytes or document contents.
    console.error('[doc-analysis] anthropic error:', e?.message || e);
    aiErr = e;
  } finally {
    // PROCESS-AND-DISCARD: drop all references to the raw bytes immediately.
    for (const f of list) { if (f) f.data = null; }
    content.length = 0;
  }
  if (aiErr) { const e = new Error('Could not read those documents.'); e.code = 'ai_error'; throw e; }
  if (!parsed || !Array.isArray(parsed.documents)) { const e = new Error('The analysis came back unreadable.'); e.code = 'unreadable'; throw e; }

  // A credit report keeps exactly CREDIT_FIELDS (lib/creditShared.js): the address on it is checked
  // against the application here and dropped, and anything else the model returned never leaves
  // this function.
  const statedAddress = application ? (application.prev_address || null) : null;
  const documents = parsed.documents.slice(0, MAX_DOCS).map((d) => (isCreditKind(d) ? shapeCreditDocument(d, { statedAddress }) : d));

  // NAME-MATCH SAFEGUARD: do the names printed on the documents belong to THIS applicant? Each
  // document weighs by its authority on the name (lib/documentAuthority.js): matching ID is not
  // undone by a bank statement in another name; a clearly different person is still flagged.
  const applicantName = application?.full_name || '';
  const documentNames = documents
    .filter((d) => d && d.unrecognized !== true)
    .map((d) => (d.extracted && d.extracted.applicantName) || null)
    .filter((n) => typeof n === 'string' && n.trim());
  const nameMatch = resolveNameMatch(applicantName, documents); // 'match' | 'mismatch' | 'unclear'

  // EVERY COMPARISON IS CODE: the strongest document speaks for each fact, income is annualized
  // across every stub and weighed against the letter, and a credit report's employer line is
  // shown as historical, never compared. Anything the model returned under comparisons or
  // crossReference is ignored.
  const comparisons = authorityComparisons(documents, facts);

  return {
    analyzedAt: new Date().toISOString(),
    documentCount: list.length,
    documents,
    crossReference: crossReference(documents),
    comparisons,
    overallSummary: typeof parsed.overallSummary === 'string' ? parsed.overallSummary.slice(0, 1200) : '',
    confidence: ['high', 'medium', 'low'].includes(parsed.confidence) ? parsed.confidence : 'medium',
    nameMatch,
    documentNames,
    applicantName,
  };
}
