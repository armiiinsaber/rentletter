// pages/pilot/[code].js  A pilot link, /pilot/<company slug>-<four characters>. PUBLIC, paper.
// Server side: the link is looked up directly (lib/pilot/links.js, no HTTP hop). A link that
// still takes sign ups shows the company, one line about the pilot and one button, and its code
// is kept in an HttpOnly cookie (30 days) so it survives the sign up round trip; the button
// carries it to the sign up page as well. An unknown code, a link switched off and a full link
// read the same: one plain line, and the normal sign up. Where db/039-pilot-onboarding.sql has
// not run there is no such page. Under the page, the footer of every public page
// (components/SiteFooter.js), outside main, so main still holds the one action.
import Head from 'next/head';
import { C } from '../../components/theme';
import { GlobalStyle, Wordmark } from '../../components/ui';
import SiteFooter from '../../components/SiteFooter';
import { getSupabaseAdminClient } from '../../lib/supabase/admin';
import { linkForPage } from '../../lib/pilot/links';
import { setPilotCookie } from '../../lib/pilot/redeem';
import { logServerError } from '../../lib/serverLog';

export async function getServerSideProps({ params, res }) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  let link = { state: 'inactive' };
  if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
    try { link = await linkForPage(getSupabaseAdminClient(), params && params.code); }
    catch (e) { logServerError('[pilot page]', e, {}); link = { state: 'inactive' }; }
  }
  if (link.state === 'absent') return { notFound: true };
  if (link.state !== 'active') return { props: { active: false } };
  setPilotCookie(res, link.code);
  return { props: { active: true, code: link.code, company: link.company, credits: link.credits, days: link.days } };
}

// One plain line: what the pilot is, from the link's own numbers.
export const pilotLine = (credits, days) => `${credits} Rentletter ${credits === 1 ? 'check' : 'checks'} to use over ${days} ${days === 1 ? 'day' : 'days'}.`;

const BUTTON = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minHeight: 52, padding: '0 var(--gap-card)', borderRadius: 'var(--btn-radius)', fontSize: 16, fontWeight: 700, textDecoration: 'none', width: '100%', maxWidth: 320 };

export default function PilotLink({ active, code, company, credits, days }) {
  return (
    <>
      <Head><title>{active ? `${company} pilot` : 'Pilot link'}</title><meta name="robots" content="noindex, nofollow" /><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" /></Head>
      <GlobalStyle />
      <main data-pilot-page={active ? 'active' : 'inactive'} style={{ minHeight: '100dvh', background: C.paper, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 'max(24px, env(safe-area-inset-top)) 24px max(32px, env(safe-area-inset-bottom))', textAlign: 'center' }}>
        <div style={{ marginBottom: 'clamp(28px, 6vh, 48px)' }}><a href="/" className="rl-mark" aria-label="Rentletter home"><Wordmark size="auth" /></a></div>
        <div style={{ maxWidth: 520, width: '100%' }}>
          <span aria-hidden="true" style={{ display: 'block', width: 26, height: 3, background: C.red, borderRadius: 1, margin: '0 auto 18px' }} />
          {active ? (
            <>
              <h1 className="rl-serif" data-pilot-company="" style={{ fontSize: 'clamp(28px, 6vw, 40px)', color: C.ink, letterSpacing: '-0.025em', lineHeight: 1.08, marginBottom: 14, textWrap: 'balance', overflowWrap: 'anywhere' }}>{company}</h1>
              <p data-pilot-line="" style={{ fontSize: 16.5, color: C.inkSoft, lineHeight: 1.55, marginBottom: 26, textWrap: 'balance' }}>{pilotLine(credits, days)}</p>
              <a href={`/signup?pilot=${encodeURIComponent(code)}`} data-pilot-start="" style={{ ...BUTTON, background: C.redFill, color: C.onRed }}>Start your pilot</a>
            </>
          ) : (
            <>
              <h1 className="rl-serif" style={{ fontSize: 'clamp(26px, 5.5vw, 36px)', color: C.ink, letterSpacing: '-0.025em', lineHeight: 1.08, marginBottom: 14, textWrap: 'balance' }}>This pilot link is no longer active.</h1>
              <p data-pilot-line="" style={{ fontSize: 16, color: C.inkSoft, lineHeight: 1.55, marginBottom: 26, textWrap: 'balance' }}>You can still create an account the usual way.</p>
              <a href="/signup" data-pilot-signup="" style={{ ...BUTTON, background: C.inkFill, color: C.onInk }}>Create your account</a>
            </>
          )}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
