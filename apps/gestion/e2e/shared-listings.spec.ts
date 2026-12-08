import { expect, test } from '@playwright/test';

import { createContact, openContactTab } from './support/clients';
import { storageStateFor } from './support/users';

// Envíos de propiedades a un contacto (#104) con la sesión del administrador: se destaca una
// propiedad del seed (publicada en la web) desde Ofrecer, se envía por WhatsApp y la destacada queda
// marcada como enviada. Los links vencen solos: no se revocan desde la ficha.

test.use({ storageState: storageStateFor('admin') });

test('envía una destacada por WhatsApp y queda marcada como enviada', async ({ page, context }) => {
  // El link `wa.me` no sale a internet: se responde acá.
  await context.route(/^https:\/\/wa\.me\//, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<p>WhatsApp</p>' }),
  );
  const contact = await createContact(page);

  // Ofrecer está debajo de las destacadas, en la misma pestaña.
  await openContactTab(page, 'Destacadas');
  await page.getByLabel('Buscar propiedades').fill('P-001');
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect(page).toHaveURL(/offerQ=P-001/);
  await page.getByRole('button', { name: 'Destacar P-001 para este contacto' }).click();
  await expect(page.getByText('P-001 destacada')).toBeVisible();

  const featured = page.getByRole('table', { name: 'Propiedades destacadas' });
  const row = featured.getByRole('row').filter({ hasText: 'P-001' });
  await expect(row.getByText('No', { exact: true })).toBeVisible();

  await row.getByRole('button', { name: 'Enviar por WhatsApp' }).click();
  const dialog = page.getByRole('dialog', { name: 'Enviar P-001' });
  await expect(dialog.getByLabel('Mensaje')).toHaveValue(/Te comparto/);
  const popup = page.waitForEvent('popup');
  await dialog.getByRole('button', { name: 'Abrir WhatsApp' }).click();

  const whatsapp = await popup;
  await expect(whatsapp).toHaveURL(/^https:\/\/wa\.me\/549\d+\?text=/);
  const text = decodeURIComponent(new URL(whatsapp.url()).searchParams.get('text') ?? '');
  expect(text).toMatch(/\/e\/[A-Za-z0-9_-]{43}$/);
  await whatsapp.close();

  await expect(row.getByText('Sí', { exact: true })).toBeVisible();
  await expect(row.getByLabel('Por WhatsApp', { exact: true })).toBeVisible();
  await expect(row.getByLabel('Por email', { exact: true })).toHaveCount(0);

  await openContactTab(page, 'Actividad');
  await expect(
    page
      .getByRole('table', { name: 'Actividad del contacto' })
      .getByText('Se le enviaron una propiedad por WhatsApp'),
  ).toBeVisible();
  expect(contact.id).toMatch(/[0-9a-f-]{36}/);
});
