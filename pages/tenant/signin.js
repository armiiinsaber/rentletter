// pages/tenant/signin.js  The tenant's sign in: email and password, Forgot password, and the
// emailed sign in link for a tenant who prefers it (components/tenant/TenantAuthForm.js). A
// signed in tenant goes straight to the profile. Before db/031-tenant-accounts.sql has run there
// are no accounts: the page sends the tenant to the profile's entry, which still offers the
// emailed link alone.
import AccountPage from '../../components/tenant/AccountPage';
import TenantAuthForm from '../../components/tenant/TenantAuthForm';

export async function getServerSideProps(ctx) {
  ctx.res.setHeader('Cache-Control', 'no-store');
  try {
    const { sessionProfile, accountsReady } = await import('../../lib/tenantProfileStore');
    if (await sessionProfile(ctx.req)) return { redirect: { destination: '/my-application', permanent: false } };
    if (!(await accountsReady())) return { redirect: { destination: '/my-application', permanent: false } };
  } catch (e) { return { redirect: { destination: '/my-application', permanent: false } }; }
  return { props: {} };
}

export const SIGNIN_COPY = { title: 'Tenant sign in', heading: 'Welcome back.', line: 'Sign in to open your rental profile and your applications.' };

export default function TenantSignIn() {
  return (
    <AccountPage title={SIGNIN_COPY.title} heading={SIGNIN_COPY.heading} line={SIGNIN_COPY.line}>
      <TenantAuthForm start="signin" signUpHref="/tenant/signup" />
    </AccountPage>
  );
}
