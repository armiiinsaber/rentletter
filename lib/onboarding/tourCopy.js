// lib/onboarding/tourCopy.js  Every word of the first run tour, in one place. Nothing else holds
// a line of it: lib/onboarding/tour.js holds the steps and their order, and
// components/onboarding/Tour.js draws them.
//
// A step is a short title over one line. Keep each line short and plain: it is read on a phone,
// in a small card beside the part of the screen it explains. The names in the fourth and fifth
// steps are the sample applicants' (lib/onboarding/sampleData.js).
// {balance} in a line is replaced by the realtor's credit balance.
// No em dash, no en dash and no hyphen as punctuation. No province is named.

// The offer on the dashboard, before the tour.
export const TOUR_OFFER = Object.freeze({
  line: 'New here? A short tour shows how Rentletter works.',
  start: 'Start tour',
  skip: 'Skip tour',
});

// The buttons of a step. The last step's main button is create, and its last button is close.
export const TOUR_BUTTONS = Object.freeze({
  next: 'Next',
  back: 'Back',
  skip: 'Skip tour',
  create: 'Create your first listing',
  close: 'Close tour',
});

// The step's place in the tour, over its title.
export const tourCount = (at, of) => `Step ${at} of ${of}`;

// The steps, by key, in the order they are shown.
export const TOUR_COPY = Object.freeze({
  // 1. Welcome.
  welcome: Object.freeze({
    title: 'This is your dashboard',
    line: 'Rentletter reads every application and its documents, ranks the applicants, and builds the report for your landlord.',
  }),
  // 2. The sample listing.
  listing: Object.freeze({
    title: 'A sample listing',
    line: 'It works like a real one. Nothing in it is real, and nothing in it is sent.',
  }),
  // 3. The ranked shortlist.
  ranked: Object.freeze({
    title: 'The ranked shortlist',
    line: 'Applicants are ranked against the criteria of the listing, best fit first.',
  }),
  // 4. Applicant one: first on paper, and the credit report looks edited.
  edited: Object.freeze({
    title: 'First on paper',
    line: 'Jordan ranks first, but the credit report looks edited. The ranking stays as it is. You decide.',
  }),
  // 5. Applicant two: the finished Rentletter check and a clean credit report.
  checked: Object.freeze({
    title: 'Confirmed by phone',
    line: 'Rentletter phoned the employer and the previous landlord Casey listed, and the credit report shows no signs of editing. This is your pick.',
  }),
  // 6. The credits.
  credits: Object.freeze({
    title: 'Your credits',
    line: 'Each Rentletter check uses 1 credit. You have {balance}.',
  }),
  // 7. What is next: a card of its own in the middle of the screen, pointing at nothing.
  soon: Object.freeze({
    label: 'Coming soon',
    title: 'What we are building next',
    items: Object.freeze([
      'ID verification with a selfie',
      'Credit reports straight from the bureau',
      'Rent reporting that builds your tenants\' credit',
    ]),
  }),
  // 8. The end.
  create: Object.freeze({
    title: 'That is the tour',
    line: 'Start with a listing of your own.',
  }),
});
