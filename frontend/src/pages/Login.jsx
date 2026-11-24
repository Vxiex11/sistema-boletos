/** RF-02 Inicio de sesión (JWT ES256 + refresh rotativo), RF-18 bloqueo por intentos. */
import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { errorMessage } from '../api/client.js';
import { Button, Notice, TagLine } from '../components/ui.jsx';
import AuthAside from './AuthAside.jsx';

export function homeFor(role) {
  if (role === 'staff') return '/staff/escaner';
  if (role === 'admin') return '/admin';
  return '/';
}

function safeNext(next) {
  // Solo rutas internas: evita redirecciones abiertas (`?next=https://otro.sitio`).
  return next && next.startsWith('/') && !next.startsWith('//') ? next : null;
}

export default function Login() {
  const { login, isAuthenticated, role } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const next = safeNext(params.get('next'));

  if (isAuthenticated && !loading) return <Navigate to={next || homeFor(role)} replace />;

  const onSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const user = await login(email.trim(), password);
      navigate(next || homeFor(user?.role), { replace: true });
    } catch (err) {
      const msg =
        err.status === 401
          ? 'Correo o contraseña incorrectos.'
          : err.status === 423
            ? 'Cuenta bloqueada por demasiados intentos fallidos. Intenta de nuevo en 15 minutos.'
            : err.status === 403
              ? 'Esta cuenta está desactivada. Contacta a un administrador.'
              : errorMessage(err);
      setError({ msg, kind: err.status === 423 ? 'amber' : 'error' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="page auth-page">
      <section className="auth-card card">
        <div className="stack stack--sm">
          <TagLine>Acceso</TagLine>
          <h2>Inicia sesión</h2>
          <p className="muted">Entra para apartar asientos, pagar y ver tus boletos.</p>
        </div>
        <form className="form" onSubmit={onSubmit} noValidate>
          <div className="field">
            <label htmlFor="email">Correo</label>
            <input id="email" className="input" type="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="password">Contraseña</label>
            <input id="password" className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          {error && <Notice kind={error.kind}>{error.msg}</Notice>}
          <Button variant="primary" size="lg" block loading={loading} disabled={!email || !password}>
            Iniciar sesión
          </Button>
        </form>
        <p className="muted auth-switch">
          ¿Primera vez? <Link to={`/registro${next ? `?next=${encodeURIComponent(next)}` : ''}`}>Crea tu cuenta</Link>
        </p>
      </section>
      <AuthAside />
    </main>
  );
}
