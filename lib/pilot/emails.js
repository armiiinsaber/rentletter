// lib/pilot/emails.js  The one email of a pilot link: to the founder office, when an account
// signs up through a link. It says who, which company's link and how many have taken it, and
// opens the Checks tab. Pure: returns { subject, html, text }.
import { emailLogoHtml } from '../brand/emailLogo.js';

const esc = (s) => String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const PILOT_FROM = 'Rentletter <hello@rentletter.ca>';

export function pilotSignupEmail({ realtorName, company, credits, days, taken, max, linksUrl }) {
  const who = realtorName || 'A realtor';
  const places = Number.isFinite(taken) && Number.isFinite(max) ? `${taken} of ${max} places on this link are taken.` : '';
  const grant = `${credits} credits, ${days} days.`;
  return {
    subject: `${who} signed up through the ${company} pilot link`,
    html: `<!DOCTYPE html><html><head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#faf8f3;font-family:-apple-system,'Inter',sans-serif;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#faf8f3;padding:48px 16px;"><tr><td align="center">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="540" style="max-width:540px;">
<tr><td style="padding-bottom:32px;">${emailLogoHtml()}</td></tr>
<tr><td style="padding-bottom:20px;"><p style="font-family:'Inter',sans-serif;font-size:11px;color:#d72027;font-weight:600;letter-spacing:0.1em;text-transform:uppercase;margin:0 0 12px;">Pilot links</p><h1 style="font-family:'Inter',sans-serif;font-size:28px;font-weight:800;color:#0f0f10;letter-spacing:-0.03em;line-height:1.15;margin:0;">${esc(who)} signed up through the ${esc(company)} link.</h1></td></tr>
<tr><td style="padding-bottom:28px;">
<p style="font-family:'Inter',sans-serif;font-size:15px;line-height:1.6;color:#3a3a3c;margin:0 0 18px;">Granted: ${esc(grant)} ${esc(places)}</p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="display:inline-table;margin:0 10px 10px 0;"><tr><td style="background:#0f0f10;"><a href="${linksUrl}" style="display:inline-block;padding:16px 26px;color:#faf8f3;font-family:'Inter',sans-serif;font-size:14px;font-weight:700;text-decoration:none;">Open pilot links &rarr;</a></td></tr></table>
</td></tr>
<tr><td style="padding-top:24px;border-top:1px solid #e3ddd0;"><p style="font-family:'Inter',sans-serif;font-size:12px;color:#86868b;line-height:1.55;margin:0;">Rentletter &middot; rentletter.ca</p></td></tr>
</table></td></tr></table></body></html>`,
    text: `${who} signed up through the ${company} pilot link.\n\nGranted: ${grant}${places ? ` ${places}` : ''}\n\nOpen pilot links: ${linksUrl}`,
  };
}
