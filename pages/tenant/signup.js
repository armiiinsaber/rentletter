// pages/tenant/signup.js  Create a tenant account: first name, last name, email and a password,
// nothing else (components/tenant/TenantAuthForm.js). The account is made, the tenant is signed
// in and lands on the profile, which can be built at once; the confirmation email is on its way.
// Before db/031-tenant-accounts.sql has run there are no accounts: the page sends the tenant to
// the profile's entry.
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

export const SIGNUP_COPY = { title: 'Create your tenant account', heading: 'Create your tenant account.', line: 'It takes a minute. Then build your rental profile once and apply with it wherever you rent next.' };

export default function TenantSignUp() {
  return (
    <AccountPage title={SIGNUP_COPY.title} heading={SIGNUP_COPY.heading} line={SIGNUP_COPY.line}>
      <TenantAuthForm start="signup" signInHref="/tenant/signin" />
    </AccountPage>
  );
}
