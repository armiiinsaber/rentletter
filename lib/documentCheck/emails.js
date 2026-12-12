// lib/documentCheck/emails.js  The one email of the edit check: the realtor asked the tenant for
// a fresh download of their credit report (pages/api/documents/ask-fresh.js). Plain, and without
// a word about why: it says what to do and where, never what was found in the last file. The
// paper, ink and red table template the other emails use (lib/verification/emails.js).
// Pure: returns { subject, html, text }.
import { emailLogoHtml } from '../brand/emailLogo.js';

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

export const FRESH_FROM = 'Rentletter <hello@rentletter.ca>';
// The sentences, kept here so the test of the words reads them (tests/documentCheckWords.test.mjs).
export const FRESH_COPY = Object.freeze({
  title: 'A new copy of your credit report, please.',
  ask: (who, where) => `${who} would like a new copy of your credit report for your rental application${where}.`,
  how: 'Sign in to the credit bureau you use, Equifax or TransUnion, and download your report from their site. Upload that file just as it comes, without opening it and saving it again.',
  set: 'The new upload takes the place of the last one, so add your other documents with it.',
  button: 'Upload my documents',
  small: 'This link is private to you and expires in 7 days.',
});

export function freshDownloadEmail({ realtorName, listingName, uploadUrl }) {
  const who = realtorName || 'The realtor';
  const where = listingName ? ` for ${listingName}` : '';
  return {
    subject: `${who} asked for a new copy of your credit report`,
    html: SHELL(`${H('Your application', FRESH_COPY.title)}
${BODY(`${P(esc(FRESH_COPY.ask(who, where)))}
${P(FRESH_COPY.how)}
${P(FRESH_COPY.set)}
${BTN(uploadUrl, `${FRESH_COPY.button} &rarr;`)}
${SMALL(FRESH_COPY.small)}`)}`),
    text: `${FRESH_COPY.ask(who, where)}\n\n${FRESH_COPY.how}\n\n${FRESH_COPY.set}\n\n${FRESH_COPY.button}: ${uploadUrl}\n\n${FRESH_COPY.small}`,
  };
}
