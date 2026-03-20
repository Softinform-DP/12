import { test, expect } from '@playwright/test';

test.describe('Calculator', () => {
  test.beforeEach(async ({ page }) => {
    // Skip onboarding
    await page.addInitScript(() => {
      localStorage.setItem('graincheck_onboarding_completed', 'true');
    });
    await page.goto('/');
  });

  test('displays calculator form', async ({ page }) => {
    await expect(page.locator('text=Вологість фактична')).toBeVisible();
    await expect(page.locator('text=Фізична вага')).toBeVisible();
  });

  test('calculates credited weight', async ({ page }) => {
    // Fill in humidity
    const inputs = page.locator('.form-input');
    await inputs.nth(0).fill('16');  // input humidity
    await inputs.nth(1).fill('14');  // base humidity
    await inputs.nth(2).fill('3');   // input mixin
    await inputs.nth(3).fill('1');   // base mixin
    await inputs.nth(4).fill('100'); // weight

    // Result should appear
    await expect(page.locator('text=95.700')).toBeVisible({ timeout: 5000 });
  });

  test('shows total cost when rates are filled', async ({ page }) => {
    const inputs = page.locator('.form-input');
    await inputs.nth(0).fill('16');
    await inputs.nth(1).fill('14');
    await inputs.nth(2).fill('3');
    await inputs.nth(3).fill('1');
    await inputs.nth(4).fill('100');
    // Storage time
    await inputs.nth(5).fill('30');
    // Rates - need to scroll down first
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(300);

    // Fill loading rate
    const rateInputs = page.locator('.form-input');
    await rateInputs.nth(6).fill('50');  // loading rate

    // Check that loading cost appears
    await expect(page.locator('text=5000')).toBeVisible({ timeout: 5000 });
  });

  test('reset clears all fields', async ({ page }) => {
    const inputs = page.locator('.form-input');
    await inputs.nth(0).fill('16');
    await inputs.nth(1).fill('14');
    await inputs.nth(2).fill('3');
    await inputs.nth(3).fill('1');
    await inputs.nth(4).fill('100');

    // Wait for results
    await expect(page.locator('text=95.700')).toBeVisible({ timeout: 5000 });

    // Click reset
    await page.click('text=Очистити');

    // Results should be gone
    await expect(page.locator('text=95.700')).not.toBeVisible();
  });
});
