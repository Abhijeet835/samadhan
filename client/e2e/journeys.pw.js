import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';

const submit = page => page.locator('main button[type="submit"]');
const button = (page, name) => page.getByRole('button', { name, exact: true });

async function localOnly(page) {
  const failures = [];
  page.on('pageerror', e => failures.push(e.message));
  page.on('response', response => {
    if (response.status() >= 500) failures.push(response.status() + ' ' + response.url());
  });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (['http://127.0.0.1:5102', 'http://127.0.0.1:5182'].includes(url.origin)) return route.continue();
    if (url.hostname === 'tile.openstreetmap.org') {
      return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"/>' });
    }
    return route.abort();
  });
  return failures;
}

test.beforeEach(async ({ request }) => {
  const check = await request.get('http://127.0.0.1:5102/api/health');
  expect((await check.json()).data.preview).toBe(true);
});

async function login(page, name) {
  await page.goto('/login');
  await page.locator('input[name=email]').fill(name + '@samadhan.local');
  await page.locator('input[name=password]').fill('Demo@12345');
  await submit(page).click();
  await expect(page).not.toHaveURL(/\/login/);
}

async function report(page) {
  await page.goto('/report');
  await page.locator('#title').fill('Pothole at the public library crossing');
  await page.locator('#description').fill('A pothole near the public library has blocked traffic since yesterday.');
  await button(page, 'Suggest details').click();
  await button(page, 'Use suggestions').click();
  await expect(page.locator('#category')).toHaveValue('BROKEN_ROADS');
  await submit(page).click();
  await page.locator('main details summary').click();
  await page.locator('main details input').nth(0).fill('12.92762');
  await page.locator('main details input').nth(1).fill('77.58407');
  await page.locator('#state').selectOption('Karnataka');
  await page.locator('#address').fill('Public library crossing');
  await page.locator('#city').fill('Bengaluru');
  await submit(page).click();
  await button(page, 'Publish report').click();
}

test('report, merge a duplicate, gather support and review before outreach', async ({ page, browser }) => {
  const failures = await localOnly(page);
  await login(page, 'consumer');
  await report(page);
  await expect(page).toHaveURL(/\/issues\/[a-f0-9]{24}$/);
  const url = page.url();
  const id = url.split('/').pop();
  await expect(page.getByText('Your report counts as support.')).toBeVisible();

  const neighbour = await browser.newPage();
  const errors = await localOnly(neighbour);
  await login(neighbour, 'demo.neighbour1');
  await report(neighbour);
  await button(neighbour, 'Support the existing report').click();
  await expect(neighbour).toHaveURL(url);
  await expect(neighbour.getByText('You supported ✓')).toBeVisible();
  await neighbour.close();

  const other = await browser.newPage();
  const otherErrors = await localOnly(other);
  await login(other, 'demo.neighbour2');
  await other.goto(url);
  await button(other, 'Support this issue').click();
  await expect(other.getByText(/The target of 3 has been reached/)).toBeVisible();
  await other.reload();
  await expect(other.getByText('You supported ✓')).toBeVisible();
  await other.close();

  const admin = await browser.newPage();
  const adminErrors = await localOnly(admin);
  await login(admin, 'demo.admin');
  await admin.goto('/admin/issues/' + id);
  await button(admin, 'Prepare brief').click();
  await expect(admin.getByText('Waiting for moderator review.')).toBeVisible();
  await admin.locator('#transition-status').selectOption('ACKNOWLEDGED');
  await admin.locator('#transition-note').fill('Checked the public landmark and the location.');
  await button(admin, 'Update status').click();
  await expect(admin.getByText('Checked the public landmark and the location.')).toBeVisible();
  // Reproduce the gap between acknowledgement and background delivery.
  let reads = 0;
  await admin.route('**/api/admin/dispatch?*', route => {
    if (++reads > 1) return route.fallback();
    return route.fulfill({ json: { success: true, data: { rows: [], pagination: { page: 1, totalPages: 1 } } } });
  });
  await admin.goto('/admin/dispatch?issueId=' + id);
  await expect(admin.locator('main li').getByText('Preview only', { exact: true })).toBeVisible();
  expect(reads).toBeGreaterThan(1);
  await admin.goto('/admin/social?issueId=' + id);
  await expect(admin.locator('main li').filter({ hasText: 'Preview only' })).toHaveCount(5);
  await expect(admin.locator('main li').filter({ hasText: 'WhatsApp' })).toContainText('Draft');
  await admin.close();

  await page.reload();
  await button(page, 'WhatsApp').click();
  await expect(page.locator('main pre')).toContainText(url);
  await expect(page.getByText('Published by Samadhan')).toHaveCount(0);
  await button(page, 'Instagram').click();
  // Exercise the file download fallback independent of the desktop share sheet.
  await page.evaluate(() => Object.defineProperty(navigator, 'canShare', { value: () => false }));
  const downloaded = page.waitForEvent('download', { timeout: 15000 });
  await button(page, 'Download PNG card').click();
  const png = await readFile(await (await downloaded).path());
  expect(png.readUInt32BE(16)).toBe(1080);
  expect(png.readUInt32BE(20)).toBe(1080);
  expect(png.length).toBeGreaterThan(20000);
  expect([...failures, ...errors, ...otherErrors, ...adminErrors]).toEqual([]);
});

test('request a visit, disclose contact after acceptance, cancel and release the slot', async ({ browser, page }) => {
  const failures = await localOnly(page);
  await login(page, 'consumer');
  await page.goto('/local?q=Ramesh%20Auto');
  const card = page.locator('article').filter({ hasText: 'Ramesh Auto' }).first();
  await button(card, 'Book a visit').click();
  const dialog = page.getByRole('dialog');
  const slot = dialog.locator('button[aria-pressed=false]:enabled').first();
  const time = await slot.innerText();
  await slot.click();
  await dialog.locator('input[autocomplete="street-address"]').fill('Library Gate B, Main Road');
  await dialog.locator('textarea').fill('Please meet at the entrance.');
  await dialog.locator('button[type=submit]').click();
  await expect(page).toHaveURL(/my-activity\?tab=bookings/);
  await expect(page.locator('article').first()).toContainText('Pending');
  await expect(page.locator('main a[href^="tel:"]')).toHaveCount(0);

  const provider = await browser.newPage();
  const errors = await localOnly(provider);
  await login(provider, 'provider');
  await provider.goto('/local/dashboard');
  const job = provider.locator('article').first();
  await expect(job).toContainText('Pending');
  await expect(job).not.toContainText('Library Gate B');
  await button(job, 'Accept').click();
  await expect(job).toContainText('Library Gate B');
  await expect(button(job, 'Start work')).toBeDisabled();
  await page.reload();
  const booking = page.locator('article').first();
  await expect(booking).toContainText('Accepted');
  await expect(booking.locator('a[href^="tel:"]')).toBeVisible();
  await button(booking, 'Cancel booking').click();
  await button(dialog, 'Cancel booking').click();
  await expect(booking).toContainText('Cancelled');
  await expect(booking.locator('a[href^="tel:"]')).toHaveCount(0);
  await page.goto('/local?q=Ramesh%20Auto');
  await button(card, 'Book a visit').click();
  await expect(button(dialog, time)).toBeEnabled();
  await provider.close();
  expect([...failures, ...errors]).toEqual([]);
});

test('bilingual example complaints open separately from real submissions and local results', async ({ page }) => {
  const failures = await localOnly(page);
  await page.setViewportSize({ width: 375, height: 820 });
  await page.goto('/issues');
  const section = page.locator('section[aria-labelledby="examples-title"]');
  await expect(section.locator('details')).toHaveCount(4);
  await expect(section.locator('a,button,form')).toHaveCount(0);
  const exam = section.locator('details').filter({ hasText: 'exam fee' });
  await exam.locator('summary').click();
  await expect(exam.getByText(/match the receipt/)).toBeVisible();
  await page.locator('header button span[lang=hi]').first().click();
  await expect(section).toContainText('शिकायतों के उदाहरण');
  const hindi = section.locator('details').filter({ hasText: 'छात्रवृत्ति' });
  await hindi.locator('summary').click();
  await expect(hindi.getByText(/भुगतान की संभावित तारीख/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.goto('/issues?scope=GENERAL&category=PUBLIC_POLICY');
  await expect(section.locator('details')).toHaveCount(1);
  await expect(section).toContainText('बस पास');
  const loaded = page.waitForResponse(r => r.url().includes('/api/issues?') && r.url().includes('scope=LOCAL'));
  await page.goto('/issues?scope=LOCAL');
  await loaded;
  await expect(section).toHaveCount(0);
  expect(failures).toEqual([]);
});

test('an example owner can read the outcome without being offered a resolution form', async ({ page, request }) => {
  const failures = await localOnly(page);
  const feed = await request.get('http://127.0.0.1:5102/api/issues?includeExamples=true');
  const example = (await feed.json()).data.examples[0];
  const id = '000000000000000000000001';
  // Exercise the reporter view without exposing credentials for the private accounts.
  await page.route('**/api/issues/' + id, route => route.fulfill({ json: { success: true, data: {
    issue: { ...example, _id: id, exampleKey: 'exam-fee', scope: 'GENERAL', isSample: true, status: 'ACTIVE', createdAt: new Date().toISOString() },
    viewer: { isAuthenticated: true, isReporter: true, canSupport: false, canEscalate: false }, updates: [],
  } } }));
  await page.goto('/issues/' + id);
  await expect(page.locator('main article')).toContainText(example.desiredOutcome);
  await expect(page.locator('main button, main form')).toHaveCount(0);
  expect(failures).toEqual([]);
});

test('reduced motion avoids the 3D download and keeps the general complaint destination through login', async ({ page }) => {
  const failures = await localOnly(page);
  const requests = [];
  page.on('request', req => { if (/\/stage[.-]/.test(req.url())) requests.push(req.url()); });
  await page.goto('/');
  await expect(page.locator('.town-poster')).toBeVisible();
  await expect(page.locator('.town-controls')).toHaveCount(0);
  await expect(page.locator('.shortcuts a')).toHaveCount(3);
  await page.locator('.shortcut-general').click();
  await expect(page).toHaveURL(/\/login/);
  await page.locator('input[name=email]').fill('consumer@samadhan.local');
  await page.locator('input[name=password]').fill('Demo@12345');
  await submit(page).click();
  await expect(page).toHaveURL(/\/report\?scope=GENERAL/);
  expect(requests).toEqual([]);
  expect(failures).toEqual([]);
});

test('mobile Hindi browsing, local empty state and protected destination after sign-in', async ({ page }) => {
  const failures = await localOnly(page);
  await page.setViewportSize({ width: 375, height: 820 });
  await page.goto('/');
  await page.locator('header button span[lang=hi]').first().click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
  for (const route of ['/', '/issues', '/local', '/map']) {
    await page.goto(route);
    await expect(page.locator('main h1').first()).toBeVisible();
    await expect(page.locator('main')).not.toContainText(/\b(?:issues|assistant|local|nav|channels)\.[A-Za-z]/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  }
  await page.goto('/local');
  await page.locator('main input[type=search]').fill('unserved-locality');
  await expect(page.locator('main article')).toHaveCount(0);
  await expect(page.locator('main .quiet-panel').first()).toBeVisible();
  await page.goto('/report');
  await expect(page).toHaveURL(/\/login/);
  await page.locator('input[name=email]').fill('consumer@samadhan.local');
  await page.locator('input[name=password]').fill('Demo@12345');
  await submit(page).click();
  await expect(page).toHaveURL(/\/report/);
  expect(failures).toEqual([]);
});

test('a new provider sets a price, waits for verification and controls availability', async ({ page, browser }) => {
  const failures = await localOnly(page);
  await page.goto('/register?role=provider');
  await page.locator('input[name=name]').fill('Nisha Woodcraft');
  await page.locator('input[name=email]').fill('nisha@samadhan.local');
  await page.locator('input[name=phone]').fill('9344120198');
  await page.locator('input[name=password]').fill('Preview@9821');
  await submit(page).click();
  await expect(page).toHaveURL(/local\/register/);
  await button(page, 'Carpenter & Locksmith').click();
  await page.locator('textarea[name=bio]').fill('I build and repair wood furniture and doors. Prices include a site visit.');
  await page.locator('input[name=price]').fill('275.50');
  await page.locator('select[name=state]').selectOption('Jharkhand');
  await page.locator('input[name=city]').fill('Ranchi');
  await page.getByLabel('I accept bookings at BIT Mesra, Ranchi.').check();
  await page.locator('main details summary').click();
  await page.locator('input[name=lat]').fill('23.41');
  await page.locator('input[name=lng]').fill('85.43');
  await submit(page).click();
  await expect(page).toHaveURL(/local\/dashboard/);
  await expect(page.getByText('Pending verification', { exact: true })).toBeVisible();

  const admin = await browser.newPage();
  const errors = await localOnly(admin);
  await login(admin, 'demo.admin');
  await admin.goto('/local?q=Nisha');
  await expect(admin.getByText('No verified service providers match your current filters.')).toBeVisible();
  await admin.goto('/admin/helpers?status=PENDING');
  const listing = admin.locator('main li').filter({ hasText: 'Nisha Woodcraft' });
  await expect(button(listing, 'Approve')).toBeDisabled();
  await listing.getByLabel(/I contacted this provider/).check();
  await button(listing, 'Approve').click();
  await expect(listing).toHaveCount(0);
  await admin.goto('/local?q=BIT%20Mesra');
  const card = admin.locator('article').filter({ hasText: 'Nisha Woodcraft' });
  await expect(card).toContainText('275.50');
  await expect(button(card, 'Book a visit')).toBeEnabled();
  await page.reload();
  await expect(page.getByText('Verified provider', { exact: true })).toBeVisible();
  const toggle = page.getByRole('switch');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await admin.reload();
  await expect(admin.getByText('No matching verified providers at BIT Mesra')).toBeVisible();
  await expect(card).toHaveCount(0);
  await admin.close();
  expect([...failures, ...errors]).toEqual([]);
});

test('national map loads at mobile width and filters without stale pins', async ({ page }) => {
  const errors = await localOnly(page);
  await page.setViewportSize({ width: 390, height: 844 });
  const request = () => page.waitForResponse(response => response.url().includes('/api/issues/map?'));
  const first = request();
  await page.goto('/map');
  const result = await first;
  expect(result.status()).toBe(200);
  expect((await result.json()).data.items.length).toBeGreaterThan(0);
  await expect(page.locator('.leaflet-marker-icon').first()).toBeVisible();
  const filtered = request();
  await button(page, 'Broken roads').click();
  const response = await filtered;
  expect(new URL(response.url()).searchParams.get('category')).toBe('BROKEN_ROADS');
  expect((await response.json()).data.items.every(item => item.category === 'BROKEN_ROADS')).toBeTruthy();
  await expect(button(page, 'Broken roads')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  expect(errors).toEqual([]);
});

test('a moderator can route reports by department, aliases and category', async ({ page }) => {
  const errors = await localOnly(page);
  await login(page, 'demo.admin');
  await page.goto('/admin/dispatch');
  await page.getByRole('tab', { name: 'Authorities' }).click();
  await button(page, 'Add authority').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name (English)').fill('Test works office');
  await dialog.getByLabel('Name (Hindi)').fill('परीक्षण कार्यालय');
  await dialog.getByLabel('Department').fill('Public works');
  await dialog.getByLabel('Email').fill('office@example.org');
  await dialog.getByLabel(/City names/).fill('Kochi, Cochin');
  await button(dialog, 'All categories').click();
  await button(dialog, 'Broken roads').click();
  await expect(button(dialog, 'All categories')).toHaveAttribute('aria-pressed', 'false');
  await button(dialog, 'Save').click();
  await expect(dialog).not.toBeVisible();
  const row = page.locator('main li').filter({ hasText: 'Test works office' });
  await expect(row).toContainText('Broken roads');
  await expect(row).toContainText(/kochi, cochin/i);
  expect(errors).toEqual([]);
});

test('mobile chat keeps campus filters, reads available services and links only to institute resources', async ({ page }) => {
  const failures = await localOnly(page);
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto('/');
  await button(page, 'Ask Samadhan').click();
  const dialog = page.getByRole('dialog');
  await button(dialog, 'AI on').click();
  await button(dialog, 'Which services cover BIT Mesra?').click();
  await expect(dialog).toContainText('I found no verified provider');
  await expect(dialog.locator('a[href^="https://bitmesra.ac.in/"]')).toHaveCount(3);
  await expect(dialog.locator('a[href^="/local/helpers/"]')).toHaveCount(0);
  await dialog.locator('textarea').fill('और कैब मिलेगी?');
  await button(dialog, 'Send question').click();
  await expect(dialog).toContainText('बीआईटी मेसरा परिसर · कैब');
  await expect(dialog).toContainText('संपदा कार्यालय');
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await button(dialog, 'Clear conversation').click();
  await dialog.locator('textarea').fill('Auto in Bengaluru');
  await button(dialog, 'Send question').click();
  await expect(dialog.locator('a[href^="/local/helpers/"]').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  expect(failures).toEqual([]);
});

test('chat passes a draft through authentication and lets the member review it before publishing', async ({ page }) => {
  const failures = await localOnly(page);
  const text = 'Garbage near the park gate has been blocking the path since yesterday.';
  await page.goto('/');
  const dialog = page.getByRole('dialog');
  await button(page, 'Ask Samadhan').click();
  await dialog.locator('textarea').fill(text);
  await dialog.locator('textarea').press('Enter');
  await dialog.getByRole('link', { name: 'Log in to continue' }).click();
  await page.locator('input[name=email]').fill('demo.neighbour1@samadhan.local');
  await page.locator('input[name=password]').fill('Demo@12345');
  await submit(page).click();
  await expect(page).toHaveURL(/\/report$/);
  await expect(page.locator('#description')).toHaveValue(text);
  await expect(page.locator('#category')).toHaveValue('GARBAGE_MANAGEMENT');
  await button(page, 'Ask Samadhan').click();
  await expect(dialog).not.toContainText(text);
  await button(dialog, 'Track my bookings').click();
  await expect(dialog).toContainText('Bookings on your account');
  await expect(dialog.locator('a[href^="tel:"]')).toHaveCount(0);
  expect(failures).toEqual([]);
});

test('mobile general complaint from chat to one moderator referral with no pin or public names', async ({ page, browser }) => {
  const failures = await localOnly(page);
  await page.setViewportSize({ width: 375, height: 790 });
  await page.goto('/');
  const dialog = page.getByRole('dialog');
  await button(page, 'Ask Samadhan').click();
  await dialog.locator('textarea').fill('Our college has delayed final transcripts for six weeks.');
  await dialog.locator('textarea').press('Enter');
  await dialog.getByRole('link', { name: 'Log in to continue' }).click();
  await page.locator('input[name=email]').fill('consumer@samadhan.local');
  await page.locator('input[name=password]').fill('Demo@12345');
  await submit(page).click();
  await expect(page.locator('#category')).toHaveValue('EDUCATION_ADMIN');
  await expect(page.locator('input[type=file]')).toHaveCount(0);
  await submit(page).click();
  await expect(page.locator('#state, .leaflet-container')).toHaveCount(0);
  await submit(page).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.locator('#topic').fill('Example College academic office');
  await page.locator('#desiredOutcome').fill('Please publish the expected date for the transcripts.');
  await submit(page).click();
  await button(page, 'Publish report').click();
  await expect(page).toHaveURL(/\/issues\/[a-f0-9]{24}$/);
  const id = page.url().split('/').pop();
  await button(page, 'Request escalation').click();
  await button(dialog, 'Confirm request').click();
  await expect(page.getByText('Waiting for moderator review.')).toBeVisible();
  await expect(button(page, 'Request escalation')).toHaveCount(0);
  await expect(page.locator('.leaflet-container')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  const admin = await browser.newPage();
  const adminErrors = await localOnly(admin);
  await login(admin, 'demo.admin');
  await admin.goto('/admin/dispatch');
  await admin.getByRole('tab', { name: 'Authorities' }).click();
  await button(admin, 'Add authority').click();
  const editor = admin.getByRole('dialog');
  await editor.getByLabel('Report type').selectOption('GENERAL');
  await editor.getByLabel('Name (English)').fill('Example College academic office');
  await editor.getByLabel('Name (Hindi)').fill('उदाहरण कॉलेज');
  await editor.getByLabel('Department').fill('Student services');
  await editor.getByLabel('Email').fill('test@example.org');
  await expect(editor.locator('#authority-cityKeys')).toHaveCount(0);
  await button(editor, 'Education & administration').click();
  await button(editor, 'Save').click();
  await expect(editor).not.toBeVisible();
  await admin.goto('/admin/issues?reviewRequested=true');
  await admin.locator('a[href="/admin/issues/' + id + '"]').first().click();
  await admin.getByRole('combobox', { name: 'Authority', exact: true }).selectOption({ label: 'Example College academic office' });
  await button(admin, 'Save').click();
  await expect(admin.locator('main')).toContainText('Example College academic office');
  await admin.locator('#transition-status').selectOption('ACKNOWLEDGED');
  await admin.locator('#transition-note').fill('The institution and topic have been reviewed.');
  await button(admin, 'Update status').click();
  await expect(admin.getByText('The institution and topic have been reviewed.')).toBeVisible();
  await expect(async () => {
    await page.reload();
    await expect(page.getByText('Preview only. No email was sent.')).toBeVisible({ timeout: 2500 });
  }).toPass({ timeout: 15000 });
  await page.goto('/issues?scope=GENERAL');
  await expect(page.locator('main')).toContainText('Example College academic office');
  await expect(page.getByRole('combobox', { name: 'All States & UTs' })).toHaveCount(0);
  await admin.close();
  expect([...failures, ...adminErrors]).toEqual([]);
});

test('an accepted visit needs customer confirmation and unlocks a review only after completion', async ({ page, browser }) => {
  const errors = await localOnly(page);
  await login(page, 'provider');
  await page.goto('/local/dashboard');
  const job = page.locator('article').filter({ hasText: 'Preview library entrance' });
  await button(job, 'Start work').click();
  await button(job, 'Request confirmation').click();
  await button(page.getByRole('dialog'), 'Request confirmation').click();
  await expect(job).not.toContainText('Request confirmation');
  const customer = await browser.newPage();
  const customerErrors = await localOnly(customer);
  await login(customer, 'demo.neighbour1');
  await customer.goto('/my-activity?tab=bookings');
  const card = customer.locator('article').filter({ hasText: 'Preview library entrance' });
  await expect(card.getByRole('link', { name: 'Review service' })).toHaveCount(0);
  await button(card, 'Confirm completion').click();
  await button(customer.getByRole('dialog'), 'Confirm completion').click();
  await expect(card).toContainText('Completed');
  await expect(card.locator('a[href^="tel:"]')).toHaveCount(0);
  await card.getByRole('link', { name: 'Review service' }).click();
  await button(customer, '5 stars').click();
  await customer.locator('#review textarea').fill('Arrived at the agreed time for this preview visit.');
  await button(customer, 'Submit review').click();
  await expect(customer.locator('main li').filter({ hasText: 'Arrived at the agreed time for this preview visit.' })).toBeVisible();
  await customer.close();
  expect([...errors, ...customerErrors]).toEqual([]);
});
