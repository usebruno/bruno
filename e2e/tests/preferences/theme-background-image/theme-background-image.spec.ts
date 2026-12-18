import { test, expect } from '../../../playwright';

test.describe('Theme background image', () => {
  test.afterEach(async ({ page }) => {
    // Theme choices persist in localStorage for the worker's app, so put the defaults back.
    await page.evaluate(() => {
      localStorage.setItem('bruno.theme', JSON.stringify('system'));
      localStorage.setItem('bruno.themeVariantDark', JSON.stringify('dark'));
      localStorage.removeItem('bruno.themeBackgroundImage');
    });
  });

  test('shows a theme background image and lets the user turn it off', async ({ page }) => {
    const overlay = page.getByTestId('theme-background-image');
    const toggle = page.getByTestId('theme-background-image-toggle');

    await test.step('Open Preferences > Themes and pick Candy Cane Snowfall', async () => {
      await page.getByLabel('Open Preferences').click();
      await page.getByRole('tab', { name: 'Themes' }).click();
      await page.getByRole('button', { name: 'Dark', exact: true }).click();
      await page.getByTestId('theme-variant-candy-cane-snowfall').click();
    });

    await test.step('The background image renders without blocking clicks', async () => {
      await expect(overlay).toBeAttached();
      await expect(overlay).toHaveAttribute('aria-hidden', 'true');
      await expect(overlay).toHaveCSS('pointer-events', 'none');
    });

    await test.step('Turning the toggle off removes the image', async () => {
      await toggle.locator('label').click();
      await expect(overlay).toHaveCount(0);
    });

    await test.step('Themes without an image show neither the image nor the toggle', async () => {
      await toggle.locator('label').click();
      await expect(overlay).toBeAttached();
      await page.getByTestId('theme-variant-dracula').click();
      await expect(overlay).toHaveCount(0);
      await expect(toggle).toHaveCount(0);
    });
  });
});
