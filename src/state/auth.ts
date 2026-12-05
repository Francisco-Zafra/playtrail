import { useEffect, useState } from 'react';
import {
  GoogleAuthProvider,
  browserLocalPersistence,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { firebaseConfigured, getFirebaseAuth } from '../data/firebase';

export type AuthState = { status: 'loading' } | { status: 'signedOut' } | { status: 'signedIn'; user: User };

export function useAuth(): AuthState {
  const [state, setState] = useState<AuthState>(firebaseConfigured ? { status: 'loading' } : { status: 'signedOut' });
  useEffect(() => {
    if (!firebaseConfigured) return;
    return onAuthStateChanged(getFirebaseAuth(), (user) => setState(user ? { status: 'signedIn', user } : { status: 'signedOut' }));
  }, []);
  return state;
}

export async function signInWithGoogle() {
  const auth = getFirebaseAuth();
  // La sesión persiste entre recargas y cierres del navegador hasta cerrar sesión.
  await setPersistence(auth, browserLocalPersistence);
  await signInWithPopup(auth, new GoogleAuthProvider());
}

export async function signOutUser() {
  await signOut(getFirebaseAuth());
}
