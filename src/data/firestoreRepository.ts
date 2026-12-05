import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  type DocumentData,
  type Firestore,
} from 'firebase/firestore';
import { normalizeGame } from '../domain/catalogGame';
import type { LibraryEntry, Preferences } from '../domain/types';
import { isPriority, isRating, isStatus } from '../domain/types';
import type { EntryPatch, LibraryRepository, SettingsRepository } from './repository';


const libCol = (db: Firestore, uid: string) => collection(db, 'users', uid, 'library');
const libDoc = (db: Firestore, uid: string, gameId: string) => doc(db, 'users', uid, 'library', gameId);
const prefsDoc = (db: Firestore, uid: string) => doc(db, 'users', uid, 'settings', 'preferences');

const millis = (v: unknown): number => (v instanceof Timestamp ? v.toMillis() : Date.now());

function fromDoc(d: DocumentData): LibraryEntry | null {
  if (!d || !isStatus(d.status) || !d.game || typeof d.game.title !== 'string' || typeof d.gameId !== 'string') return null;
  const game = normalizeGame(d.game, d.gameId);
  return {
    gameId: d.gameId,
    status: d.status,
    rating: isRating(d.rating) ? d.rating : null,
    hoursPlayed: typeof d.hoursPlayed === 'number' ? d.hoursPlayed : null,
    priority: isPriority(d.priority) ? d.priority : null,
    createdAt: millis(d.createdAt),
    updatedAt: millis(d.updatedAt),
    game,
  };
}

function toDoc(e: Omit<LibraryEntry, 'createdAt' | 'updatedAt'>, createdAt?: number) {
  return {
    gameId: e.gameId,
    status: e.status,
    rating: e.rating,
    hoursPlayed: e.hoursPlayed,
    priority: e.priority,
    game: e.game,
    createdAt: createdAt != null ? Timestamp.fromMillis(createdAt) : serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export class FirestoreLibraryRepository implements LibraryRepository {
  constructor(private db: Firestore) {}

  subscribe(uid: string, onChange: (entries: LibraryEntry[]) => void, onError: (e: Error) => void) {
    return onSnapshot(
      libCol(this.db, uid),
      { includeMetadataChanges: false },
      (snap) => {
        const out: LibraryEntry[] = [];
        // serverTimestamps: 'estimate' evita fechas nulas en escrituras pendientes.
        snap.forEach((d) => {
          const e = fromDoc(d.data({ serverTimestamps: 'estimate' }));
          if (e) out.push(e);
        });
        onChange(out);
      },
      onError,
    );
  }

  async add(uid: string, entry: Omit<LibraryEntry, 'createdAt' | 'updatedAt'>) {
    const ref = libDoc(this.db, uid, entry.gameId);
    // No sobrescribir: si ya existe, la interfaz debe ofrecer editarlo.
    const existing = await getDoc(ref).catch(() => null);
    if (existing?.exists()) throw new Error('Este juego ya está en tu biblioteca.');
    await setDoc(ref, toDoc(entry));
  }

  async update(uid: string, gameId: string, patch: EntryPatch) {
    await updateDoc(libDoc(this.db, uid, gameId), { ...patch, updatedAt: serverTimestamp() });
  }

  async remove(uid: string, gameId: string) {
    await deleteDoc(libDoc(this.db, uid, gameId));
  }

  async restore(uid: string, entry: LibraryEntry) {
    await setDoc(libDoc(this.db, uid, entry.gameId), toDoc(entry, entry.createdAt));
  }
}

export class FirestoreSettingsRepository implements SettingsRepository {
  constructor(private db: Firestore) {}

  async load(uid: string) {
    const snap = await getDoc(prefsDoc(this.db, uid));
    if (!snap.exists()) return null;
    const { updatedAt: _u, ...rest } = snap.data();
    return rest as Partial<Preferences>;
  }

  async save(uid: string, prefs: Preferences) {
    await setDoc(prefsDoc(this.db, uid), { ...prefs, updatedAt: serverTimestamp() });
  }
}
