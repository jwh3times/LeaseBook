import AxeBuilder from '@axe-core/playwright';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { expect, test, type Page } from '@playwright/test';
import { afterSwitch, edge } from './fixtures/edge.ts';

async function restrictToPreview(page: Page, baseURL: string | undefined) {
  const unexpected: string[] = [];
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (
      url.origin === baseURL &&
      ['document', 'image', 'stylesheet', 'font', 'script'].includes(route.request().resourceType())
    ) {
      return route.continue();
    }
    unexpected.push(url.href);
    return route.abort();
  });
  page.on('response', (response) => {
    if (!response.ok()) unexpected.push(response.url());
  });
  return unexpected;
}

test('a visitor can explore the static preview with customer hosting offline', async ({
  page,
  baseURL,
}) => {
  const unexpected = await restrictToPreview(page, baseURL);
  await page.goto('/');
  await page.locator('#features summary').first().click();
  await expect(page.getByRole('link', { name: 'Enlarge Rent payments' })).toBeVisible();
  await expect
    .poll(() =>
      page.locator('figure img').evaluate((img) => (img as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0);
  await expect(page.locator('h1')).toHaveText('Property management. Accounting you can trust.');
  await expect(page.locator('#pricing')).toContainText(
    'Pricing is being finalized. Request a walkthrough to discuss your portfolio.',
  );
  await expect(page.getByRole('link', { name: 'Demo sign-in' })).toHaveAttribute(
    'href',
    'https://demo.leasebook.io/',
  );
  await expect(page.locator('form, input, iframe')).toHaveCount(0);
  await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);
  expect(await page.content()).not.toContain('hello@leasebook.io');
  await expect(page.locator('#contact')).toContainText('Inquiries are closed');
  await expect(page.locator('body')).not.toContainText('Turnstile');
  expect(unexpected).toEqual([]);
});

const apex = 'https://leasebook.io';
const demo = 'https://demo.leasebook.io';

function website(baseURL: string | undefined, queueProducers: string[]) {
  return new Miniflare(
    convertV4MiniflareOptions({
      modules: [
        { type: 'ESModule', path: 'site/worker.mjs' },
        { type: 'ESModule', path: 'site/delivery.mjs' },
      ],
      compatibilityDate: '2026-06-01',
      durableObjects: { Limit: 'Limit', Delivery: 'Delivery' },
      queueProducers,
      bindings: {
        OPEN: 'yes',
        SITE_KEY: 'test',
        SECRET: 'secret',
        WEBSITE_FROM: 'tour@website.example.org',
        WEBSITE_KEY: 'test',
        WEBHOOK_SECRET: 'whsec_AQID',
        ALERT_URL: 'https://alerts.example.org/',
      },
      serviceBindings: {
        ASSETS: async (request) => {
          const asset = await fetch(baseURL + new URL(request.url).pathname);
          return new Response(asset.body, {
            headers: { 'Content-Type': asset.headers.get('content-type')! },
          });
        },
      },
    }),
  );
}

async function serveWebsite(page: Page, mf: Miniflare, published = () => true) {
  // Only the local Worker and the preview server handle these requests.
  await page.context().setOffline(true);
  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === demo || (url.origin === apex && !published()))
      return route.fulfill({ body: 'Previous application', contentType: 'text/plain' });
    if (url.origin !== apex) return route.abort();
    const response = await mf.dispatchFetch(url.href, {
      method: request.method(),
      headers: { ...request.headers(), 'cf-connecting-ip': '192.0.2.1' },
      body: request.postData() ?? undefined,
      redirect: 'manual',
    });
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: Buffer.from(await response.arrayBuffer()),
    });
  });
}

test('email-only contact offers a keyboard link and privacy guidance without a form', async ({
  page,
  baseURL,
}) => {
  const mf = website(baseURL, []);
  try {
    await serveWebsite(page, mf);
    for (const width of [375, 1440]) {
      await page.setViewportSize({ width, height: 820 });
      await page.goto(apex);
      await page.getByRole('link', { name: 'Request a walkthrough' }).click();
      await page.keyboard.press('Tab');
      const contact = page.locator('#contact');
      const email = contact.getByRole('link', { name: 'hello@leasebook.io', exact: true });
      await expect(email).toBeFocused();
      await expect(email).toHaveAttribute('href', 'mailto:hello@leasebook.io');
      await email.selectText();
      expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(
        'hello@leasebook.io',
      );
      await expect(page.locator('form, input, iframe')).toHaveCount(0);
      await expect(
        page.getByRole('link', { name: /sign up|register|create account/i }),
      ).toHaveCount(0);
      await expect(contact).not.toContainText('Inquiries are closed');
      await expect(contact.getByText('tenant records, banking information')).toBeVisible();
      await expect(contact.getByText('12 months after the last meaningful contact')).toBeVisible();
      await expect(contact.getByText('Email us to request deletion')).toBeVisible();
      await expect(page.locator('body')).not.toContainText('Turnstile');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
  } finally {
    await mf.dispose();
  }
});

test('a failed request keeps the form accessible for retry and direct contact', async ({
  page,
  baseURL,
}) => {
  const mf = website(baseURL, ['INBOX']);
  try {
    await page.setViewportSize({ width: 375, height: 820 });
    let published = false;
    await serveWebsite(page, mf, () => published);
    // The old www rule preserves a synthetic query. The candidate must reject it.
    const visitWww = async (path: string) =>
      published
        ? mf.dispatchFetch('https://www.leasebook.io' + path, { redirect: 'manual' })
        : Response.redirect(apex + path, 301);
    const probe = '/dashboard?probe=rollback';
    const previous = await visitWww(probe);
    expect(previous.headers.get('location')).toBe(apex + probe);
    await page.goto(apex);
    await expect(page.locator('body')).toHaveText('Previous application');
    published = true;
    // Inspect each hop without letting the browser follow a redirect onto the network.
    expect((await visitWww(probe)).status).toBe(404);
    const www = await visitWww('/dashboard');
    expect(www.headers.get('location')).toBe(apex + '/dashboard#');
    const bookmark = await mf.dispatchFetch(www.headers.get('location')!, { redirect: 'manual' });
    expect(bookmark.headers.get('location')).toBe(demo + '/login#');
    await page.goto(bookmark.headers.get('location')!);
    await expect(page.locator('body')).toHaveText('Previous application');
    await page.goto(apex + '/#contact');
    await expect(page.getByRole('link', { name: /sign up|register|create account/i })).toHaveCount(
      0,
    );
    await expect(page.getByLabel('Business email')).toBeVisible();
    await expect(page.getByRole('form').getByText('Cloudflare Turnstile')).toBeVisible();
    await expect(page.locator('#contact').getByText('Email us to request deletion')).toBeVisible();
    await page.getByLabel('Name', { exact: true }).fill('Sam');
    await page.getByLabel('Business email').fill('sam@example.org');
    await page.getByLabel('Company').fill('Example');
    await page.getByLabel('Approximate managed units').selectOption('Unsure');
    await expect(page.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute(
      'href',
      '#privacy',
    );
    await page.route('**/api/walkthrough', (route) => route.fulfill({ status: 503 }), { times: 1 });
    await page.getByRole('button', { name: 'Send request' }).click();
    await expect(page.getByRole('status')).toBeFocused();
    await expect(page.getByRole('status')).toContainText('couldn’t confirm');
    await expect(page.getByLabel('Business email')).toHaveValue('sam@example.org');
    await expect(page.getByRole('link', { name: 'hello@leasebook.io' })).toHaveAttribute(
      'href',
      'mailto:hello@leasebook.io',
    );
    expect(
      (await new AxeBuilder({ page }).include('#contact').withTags(['wcag2a', 'wcag2aa']).analyze())
        .violations,
    ).toEqual([]);
    await page.clock.install();
    await page.route(
      '**/api/walkthrough',
      (route) => route.fulfill({ status: 403, json: { siteKey: 'test' } }),
      { times: 1 },
    );
    await page.route('https://challenges.cloudflare.com/**', () => {});
    const challenge = page.waitForRequest('https://challenges.cloudflare.com/**');
    await page.getByRole('button', { name: 'Try again' }).press('Enter');
    await challenge;
    await page.clock.fastForward(16000);
    await expect(page.getByRole('button', { name: 'Try again' })).toBeEnabled();
    await expect(page.getByLabel('Business email')).toHaveValue('sam@example.org');
    await page.getByRole('button', { name: 'Try again' }).press('Enter');
    await expect(page.getByRole('status')).toContainText('Reference');
    await expect(page.getByRole('form')).toBeHidden();
    published = false;
    const restored = await visitWww(probe);
    expect(restored.status).toBe(previous.status);
    expect(restored.headers.get('location')).toBe(previous.headers.get('location'));
    for (const origin of [apex, demo]) {
      await page.goto(origin);
      await expect(page.locator('body')).toHaveText('Previous application');
    }
  } finally {
    await mf.dispose();
  }
});

test('a saved bookmark reaches fresh demo sign-in without its fragment or referrer', async ({
  playwright,
}) => {
  const site = edge(afterSwitch, true);
  // Real redirects, followed by a browser that can only resolve the local edge.
  const local = '127.0.0.1:' + (await site.ready).port;
  const browser = await playwright.chromium.launch({
    args: [
      '--host-resolver-rules=' +
        ['leasebook.io', '*.leasebook.io'].map((host) => `MAP ${host} ${local}`).join(', ') +
        ', MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      '--ignore-certificate-errors',
    ],
  });
  try {
    const page = await browser.newPage();
    // A host-only session from the previous application. The browser keeps it to its own host, so
    // its absence below is about separate hostnames, not about the Worker.
    await page.context().addCookies(
      [apex, 'https://www.leasebook.io'].map((url) => ({
        name: 'LeaseBook.Auth',
        value: 'synthetic',
        url,
      })),
    );
    for (const bookmark of [apex, 'https://www.leasebook.io']) {
      // This page sets no referrer policy of its own, so only the Worker's can apply.
      await page.goto('https://other.leasebook.io/');
      await page.evaluate((url) => {
        location.href = url;
      }, bookmark + '/owners#synthetic-fragment');
      await page.waitForURL(demo + '/login**');
      expect(page.url()).toBe(demo + '/login#');
      expect(await page.evaluate(() => [location.hash, document.referrer])).toEqual(['', '']);
    }
    expect(site.demo.filter(({ url }) => url.endsWith('/login'))).toEqual(
      Array(2).fill({ url: demo + '/login', cookie: null, referrer: null }),
    );
    expect(site.books).toEqual([]);
  } finally {
    await browser.close();
    await site.dispose();
  }
});

for (const width of [375, 1440]) {
  test(`keyboard tour at ${width}px`, async ({ page, baseURL }) => {
    const unexpected = await restrictToPreview(page, baseURL);
    await page.setViewportSize({ width, height: 820 });
    await page.goto('/');
    await page.screenshot({ path: test.info().outputPath('preview.png') });
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(results.violations).toEqual([]);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Explore features' })).toBeFocused();
    await page.keyboard.press('Enter');
    for (const name of [
      'Rent payments',
      'Trust accounting',
      'Bank reconciliation',
      'Owner statements',
      'Security deposits',
      'Properties and tenants',
      'AppFolio CSV imports',
    ]) {
      await page.keyboard.press('Tab');
      await expect(page.locator('summary').filter({ hasText: name })).toBeFocused();
      await page.keyboard.press('Enter');
      await page.keyboard.press('Tab');
      const link = page.getByRole('link', { name: 'Enlarge ' + name });
      await expect(link).toBeFocused();
      const image = link.locator('img');
      await expect
        .poll(() => image.evaluate((img) => (img as HTMLImageElement).naturalWidth))
        .toBeGreaterThan(0);
      expect(await link.getAttribute('href')).toBe(await image.getAttribute('src'));
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
    for (const [name, target] of [
      ['Pricing', '#pricing'],
      ['FAQ', '#faq'],
      ['About', '#about'],
      ['Contact', '#contact'],
      ['Privacy', '#privacy'],
      ['Terms', '#terms'],
      ['Request a walkthrough', '#contact'],
    ] as const) {
      const link = page.getByRole('link', { name, exact: true }).first();
      await link.click();
      await expect(page).toHaveURL('/' + target);
      await expect(page.locator(target)).toBeInViewport();
    }
    expect(unexpected).toEqual([]);
  });
}
