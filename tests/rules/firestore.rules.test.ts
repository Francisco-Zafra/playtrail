/**
 * Pruebas de reglas de Firestore. Se ejecutan contra el emulador:  npm run test:rules
 */
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteDoc, doc, getDoc, getDocs, collection, serverTimestamp, setDoc, Timestamp, updateDoc } from 'firebase/firestore';

import { makeManualGame } from '../../src/catalog/manual';

let env: RulesTestEnvironment;

const game = {
  id: 'wd-Q1',
  title: 'Hollow Knight',
  coverUrl: null,
  backdropUrl: null,
  genres: ['Metroidvania'],
  tags: [],
  developers: [],
  description: null,
  releaseDate: '2017',
  estimatedHours: null,
  platforms: [],
  externalIds: { wikidataId: 'Q1' },
  source: 'wikidata',
  fetchedAt: '2026-12-05T10:00:00.000Z',
};
const valid = () => ({
  gameId: 'wd-Q1',
  status: 'backlog',
  rating: null,
  hoursPlayed: null,
  priority: 'medium',
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
  game,
});

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-playtrail',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  });
});
afterAll(async () => env?.cleanup());
beforeEach(async () => env.clearFirestore());

const alice = () => env.authenticatedContext('alice').firestore();
const bob = () => env.authenticatedContext('bob').firestore();
const anon = () => env.unauthenticatedContext().firestore();

async function seedAlice() {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'users/alice/library/wd-Q1'), { ...valid(), createdAt: Timestamp.now(), updatedAt: Timestamp.now() });
    await setDoc(doc(ctx.firestore(), 'users/alice/settings/preferences'), { theme: 'dark' });
  });
}

describe('aislamiento por usuario', () => {
  it('el propio usuario crea, lee, edita y borra', async () => {
    const db = alice();
    await assertSucceeds(setDoc(doc(db, 'users/alice/library/wd-Q1'), valid()));
    await assertSucceeds(getDoc(doc(db, 'users/alice/library/wd-Q1')));
    await assertSucceeds(getDocs(collection(db, 'users/alice/library')));
    await assertSucceeds(updateDoc(doc(db, 'users/alice/library/wd-Q1'), { status: 'abandoned', rating: 4, updatedAt: serverTimestamp() }));
    await assertSucceeds(deleteDoc(doc(db, 'users/alice/library/wd-Q1')));
  });

  it('B no puede leer ni modificar la biblioteca de A', async () => {
    await seedAlice();
    const db = bob();
    await assertFails(getDoc(doc(db, 'users/alice/library/wd-Q1')));
    await assertFails(getDocs(collection(db, 'users/alice/library')));
    await assertFails(updateDoc(doc(db, 'users/alice/library/wd-Q1'), { rating: 1, updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(doc(db, 'users/alice/library/wd-Q1')));
    await assertFails(setDoc(doc(db, 'users/alice/library/wd-Q2'), { ...valid(), gameId: 'wd-Q2', game: { ...game, id: 'wd-Q2' } }));
    await assertFails(getDoc(doc(db, 'users/alice/settings/preferences')));
  });

  it('sin sesión se rechaza todo', async () => {
    await seedAlice();
    const db = anon();
    await assertFails(getDoc(doc(db, 'users/alice/library/wd-Q1')));
    await assertFails(setDoc(doc(db, 'users/alice/library/wd-Q9'), valid()));
    await assertFails(getDoc(doc(db, 'users/alice/settings/preferences')));
  });

  it('no hay catálogo global escribible ni otras rutas', async () => {
    const db = alice();
    await assertFails(setDoc(doc(db, 'games/wd-Q1'), game));
    await assertFails(getDoc(doc(db, 'games/wd-Q1')));
    await assertFails(setDoc(doc(db, 'users/alice'), { x: 1 }));
    await assertFails(setDoc(doc(db, 'users/alice/other/x'), { x: 1 }));
  });
});

describe('validación de la biblioteca', () => {
  const put = (data: Record<string, unknown>, id = 'wd-Q1') => setDoc(doc(alice(), `users/alice/library/${id}`), data);

  it('rechaza valores fuera de rango', async () => {
    await assertFails(put({ ...valid(), status: 'wishlist' }));
    await assertFails(put({ ...valid(), rating: 0 }));
    await assertFails(put({ ...valid(), rating: 6 }));
    await assertFails(put({ ...valid(), rating: 3.5 }));
    await assertFails(put({ ...valid(), hoursPlayed: -1 }));
    await assertFails(put({ ...valid(), priority: 'urgent' }));
  });

  it('rechaza campos extra o ausentes', async () => {
    await assertFails(put({ ...valid(), admin: true }));
    const { priority: _p, ...missing } = valid();
    await assertFails(put(missing));
    await assertFails(put({ ...valid(), game: { ...game, extra: 1 } }));
  });

  it('el id del documento debe coincidir con el juego', async () => {
    await assertFails(put(valid(), 'wd-Q2'));
  });

  it('rechaza fechas manipuladas', async () => {
    await assertFails(put({ ...valid(), updatedAt: Timestamp.fromMillis(0) }));
    await assertFails(put({ ...valid(), createdAt: Timestamp.fromMillis(Date.now() + 86400000) }));
    // Restaurar con la fecha de alta original (deshacer) está permitido.
    await assertSucceeds(put({ ...valid(), createdAt: Timestamp.fromMillis(Date.parse('2024-01-01')) }));
  });

  it('acepta un alta manual en curso sin prioridad', async () => {
    const g = makeManualGame({ title: 'Stupid Never Dies' });
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/library/' + g.id), { ...valid(), gameId: g.id, status: 'playing', priority: null, game: g }));
  });

  it('acepta un juego de RAWG con todos los metadatos', async () => {
    const id = 'rawg-9767';
    await assertSucceeds(
      setDoc(doc(alice(), 'users/alice/library/' + id), {
        ...valid(),
        gameId: id,
        game: { ...game, id, genres: ['A', 'B', 'C'], tags: ['t1', 't2', 't3', 't4', 't5'], developers: ['D'], description: 'Texto '.repeat(200), backdropUrl: 'https://media.rawg.io/x.jpg', source: 'rawg', platforms: ['PC', 'PS5', 'Switch'], externalIds: { steamAppId: '367520', rawgId: '9767', rawgSlug: 'hollow-knight' } },
      }),
    );
  });

  it('rechaza carátulas que no sean https y descripciones enormes', async () => {
    await assertFails(put({ ...valid(), game: { ...game, coverUrl: 'javascript:alert(1)' } }));
    await assertFails(put({ ...valid(), game: { ...game, backdropUrl: 'http://x/y.jpg' } }));
    await assertFails(put({ ...valid(), game: { ...game, description: 'x'.repeat(4001) } }));
  });

  it('tras el alta, metadatos y fecha de alta son inmutables', async () => {
    await seedAlice();
    const ref = doc(alice(), 'users/alice/library/wd-Q1');
    await assertFails(updateDoc(ref, { 'game.title': 'Otro', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { createdAt: Timestamp.fromMillis(0), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { rating: 3 })); // sin updatedAt
    await assertSucceeds(updateDoc(ref, { rating: null, hoursPlayed: 12.5, updatedAt: serverTimestamp() }));
  });
});

describe('preferencias', () => {
  const prefs = { theme: 'dark', palette: 'calido', sort: 'title', status: 'all', genre: '', priority: '', rating: 'none', collapsed: { completed: true } };
  it('el propio usuario guarda preferencias válidas', async () => {
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/settings/preferences'), { ...prefs, updatedAt: serverTimestamp() }));
  });
  it('rechaza valores desconocidos u otros documentos', async () => {
    await assertFails(setDoc(doc(alice(), 'users/alice/settings/preferences'), { ...prefs, theme: 'neon', updatedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(alice(), 'users/alice/settings/other'), { ...prefs, updatedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(bob(), 'users/alice/settings/preferences'), { ...prefs, updatedAt: serverTimestamp() }));
  });
});
