// components/tenant/AccountPage.js
// The frame of the tenant's account pages (sign in, create account, forgot password, the new
// password, and the choice between the realtor's dashboard and the tenant's profile): the
// tenant's top bar, one card on the tenant's paper, the eyebrow, the heading and one line. The
// same frame as the entry of the tenant profile (pages/my-application.js). Under it, the footer of
// every public page (components/SiteFooter.js): the policies, the email and the phone.
import Head from 'next/head';
import { GlobalStyle } from '../ui';
import TenantBar from './TenantBar';
import { ProfileStyles, Eyebrow, noWidow } from './ProfileFacts';
import SiteFooter from '../SiteFooter';

export default function AccountPage({ title, eyebrow = 'Tenant account', heading, line = null, children, after = null, right = <a href="/" className="mp-link">Home</a> }) {
  return (
    <>
      <Head><title>{`${title} · Rentletter`}</title><meta name="robots" content="noindex" /></Head>
      <GlobalStyle /><ProfileStyles />
      <div className="mp-page">
        <TenantBar>{right}</TenantBar>
        <div className="mp-wrap mp-sections">
          <div className="mp-stack">
            <div className="rl-card mp-card" data-account-card="">
              <Eyebrow>{eyebrow}</Eyebrow>
              <h1 className="mp-h1" style={{ marginTop: 'var(--gap-line)' }}>{noWidow(heading)}</h1>
              {line && <p className="mp-p" style={{ marginTop: 'var(--gap-line)' }}>{noWidow(line)}</p>}
              {children}
            </div>
            {after}
          </div>
        </div>
      </div>
      <SiteFooter />
    </>
  );
}
