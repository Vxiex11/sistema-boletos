import { TagLine } from '../components/ui.jsx';

/** Panel lateral de las páginas de acceso: qué protege la cuenta (RF-02, RF-03, RF-07). */
export default function AuthAside() {
  return (
    <aside className="auth-aside" aria-label="Cómo se protege tu cuenta">
      <TagLine>Tu cuenta</TagLine>
      <ul className="auth-aside__list">
        <li>
          <strong>Contraseña con Argon2id</strong>
          <span>El servidor guarda un hash con 64 MiB de memoria por intento: adivinarla por fuerza bruta es carísimo.</span>
        </li>
        <li>
          <strong>Sesión de 15 minutos</strong>
          <span>Tu acceso es un JWT firmado con ES256. Se renueva solo, con un refresh token que cambia en cada uso.</span>
        </li>
        <li>
          <strong>Detección de robo de sesión</strong>
          <span>Si alguien reutiliza un refresh token viejo, se cierran todas las sesiones de esa familia.</span>
        </li>
        <li>
          <strong>Bloqueo tras 5 intentos</strong>
          <span>Cinco contraseñas erróneas seguidas bloquean la cuenta 15 minutos y quedan en la bitácora.</span>
        </li>
      </ul>
    </aside>
  );
}
