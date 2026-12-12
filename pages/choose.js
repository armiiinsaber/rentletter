// pages/choose.js  The page that once asked a person with both a realtor account and a tenant
// profile which one to open. Nothing asks any more: the door a person signs in at decides
// (pages/api/auth/sign-in.js), and one button inside the app moves between the two
// (pages/api/auth/switch.js). An old link to this address draws nothing and goes on: to the
// dashboard with a realtor's session, to the tenant profile with a tenant's alone, and to the home
// page with neither.
export async function getServerSideProps(ctx) {
  ctx.res.setHeader('Cache-Control', 'no-store');
  let realtor = null; let tenant = null;
  try {
    const { getSupabaseServerClient, isSupabaseConfigured } = await import('../lib/supabase/server');
    const { realtorUser } = await import('../lib/realtorSession');
    if (isSupabaseConfigured()) realtor = await realtorUser(getSupabaseServerClient(ctx.req, ctx.res));
  } catch (e) { realtor = null; }
  try { const { sessionProfile } = await import('../lib/tenantProfileStore'); tenant = await sessionProfile(ctx.req); } catch (e) { tenant = null; }
  if (realtor) return { redirect: { destination: '/dashboard', permanent: false } };
  if (tenant) return { redirect: { destination: '/my-application', permanent: false } };
  return { redirect: { destination: '/', permanent: false } };
}

export default function Choose() { return null; }
