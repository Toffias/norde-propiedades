import { expect, test } from '@playwright/test';

import { uniqueTag } from './support/properties';
import { storageStateFor } from './support/users';

// Sucursales (Mi empresa) con la sesión del administrador. Cada test crea la suya.

test.use({ storageState: storageStateFor('admin') });

test('al volver a editar una sucursal, el panel muestra lo que se guardó', async ({ page }) => {
  const name = `Sucursal ${uniqueTag()}`;
  await page.goto('/mi-empresa/sucursales?panel=new');
  const creating = page.getByRole('dialog', { name: 'Nueva sucursal' });
  await creating.getByLabel('Nombre').fill(name);
  await creating.getByLabel('WhatsApp').fill('11 5555-0101');
  await creating.getByRole('button', { name: 'Crear sucursal' }).click();
  await expect(page.getByText('Sucursal creada')).toBeVisible();

  const grid = page.getByRole('table', { name: 'Sucursales' });
  const row = grid.getByRole('row').filter({ hasText: name });
  await row.getByRole('button', { name: 'Editar' }).click();
  const editing = page.getByRole('dialog', { name: 'Editar sucursal' });
  await editing.getByLabel('Dirección (opcional)').fill('Av. Rivadavia 1234, CABA');
  await editing.getByLabel('Email (opcional)').fill('sucursal@example.com');
  await editing.getByLabel('Teléfono (opcional)').fill('+541146871674');
  await editing.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByText('Cambios guardados')).toBeVisible();
  await expect(editing).toBeHidden();

  // El panel se volvía a abrir con los datos de antes de guardar (vacíos), y otro "Guardar" los
  // borraba de la base.
  await row.getByRole('button', { name: 'Editar' }).click();
  await expect(editing.getByLabel('Dirección (opcional)')).toHaveValue('Av. Rivadavia 1234, CABA');
  await expect(editing.getByLabel('Email (opcional)')).toHaveValue('sucursal@example.com');
  await expect(editing.getByLabel('Teléfono (opcional)')).toHaveValue('+541146871674');

  // Y sigue igual después de recargar: quedó guardado.
  await page.reload();
  await expect(editing.getByLabel('Teléfono (opcional)')).toHaveValue('+541146871674');
  await expect(editing.getByLabel('Email (opcional)')).toHaveValue('sucursal@example.com');
});
