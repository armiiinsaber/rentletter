// components/SiteFooter.js  The footer of every public page but the homepage, which keeps its own
// (pages/index.js): the FAQ, the compliance page, the terms and the privacy policy (LegalPage), the
// realtor's sign in and sign up (AuthShell), the tenant's (AccountPage), the pilot page and the
// apply page. Two short lists, the pages to read and how to reach us (the email and the phone as a
// tap to call link, both from lib/brand/contact.js), then the legal line: the year, the country and
// the notice, with a dot drawn in the gap between each two. Footer links, quiet like the
// homepage's: never bold, never underlined.
// Under 480px the lists sit side by side and the legal line's three facts each take a line of
// their own, so no line is left short; from 480px the facts share one line. Each link is a row 44px
// tall, a whole target of its own (tests/routes/tapsWebkit.test.mjs).
// company: the terms and the privacy policy name the company, 1001557180 Ontario Inc., in place of
// Rentletter.
import { C } from './theme';
import { CONTACT_EMAIL, CONTACT_MAILTO, PHONE } from '../lib/brand/contact';

const READ = [['FAQ', '/faq', 'faq'], ['Compliance', '/compliance', 'compliance'], ['Privacy', '/privacy', 'privacy'], ['Terms', '/terms', 'terms']];

export default function SiteFooter({ company = false }) {
  return (
    <footer className="sf" data-site-footer="" style={{ borderTop: `1px solid ${C.rule}`, background: C.card }}>
      <div className="sf-in">
        <div className="sf-cols">
          <nav aria-label="Company">
            <div className="sf-title" style={{ color: C.inkMute }}>Company</div>
            <ul className="sf-list">
              {READ.map(([label, href, key]) => <li key={key}><a href={href} data-footer-link={key} style={{ color: C.inkSoft }}>{label}</a></li>)}
            </ul>
          </nav>
          <div>
            <div className="sf-title" style={{ color: C.inkMute }}>Contact</div>
            <ul className="sf-list">
              <li><a href={CONTACT_MAILTO} data-footer-link="email" style={{ color: C.inkSoft }}>{CONTACT_EMAIL}</a></li>
              <li><a href={PHONE.href} data-footer-link="phone" style={{ color: C.inkSoft }}>{PHONE.display}</a></li>
            </ul>
          </div>
        </div>
        <div className="sf-legal" data-footer-legal="" style={{ borderTop: `1px solid ${C.rule}`, color: C.inkMute }}>
          <span>© {new Date().getFullYear()} {company ? '1001557180 Ontario Inc.' : 'Rentletter'}</span><span>Canada</span><span>Not legal advice</span>
        </div>
      </div>
      <style jsx>{`
        .sf { padding: clamp(32px, 5vw, 48px) clamp(20px, 4vw, 40px) calc(clamp(28px, 4vw, 40px) + env(safe-area-inset-bottom, 0px)); }
        .sf-in { max-width: 880px; margin: 0 auto; }
        .sf-cols { display: grid; grid-template-columns: repeat(2, max-content); column-gap: clamp(40px, 9vw, 96px); row-gap: 28px; }
        .sf-title { font-size: 11px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; margin-bottom: 2px; }
        .sf-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
        .sf-list a { display: flex; align-items: center; min-height: 44px; font-size: 13.5px; line-height: 1.3; text-decoration: none; white-space: nowrap; }
        .sf-legal { margin-top: clamp(24px, 4vw, 36px); padding-top: 20px; font-size: 12.5px; line-height: 1.5; display: flex; flex-direction: column; row-gap: 2px; }
        .sf-legal > span { position: relative; white-space: nowrap; }
        @media (min-width: 480px) {
          .sf-legal { flex-direction: row; flex-wrap: wrap; column-gap: 0.9em; overflow: hidden; }
          .sf-legal > span + span::before { content: '·'; position: absolute; left: -0.9em; width: 0.9em; text-align: center; }
        }
      `}</style>
    </footer>
  );
}
