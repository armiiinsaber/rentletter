// tests/helpers/names.mjs  How a walk fills a person's name: the two fields, First name and Last
// name, typed as a person would. A walk names the person in full, as it always has; the first
// word is the first name and the rest is the last name, so the full name the app builds from the
// two (first name, one space, last name) is the name the walk goes on to look for.
//   fillName(page, full)        the apply form and a co applicant's or a guarantor's own form
//   fillTheirName(page, full)   the invite card (Their first name, Their last name)
//   nameParts(full)             { first, last }
// A required field's label ends in its mark, so each field is found by how its label starts.
export function nameParts(full) {
  const words = String(full).trim().split(/\s+/);
  if (words.length < 2) throw new Error(`names: "${full}" needs a first and a last name`);
  return { first: words[0], last: words.slice(1).join(' ') };
}
export async function fillName(page, full, { within = page } = {}) {
  const { first, last } = nameParts(full);
  await within.getByLabel(/^First name/).fill(first);
  await within.getByLabel(/^Last name/).fill(last);
}
export async function fillTheirName(page, full, { within = page } = {}) {
  const { first, last } = nameParts(full);
  await within.getByLabel(/^Their first name/).fill(first);
  await within.getByLabel(/^Their last name/).fill(last);
}
