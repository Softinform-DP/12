import { test, expect } from '@playwright/test';

test.describe('Onboarding', () => {
  test('shows onboarding on first visit', async ({ page }) => {
    await page.goto('/');
    // Should redirect to onboarding
    await expect(page.locator('text=GrainCheck')).toBeVisible();
    await expect(page.locator('text=Далі')).toBeVisible();
  });

  test('completes onboarding and goes to calculator', async ({ page }) => {
    await page.goto('/');

    // Click through slides
    await page.click('text=Далі');
    await page.waitForTimeout(400);
    await page.click('text=Далі');
    await page.waitForTimeout(400);
    // Last slide shows "Почати"
    await page.click('text=Почати');

    // Should be on calculator now
    await expect(page.locator('text=Вхідні параметри')).toBeVisible({ timeout: 5000 });
  });

  test('skips onboarding on repeat visit', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('graincheck_onboarding_completed', 'true');
    });
    await page.goto('/');
    await expect(page.locator('text=Вхідні параметри')).toBeVisible();
  });
});
