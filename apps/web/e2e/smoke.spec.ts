import { test, expect } from '@playwright/test';

test.describe('RouteSphere smoke', () => {
  test('login page renders and demo accounts fill the form', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await expect(page.getByLabel('Email')).toHaveValue('dispatcher@routesphere.test');

    await page.getByRole('button', { name: 'Driver' }).click();
    await expect(page.getByLabel('Email')).toHaveValue('driver@routesphere.test');
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  });

  test('unauthenticated dashboard redirects to login', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  });

  test('public tracking page renders the lookup form', async ({ page }) => {
    await page.goto('/track');
    await expect(page.getByRole('heading', { name: 'Track your delivery' })).toBeVisible();
    await expect(page.getByLabel('Reference')).toBeVisible();
    await expect(page.getByLabel('Phone last 4')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Track' })).toBeVisible();
  });

  test('unknown tracking reference surfaces a safe error', async ({ page }) => {
    await page.goto('/track');
    await page.getByLabel('Reference').fill('RS-2026-999999');
    await page.getByLabel('Phone last 4').fill('0000');
    await page.getByRole('button', { name: 'Track' }).click();
    await expect(page.getByRole('alert')).toBeVisible({ timeout: 15_000 });
  });
});
