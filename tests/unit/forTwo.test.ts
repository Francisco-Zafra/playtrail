import { expect, it } from 'vitest';
import { parseBackup, parseEntry, serializeBackup } from '../../src/data/libraryFile';
import { entry } from './fixtures';

it('la marca «Para dos» se conserva al guardar y en las copias', () => {
  const marked = entry({ forTwo: true });
  expect(parseBackup(serializeBackup([marked])).entries[0].forTwo).toBe(true);
  expect(parseEntry({ ...marked, forTwo: 'sí' })).not.toHaveProperty('forTwo');
  expect(parseEntry(entry())).not.toHaveProperty('forTwo');
});
