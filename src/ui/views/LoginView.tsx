import { useState } from 'react';
import { firebaseConfigured } from '../../data/firebase';
import { signInWithGoogle } from '../../state/auth';
import { Logo } from '../components/primitives';

export function LoginView() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await signInWithGoogle();
    } catch (e) {
      const code = (e as { code?: string }).code ?? '';
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request')
        setError(code === 'auth/unauthorized-domain' ? 'Este dominio no está autorizado en Firebase Authentication.' : 'No se pudo iniciar sesión. Inténtalo de nuevo.');
      setBusy(false);
    }
  };

  return (
    <main className="login">
      <div className="box">
        <div className="covers" aria-hidden="true">
          <span />
          <span style={{ opacity: 0.7 }} />
          <span style={{ opacity: 0.4 }} />
        </div>
        <span className="brand">
          <Logo />
          <span>Playtrail</span>
        </span>
        <h1>Tu biblioteca de videojuegos</h1>
        <p>Lo que estás jugando, lo pendiente y lo terminado, en un solo sitio. Tu biblioteca es privada y solo tú puedes verla.</p>
        {firebaseConfigured ? (
          <button type="button" className="primary googlebtn" onClick={() => void go()} disabled={busy}>
            {busy ? 'Abriendo Google…' : 'Continuar con Google'}
          </button>
        ) : (
          <p role="alert" className="hint error" style={{ margin: 0 }}>
            Falta la configuración de Firebase. Copia .env.example como .env.local y rellénalo (ver README).
          </p>
        )}
        {error && (
          <p role="alert" className="hint error" style={{ margin: 0 }}>
            {error}
          </p>
        )}
      </div>
    </main>
  );
}
