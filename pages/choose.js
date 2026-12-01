// pages/choose.js  One login, two places. A person whose email has a realtor account and a
// tenant profile signs in once (pages/api/auth/sign-in.js) and picks here: the realtor's
// dashboard or the tenant's profile. The page shows only to a request that holds both sessions
// for the same login; any other request goes to the one place it can open, or to sign in.
import AccountPage from '../components/tenant/AccountPage';
import { noWidow } from '../components/tenant/ProfileFacts';
import { C } from '../components/theme';

export async function getServerSideProps(ctx) {
  ctx.res.setHeader('Cache-Control', 'no-store');
  let realtor = null; let tenant = null;
  try {
    const { getSupabaseServerClient, isSupabaseConfigured } = await import('../lib/supabase/server');
    const { realtorUser } = await import('../lib/realtorSession');
    if (isSupabaseConfigured()) realtor = await realtorUser(getSupabaseServerClient(ctx.req, ctx.res));
  } catch (e) { realtor = null; }
  try { const { sessionProfile } = await import('../lib/tenantProfileStore'); tenant = await sessionProfile(ctx.req); } catch (e) { tenant = null; }
  const same = realtor && tenant && tenant.authUserId === realtor.id;
  if (same) return { props: {} };
  if (realtor) return { redirect: { destination: '/dashboard', permanent: false } };
  if (tenant) return { redirect: { destination: '/my-application', permanent: false } };
  return { redirect: { destination: '/signin', permanent: false } };
}

export const CHOOSE_COPY = {
  title: 'Where to', eyebrow: 'Signed in', heading: 'Where would you like to go?', line: 'Your email has a realtor account and a tenant profile. Pick one, you can switch any time.',
  realtor: 'Realtor', realtorLine: 'Your listings and applicants', tenant: 'Tenant', tenantLine: 'Your rental profile',
};

export default function Choose() {
  return (
    <AccountPage title={CHOOSE_COPY.title} eyebrow={CHOOSE_COPY.eyebrow} heading={CHOOSE_COPY.heading} line={CHOOSE_COPY.line} right={null}>
      <div className="ch-grid" data-choose="">
        <a href="/dashboard" className="ch-pick" data-choose-realtor=""><span className="ch-name">{CHOOSE_COPY.realtor}</span><span className="ch-line">{noWidow(CHOOSE_COPY.realtorLine)}</span></a>
        <a href="/my-application" className="ch-pick" data-choose-tenant=""><span className="ch-name">{CHOOSE_COPY.tenant}</span><span className="ch-line">{noWidow(CHOOSE_COPY.tenantLine)}</span></a>
      </div>
      <style jsx global>{`
        .ch-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--gap-card); margin-top: var(--gap-card); }
        @media (min-width: 560px) { .ch-grid { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); } }
        .ch-pick { display: flex; flex-direction: column; gap: var(--gap-line); min-height: 88px; justify-content: center; padding: var(--card-pad); border: 1.5px solid ${C.ink}; border-radius: var(--card-radius); background: ${C.card}; color: ${C.ink}; text-decoration: none; }
        .ch-name { font-family: var(--f-display); font-size: var(--t-d3); font-weight: 600; line-height: var(--lh-display); }
        .ch-line { font-size: var(--t-body-2); line-height: var(--lh-body); color: ${C.inkSoft}; text-wrap: balance; }
      `}</style>
    </AccountPage>
  );
}
