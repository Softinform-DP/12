import { test, expect } from '@playwright/test';

test.describe('Navigation', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('graincheck_onboarding_completed', 'true');
    });
  });

  test('tab bar navigates between views', async ({ page }) => {
    await page.goto('/');

    // Navigate to elevators
    await page.click('.tab-item:nth-child(2)');
    await expect(page.locator('text=Профілі елеваторів')).toBeVisible();

    // Navigate to history
    await page.click('.tab-item:nth-child(3)');
    await expect(page.locator('text=Історія розрахунків')).toBeVisible();

    // Navigate to settings
    await page.click('.tab-item:nth-child(4)');
    await expect(page.locator('text=Налаштування')).toBeVisible();

    // Back to calculator
    await page.click('.tab-item:nth-child(1)');
    await expect(page.locator('text=Вхідні параметри')).toBeVisible();
  });
});
