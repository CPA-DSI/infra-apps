import { rejeterReponseHtml, API_INJOIGNABLE_MESSAGE } from './client';

test('une page HTML à la place des données est refusée avec un message clair', async () => {
  const reponse = { status: 200, headers: { 'content-type': 'text/html; charset=UTF-8' }, data: '<!doctype html>', config: { url: '/auth/me' } };
  await expect(rejeterReponseHtml(reponse)).rejects.toMatchObject({
    message: API_INJOIGNABLE_MESSAGE,
    response: { status: 200, data: { error: API_INJOIGNABLE_MESSAGE } },
  });
});

test('une réponse JSON passe sans changement', () => {
  const reponse = { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' }, data: [] };
  expect(rejeterReponseHtml(reponse)).toBe(reponse);
});

test('un fichier téléchargé (PDF, Excel) passe sans changement', () => {
  const reponse = { status: 200, headers: { 'content-type': 'application/pdf' }, data: new Blob() };
  expect(rejeterReponseHtml(reponse)).toBe(reponse);
});
