// /pages/faq.js
// FAQ — current model: realtors first, plus solo landlords and property
// managers. Grouped by audience. Smooth accordion animation. It ends on Contact (#contact): the
// email and the business phone as real buttons and the hours, all from lib/brand/contact.js, then
// the footer of every public page (components/SiteFooter.js).

import Head from 'next/head';
import Link from 'next/link';
import { useState } from 'react';
import { C, R } from '../components/theme';
import { GlobalStyle, Wordmark, ScrollHeader, Icon } from '../components/ui';
import AppHead from '../components/AppHead';
import { noWidow } from '../lib/typeset';
import SiteFooter from '../components/SiteFooter';
import { CONTACT_EMAIL, CONTACT_MAILTO, CONTACT_HOURS, PHONE } from '../lib/brand/contact';

// The first question is the homepage's too (pages/index.js FEW_RENTALS).
const FAQS = [
  {
    category: 'For realtors',
    q: 'I don’t do many rentals.',
    a: 'Then you pay nothing until a rental lands. When one does, it takes minutes instead of days.',
  },
  // ─── GENERAL ─────────────────────────────────────
  {
    category: 'General',
    q: 'What is Rentletter?',
    a: 'Rentletter is a tenant screening dashboard for Canadian realtors, landlords, and property managers. You create a listing, share one application link, and standardized applications land in your dashboard. From there you compare candidates, shortlist your top picks, document each decision, and send a co branded shortlist to your landlord client. Built in Toronto.',
  },
  {
    category: 'General',
    q: 'Does it run credit or background checks?',
    a: "Rentletter reads each applicant's documents, matches them against what the applicant wrote, and records the checks you make yourself, such as a call to the employer. Full background checks are being added to the product. Until then, run credit checks through the service you already use.",
  },
  {
    category: 'General',
    q: 'Who is behind Rentletter?',
    a: 'Rentletter is an independent product built in Toronto. For anything this page does not cover, email info@rentletter.ca, the Rentletter team responds within one business day.',
  },

  // ─── FOR REALTORS ────────────────────────────────
  {
    category: 'For realtors',
    q: 'How much does it cost?',
    a: 'Free to join. You pay only when a rental lands.',
  },
  {
    category: 'For realtors',
    q: 'How does it actually work?',
    a: 'Create a listing, then share its application link with prospective tenants by text or email. Each applicant fills the same standardized form, so everything arrives in one comparable format. You shortlist, add notes, and send a polished report, with your name and brokerage on it, to your landlord client.',
  },
  {
    category: 'For realtors',
    q: 'What does my landlord client see?',
    a: 'A private report page with your branding: the unit, the applicants ranked against your landlord’s stated criteria with a Fit number and one fact sentence each, and two answers per applicant, meet them or not for me. Their answers show on your dashboard the moment they tap. No login, no account.',
  },
  {
    category: 'For realtors',
    q: 'Does it work on my phone?',
    a: 'Yes. Sign in once with your email and your listings, applicants, confirmations and unit details are the same on laptop and phone.',
  },

  // ─── FOR LANDLORDS WITHOUT A REALTOR ─────────────
  {
    category: 'For landlords renting it yourself',
    q: 'I don’t use a realtor. Can I still use Rentletter?',
    a: 'Yes. If you are renting your own unit and want to handle it yourself, and keep the commission, Rentletter gives you the same dashboard realtors use. Post one link, collect standardized applications, compare candidates side by side, and pick with confidence.',
  },
  {
    category: 'For landlords renting it yourself',
    q: 'Why not just take applications by email?',
    a: 'Email gets you ten different formats, missing details, and no easy way to compare. Rentletter sends every applicant through the same form, so you see the same facts for everyone, in one place, and you have a documented record of how you decided.',
  },
  {
    category: 'For landlords renting it yourself',
    q: 'Do my applicants pay anything?',
    a: 'No. Tenants apply for free through your link. They never pay to apply or to be considered.',
  },

  // ─── FOR PROPERTY MANAGERS ───────────────────────
  {
    category: 'For property managers',
    q: 'Can I run more than one listing?',
    a: 'Yes. Each unit gets its own listing, its own application link and its own ranked list, so you can keep multiple vacancies organized in one workspace.',
  },
  {
    category: 'For property managers',
    q: 'Is this a full property management system?',
    a: 'No. Rentletter is focused on the applicant funnel, collecting, comparing, and presenting applicants for a vacancy. It is not a rent collection or maintenance platform. It is the clean front end to your leasing decision.',
  },

  // ─── COMPLIANCE + DATA ───────────────────────────
  {
    category: 'Compliance and data',
    q: 'How does it help with the Ontario Human Rights Code?',
    a: 'Rentletter keeps your attention on legally screenable factors, income, employment, rental history, references, and stated intent, and never asks about protected grounds. The optional AI rationale feature drafts your reasons in compliant language and excludes protected grounds. You remain responsible for your own compliance; Rentletter is a tool, not legal advice.',
  },
  {
    category: 'Compliance and data',
    q: 'How are decisions recorded?',
    a: 'Setting an applicant aside requires one screenable reason from a fixed list, and every set aside, restore and landlord answer lands on the listing’s timeline with a time. That is the record if a decision is ever questioned. Rentletter drafts no rationale and gives no legal advice.',
  },
  {
    category: 'Compliance and data',
    q: 'Where is my data stored, and do you sell it?',
    a: 'Data is encrypted and stored on North American infrastructure. We never sell, rent, or trade your information, and we use no advertising cookies. Tenant applications and inactive workspaces expire automatically, see the Privacy Policy for retention details.',
  },
  {
    category: 'Compliance and data',
    q: 'Can I delete my account?',
    a: 'Yes. Email info@rentletter.ca and we will delete your workspace within 24 hours. Under PIPEDA you can also request a copy of the data we hold about you.',
  },
];

export default function FAQ() {
  const [open, setOpen] = useState(null);
  const categories = [...new Set(FAQS.map(f => f.category))];

  return (
    <>
      <Head>
        <title>FAQ · Rentletter</title>
        <meta name="description" content="Common questions about Rentletter, for realtors, landlords, and property managers." />
      </Head>
      <AppHead />
      <GlobalStyle />

      <div style={{ minHeight: '100vh', background: C.paper, color: C.ink }}>

        <ScrollHeader maxWidth={820}>
          <Link href="/" className="rl-mark" aria-label="Rentletter home"><Wordmark /></Link>
          <Link href="/" style={{ color: C.inkSoft, fontSize: 13, fontWeight: 500, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <span style={{ transform: 'rotate(180deg)', display: 'inline-flex' }}><Icon name="arrow" size={14} /></span> Back to home
          </Link>
        </ScrollHeader>

        <main style={{ maxWidth: 820, margin: '0 auto', padding: 'clamp(40px, 8vw, 80px) clamp(20px, 4vw, 40px)' }}>

          <div style={{ fontSize: 11, color: C.redText, fontWeight: 700, letterSpacing: '0.15em', textTransform: 'uppercase', marginBottom: 14 }}>
            Frequently asked questions
          </div>
          <h1 className="rl-serif" style={{ fontSize: 'clamp(34px, 6vw, 52px)', letterSpacing: '-0.025em', lineHeight: 1.04, marginBottom: 18 }}>
            Quick answers.
          </h1>
          <p style={{ fontSize: 'clamp(15px, 3vw, 17px)', color: C.inkSoft, marginBottom: 40, lineHeight: 1.6, maxWidth: 600 }}>
            Can&apos;t find what you need? Email{' '}
            <a href="mailto:info@rentletter.ca" style={{ color: C.redText, textDecoration: 'underline' }}>info@rentletter.ca</a>{' '}
            and the Rentletter team replies within one business day.
          </p>

          {categories.map(cat => (
            <section key={cat} style={{ marginBottom: 40 }}>
              {/* The category is the title of its group, one type step above the questions under it. */}
              <h2 className="t-d3" style={{ color: C.ink, margin: '0 0 var(--gap-line)', paddingBottom: 12, borderBottom: `1px solid ${C.rule}` }}>
                {cat}
              </h2>
              {FAQS.filter(f => f.category === cat).map((f, i) => {
                const key = `${cat}-${i}`;
                const isOpen = open === key;
                return (
                  <div key={key} style={{ borderBottom: `1px solid ${C.rule}` }}>
                    <button onClick={() => setOpen(isOpen ? null : key)}
                      aria-expanded={isOpen}
                      style={{
                        width: '100%', textAlign: 'left',
                        background: 'transparent', border: 'none',
                        padding: '20px 0', cursor: 'pointer',
                        display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14,
                      }}>
                      <span style={{ fontSize: 'var(--t-body)', fontWeight: 600, color: C.ink, lineHeight: 1.4 }}>
                        {noWidow(f.q)}
                      </span>
                      <span className={`rl-chev${isOpen ? ' rl-chev-open' : ''}`} style={{ flexShrink: 0, display: 'inline-flex', color: isOpen ? C.red : C.inkMute }}>
                        <Icon name="chevronD" size={20} />
                      </span>
                    </button>
                    {/* Smooth height animation via grid-rows trick */}
                    <div className={`rl-acc${isOpen ? ' rl-acc-open' : ''}`}>
                      <div>
                        <p style={{ fontSize: 15, color: C.inkSoft, lineHeight: 1.7, padding: '0 36px 24px 0', margin: 0 }}>
                          {noWidow(f.a.replace(/: /g, ':\u00a0'))}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </section>
          ))}

          {/* Contact, at the bottom: the email and the phone as real buttons, and the hours. */}
          <section id="contact" data-faq-contact="" aria-labelledby="faq-contact" className="rl-card" style={{ marginTop: 36, padding: 'clamp(24px, 4vw, 40px)', background: C.inkFill, color: C.onInk, border: 'none', scrollMarginTop: 96 }}>
            <div style={{ fontSize: 11, color: C.blush, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', marginBottom: 10 }}>
              Still have a question?
            </div>
            <h2 id="faq-contact" className="t-d3" style={{ color: C.onInk, margin: '0 0 var(--gap-line)' }}>
              Contact
            </h2>
            <p style={{ fontSize: 'var(--t-body)', color: C.inkInverse, lineHeight: 1.6, margin: 0, maxWidth: 520 }}>
              {noWidow('Real human responses within one business day.')}
            </p>
            <p data-faq-hours="" style={{ fontSize: 'var(--t-body)', color: C.inkInverse, lineHeight: 1.6, margin: '0 0 20px', maxWidth: 520 }}>
              {noWidow(CONTACT_HOURS)}
            </p>
            <div className="rl-ctrl-row">
              <a href={CONTACT_MAILTO} data-faq-email="" className="rl-btn" style={{
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 9,
                background: C.redFill, color: C.onRed, padding: '0 var(--gap-card)', borderRadius: 'var(--btn-radius)',
                fontSize: 14, fontWeight: 600, textDecoration: 'none',
              }}>
                <Icon name="mail" size={16} /> {CONTACT_EMAIL}
              </a>
              <a href={PHONE.href} data-faq-phone="" className="rl-btn" style={{
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 9,
                background: 'transparent', color: C.onInk, border: '1px solid rgba(var(--c-on-ink-rgb), 0.4)', padding: '0 var(--gap-card)', borderRadius: 'var(--btn-radius)',
                fontSize: 14, fontWeight: 600, textDecoration: 'none',
              }}>
                <Icon name="phone" size={16} /> {PHONE.display}
              </a>
            </div>
          </section>

          <div style={{ marginTop: 48, paddingTop: 28, borderTop: `1px solid ${C.rule}`, display: 'flex', gap: 'var(--s-3)', flexWrap: 'wrap' }}>
            <Link href="/" className="rl-act rl-act-quiet">← Back to home</Link>
            <Link href="/privacy" className="rl-act rl-act-quiet">Privacy Policy</Link>
            <Link href="/terms" className="rl-act rl-act-quiet">Terms of Service</Link>
          </div>
        </main>

        <SiteFooter />
      </div>
    </>
  );
}

