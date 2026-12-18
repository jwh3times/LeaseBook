import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('a visitor can explore the static preview with customer hosting offline', async ({
  page,
  baseURL,
}) => {
  const unexpected: string[] = [];
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (
      url.origin === baseURL &&
      ['document', 'image', 'stylesheet', 'font'].includes(route.request().resourceType())
    ) {
      return route.continue();
    }
    unexpected.push(url.href);
    return route.abort();
  });
  page.on('response', (response) => {
    if (!response.ok()) unexpected.push(response.url());
  });
  await page.goto('/');
  await page.locator('#features summary').first().click();
  await expect(page.getByRole('link', { name: 'Enlarge Rent payments' })).toBeVisible();
  await expect(page.locator('figure img')).toHaveJSProperty('naturalWidth', 1360);
  await expect(page.locator('h1')).toHaveText('Property management. Accounting you can trust.');
  await expect(page.locator('#pricing')).toContainText(
    'Pricing is being finalized. Request a walkthrough to discuss your portfolio.',
  );
  await expect(page.getByRole('link', { name: 'Demo sign-in' })).toHaveAttribute(
    'href',
    'https://demo.leasebook.io/',
  );
  await expect(page.locator('form, input, iframe')).toHaveCount(0);
  expect(unexpected).toEqual([]);
});

for (const width of [375, 1440]) {
  test(`keyboard tour at ${width}px`, async ({ page }) => {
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
    for (const name of [
      'Pricing',
      'FAQ',
      'About',
      'Contact',
      'Privacy',
      'Terms',
      'Request a walkthrough',
    ]) {
      const link = page.getByRole('link', { name, exact: true }).first();
      await link.click();
      await expect(page.locator((await link.getAttribute('href')) ?? '')).toBeInViewport();
    }
  });
}
