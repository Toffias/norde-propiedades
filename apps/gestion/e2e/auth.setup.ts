import { expect, test as setup } from '@playwright/test';

import { NOTICES_SHOWN_DAY_KEY } from '../src/features/shell/notifications';
import { totpCode } from './support/totp';
import { ROLES, seedUser, storageStateFor } from './support/users';

// Una sesión por rol, una sola vez por corrida: los specs reusan estas sesiones en lugar de ingresar
// cada vez.
for (const role of ROLES) {
  setup(`ingresa como ${role}`, async ({ page }) => {
    const user = seedUser(role);
    await page.goto('/ingresar');
    await page.getByLabel('Email', { exact: true }).fill(user.email);
    await page.getByLabel('Contraseña', { exact: true }).fill(user.password);
    await page.getByRole('button', { name: 'Ingresar' }).click();

    // El administrador no usa el panel sin verificación en dos pasos (ADR 0063): la base e2e nace
    // sin ella, así que la activa con la app autenticadora, como lo haría una persona.
    if (role === 'admin') {
      await expect(
        page.getByRole('heading', { name: 'Activá la verificación en dos pasos' }),
      ).toBeVisible({ timeout: 60_000 });
      await page.getByRole('button', { name: 'Usar una app autenticadora' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel('Contraseña', { exact: true }).fill(user.password);
      await dialog.getByRole('button', { name: 'Continuar' }).click();
      const manualKey = await dialog.locator('.select-all.font-mono').textContent();
      await dialog.getByLabel('Código de la app').fill(totpCode(manualKey ?? ''));
      await dialog.getByRole('button', { name: 'Activar' }).click();
      await dialog.getByRole('button', { name: 'Ya los guardé' }).click();
    }

    // Es la primera pantalla del panel: con `next dev` y sin caché, compilarla lleva más tiempo.
    await expect(page.getByRole('heading', { name: 'Inicio', level: 1 })).toBeVisible({
      timeout: 60_000,
    });
    // La campana se abre sola la primera vez del día si hay avisos (#272), y otros specs le
    // asignan cosas a cada rol en paralelo: se marca como ya mostrada hoy para que no tape la
    // pantalla según el orden de los tests. El navegador usa el huso de Buenos Aires (config).
    await page.evaluate((key) => {
      window.localStorage.setItem(key, new Date().toLocaleDateString('en-CA'));
    }, NOTICES_SHOWN_DAY_KEY);
    await page.context().storageState({ path: storageStateFor(role) });
  });
}
