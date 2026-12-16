// tests/helpers/prescreen.mjs  How a walk passes Before you apply, the short step at the start of
// the apply link (components/apply/Prescreen.js): each of the listing's terms answered with its
// real Yes or No button, as a person would, then Start my application.
//   passPrescreen(page)                  every term Yes
//   passPrescreen(page, { no: ['pets'] }) those terms No, the rest Yes
// Call it once the invite has loaded (the listing's card is on the page), or say how long to wait
// for the step ({ wait: 15000 }) where the walk has nothing else to wait on first. A listing with
// no terms shows no step, and then this does nothing. -> the keys of the terms it answered, in order.
export async function passPrescreen(page, { no = [], wait = 0 } = {}) {
  const step = page.locator('[data-prescreen]');
  if (wait) await step.waitFor({ timeout: wait });
  if (!(await step.count())) return [];
  const keys = await step.locator('[data-prescreen-term]').evaluateAll((els) => els.map((e) => e.getAttribute('data-prescreen-term')));
  for (const key of keys) {
    const term = step.locator(`[data-prescreen-term="${key}"]`);
    await term.locator(no.includes(key) ? '[data-prescreen-no]' : '[data-prescreen-yes]').click();
  }
  await step.locator('[data-prescreen-start]').click();
  await step.waitFor({ state: 'detached', timeout: 30000 });
  return keys;
}
