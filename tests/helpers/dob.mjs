// tests/helpers/dob.mjs  How a walk fills the date of birth: the three selects of
// components/apply/fields.js DobField, Month then Day then Year, each a real select chosen as a
// person would. iso is the date the walks have always named, YYYY-MM-DD.
//   pickDob(page, iso)         chooses the three
//   dobShown(page)             what the three hold: { month, day, year }, '' for nothing chosen
//   underMajorityAt(page, n)   sets the page's clock to the middle of this year and answers a date
//                              of birth of someone a year short of n: born in December of the
//                              newest year the selects offer under a rule whose youngest age is n,
//                              so the refusal can be reached on any day the walk runs (on the
//                              machine's own clock nobody born that year is still under n on the
//                              year's last day). Call it before the page is opened.
const parts = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso)); if (!m) throw new Error(`pickDob: ${iso} is not YYYY-MM-DD`); return { year: String(Number(m[1])), month: String(Number(m[2])), day: String(Number(m[3])) }; };
export async function pickDob(page, iso, { within = page } = {}) {
  const { year, month, day } = parts(iso);
  await within.locator('[data-dob="month"]').selectOption(month);
  // Month, Day, Year, as the row reads. A field that already holds a year whose February is short
  // does not offer the 29th until the year is changed, so there the year is chosen before the day.
  const offered = await within.locator(`[data-dob="day"] option[value="${day}"]`).count();
  if (!offered) await within.locator('[data-dob="year"]').selectOption(year);
  await within.locator('[data-dob="day"]').selectOption(day);
  if (offered) await within.locator('[data-dob="year"]').selectOption(year);
}
export const dobShown = (page) => page.evaluate(() => Object.fromEntries(['month', 'day', 'year'].map((k) => [k, (document.querySelector(`[data-dob="${k}"]`) || {}).value || ''])));
export async function underMajorityAt(page, n) {
  const year = new Date().getFullYear();
  await page.clock.setFixedTime(new Date(`${year}-06-15T12:00:00-04:00`));
  return `${year - n}-12-01`;
}
