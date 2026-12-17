// lib/brand/contact.js  How people reach Rentletter, written once. The business phone is typed in
// this file alone and nowhere else in the codebase (tests/contactPhone.test.mjs reads every file
// for it): the footer of every public page (components/SiteFooter.js, the homepage's own) and the
// FAQ's Contact section read it from here. It is never shown inside the signed in realtor app or in
// an email.
export const CONTACT_EMAIL = 'info@rentletter.ca';
export const CONTACT_MAILTO = `mailto:${CONTACT_EMAIL}`;

const PHONE_DISPLAY = '(647) 571 7005';
// The number as people read it, and the tap to call link made from the same digits.
export const PHONE = Object.freeze({ display: PHONE_DISPLAY, href: `tel:+1${PHONE_DISPLAY.replace(/\D/g, '')}` });

export const CONTACT_HOURS = 'We answer Monday to Friday, 9 to 5 Eastern.';
