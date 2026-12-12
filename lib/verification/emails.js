// lib/verification/emails.js  HTML and text for the emails of a Rentletter check (the paper, ink
// and red table template the other emails use, lib/circleEmails.js):
//   consentAskEmail      to the tenant: the realtor asked, here is the box, ticking is optional
//   checkRequestedEmail  to the founder office: a new request is in the queue
//   checkDoneEmail, checkIncompleteEmail, checkWithdrawnEmail   to the realtor
// None carries an answer, a phone number or an amount: each says what happened and opens the
// screen that holds the rest. Pure: each returns { subject, html, text }.
import { emailLogoHtml } from '../brand/emailLogo.js';
import { CONSENT_TEXT } from './consent.js';

const esc = (s) => String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const SHELL = (inner) => `<!DOCTYPE html><html><head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#faf8f3;font-family:-apple-system,'Inter',sans-serif;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#faf8f3;padding:48px 16px;"><tr><td align="center">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="540" style="max-width:540px;">
<tr><td style="padding-bottom:32px;">${emailLogoHtml()}</td></tr>
${inner}
<tr><td style="padding-top:24px;border-top:1px solid #e3ddd0;"><p style="font-family:'Inter',sans-serif;font-size:12px;color:#86868b;line-height:1.55;margin:0;">Rentletter &middot; rentletter.ca</p></td></tr>
</table></td></tr></table></body></html>`;
const H = (eyebrow, title) => `<tr><td style="padding-bottom:20px;"><p style="font-family:'Inter',sans-serif;font-size:11px;color:#d72027;font-weight:600;letter-spacing:0.1em;text-transform:uppercase;margin:0 0 12px;">${eyebrow}</p><h1 style="font-family:'Inter',sans-serif;font-size:28px;font-weight:800;color:#0f0f10;letter-spacing:-0.03em;line-height:1.15;margin:0;">${title}</h1></td></tr>`;
const P = (html) => `<p style="font-family:'Inter',sans-serif;font-size:15px;line-height:1.6;color:#3a3a3c;margin:0 0 18px;">${html}</p>`;
const BTN = (href, label) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="display:inline-table;margin:0 10px 10px 0;"><tr><td style="background:#0f0f10;"><a href="${href}" style="display:inline-block;padding:16px 26px;color:#faf8f3;font-family:'Inter',sans-serif;font-size:14px;font-weight:700;text-decoration:none;">${label}</a></td></tr></table>`;
const SMALL = (html) => `<p style="font-family:'Inter',sans-serif;font-size:12px;color:#86868b;margin:8px 0 0;line-height:1.55;">${html}</p>`;
const BODY = (inner) => `<tr><td style="padding-bottom:28px;">\n${inner}\n</td></tr>`;

export const VERIFICATION_FROM = 'Rentletter <hello@rentletter.ca>';

// To the tenant. The link opens their own application page, where the box is; opening it
// changes nothing.
export function consentAskEmail({ realtorName, listingName, applicationUrl }) {
  const who = realtorName || 'The realtor';
  const where = listingName ? ` for ${listingName}` : '';
  return {
    subject: `${who} asked for a Rentletter check`,
    html: SHELL(`${H('Your application', `${esc(who)} asked for a Rentletter check.`)}
${BODY(`${P(`${esc(who)} would like Rentletter to confirm the facts in your application${esc(where)}. We only do that with your consent.`)}
${P(`<strong style="color:#0f0f10;">What you would agree to:</strong> ${esc(CONSENT_TEXT)}`)}
${BTN(applicationUrl, 'Open my application &rarr;')}
${SMALL('Ticking the box is your choice. Your application stays as it is either way, and nothing changes until you tick it.')}`)}`),
    text: `${who} would like Rentletter to confirm the facts in your application${where}. We only do that with your consent.\n\nWhat you would agree to: ${CONSENT_TEXT}\n\nOpen my application: ${applicationUrl}\n\nTicking the box is your choice. Your application stays as it is either way, and nothing changes until you tick it.`,
  };
}

// To the founder office.
export function checkRequestedEmail({ realtorName, applicantName, listingName, queueUrl }) {
  const where = listingName ? `, ${listingName}` : '';
  return {
    subject: `New Rentletter check: ${applicantName || 'an applicant'}`,
    html: SHELL(`${H('Checks', 'A new check is in the queue.')}
${BODY(`${P(`<strong style="color:#0f0f10;">${esc(realtorName || 'A realtor')}</strong> asked for a check on ${esc(applicantName || 'an applicant')}${esc(where)}.`)}
${BTN(queueUrl, 'Open Checks &rarr;')}`)}`),
    text: `${realtorName || 'A realtor'} asked for a check on ${applicantName || 'an applicant'}${where}.\n\nOpen Checks: ${queueUrl}`,
  };
}

const forWhom = (applicantName, listingName) => `${applicantName || 'your applicant'}${listingName ? `, ${listingName}` : ''}`;

// To the realtor: the check is done.
export function checkDoneEmail({ applicantName, listingName, listingUrl }) {
  return {
    subject: `Rentletter check done: ${applicantName || 'your applicant'}`,
    html: SHELL(`${H('Rentletter check', 'The check is done.')}
${BODY(`${P(`Rentletter finished the check on <strong style="color:#0f0f10;">${esc(forWhom(applicantName, listingName))}</strong>. Every answer, where each phone number came from and the calls we made are on the applicant.`)}
${BTN(listingUrl, 'Open the applicant &rarr;')}`)}`),
    text: `Rentletter finished the check on ${forWhom(applicantName, listingName)}. Every answer, where each phone number came from and the calls we made are on the applicant.\n\nOpen the applicant: ${listingUrl}`,
  };
}

// To the realtor: the check could not complete, why in one line, and the credit is back.
export function checkIncompleteEmail({ applicantName, listingName, reason, listingUrl }) {
  const why = String(reason || '').replace(/[.\s]+$/, '');
  return {
    subject: `Rentletter check could not complete: ${applicantName || 'your applicant'}`,
    html: SHELL(`${H('Rentletter check', 'The check could not complete.')}
${BODY(`${P(`Rentletter could not complete the check on <strong style="color:#0f0f10;">${esc(forWhom(applicantName, listingName))}</strong>${why ? `: ${esc(why)}` : ''}.`)}
${P('Your credit was returned.')}
${BTN(listingUrl, 'Open the applicant &rarr;')}`)}`),
    text: `Rentletter could not complete the check on ${forWhom(applicantName, listingName)}${why ? `: ${why}` : ''}.\n\nYour credit was returned.\n\nOpen the applicant: ${listingUrl}`,
  };
}

// To the realtor: the tenant withdrew consent, the check stopped, and the credit is back.
export function checkWithdrawnEmail({ applicantName, listingName, listingUrl }) {
  return {
    subject: `${applicantName || 'Your applicant'} withdrew consent for the Rentletter check`,
    html: SHELL(`${H('Rentletter check', 'The tenant withdrew consent.')}
${BODY(`${P(`<strong style="color:#0f0f10;">${esc(applicantName || 'Your applicant')}</strong> withdrew consent, so Rentletter stopped the check${listingName ? ` for ${esc(listingName)}` : ''}. Nothing was confirmed.`)}
${P('Your credit was returned.')}
${BTN(listingUrl, 'Open the applicant &rarr;')}`)}`),
    text: `${applicantName || 'Your applicant'} withdrew consent, so Rentletter stopped the check${listingName ? ` for ${listingName}` : ''}. Nothing was confirmed.\n\nYour credit was returned.\n\nOpen the applicant: ${listingUrl}`,
  };
}
