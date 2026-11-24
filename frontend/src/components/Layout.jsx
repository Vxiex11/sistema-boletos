import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { useOnline } from '../hooks/useNow.js';
import { ROLE_LABEL } from '../lib/format.js';
import { BrandMark, Icon } from './Icons.jsx';

/** Navegación según rol (RF-05): cada rol ve solo lo que puede usar. */
function navFor(role) {
  const cartelera = { to: '/', label: 'Cartelera', short: 'Cartelera', icon: 'ticket', end: true };
  const wallet = { to: '/wallet', label: 'Mis boletos', short: 'Boletos', icon: 'wallet' };
  const escaner = { to: '/staff/escaner', label: 'Escáner', short: 'Escáner', icon: 'scan' };
  const aforo = { to: '/staff/aforo', label: 'Aforo', short: 'Aforo', icon: 'gauge' };
  const admin = { to: '/admin', label: 'Administración', short: 'Admin', icon: 'settings' };
  const guia = { to: '/como-funciona', label: 'Cómo funciona', short: 'Guía', icon: 'book' };
  const entrar = { to: '/login', label: 'Iniciar sesión', short: 'Entrar', icon: 'user', mobileOnly: true };
  switch (role) {
    case 'admin':
      return [cartelera, admin, escaner, aforo, wallet, guia];
    case 'staff':
      return [escaner, aforo, cartelera, guia];
    case 'buyer':
    case 'organizer':
      return [cartelera, wallet, guia];
    default:
      return [cartelera, guia, entrar];
  }
}

function Header() {
  const { user, role, isAuthenticated, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const onAuthPage = pathname === '/login' || pathname === '/registro';
  const items = navFor(isAuthenticated ? role : null).filter((i) => !i.mobileOnly);

  const onLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <header className="header">
      <div className="header__inner">
        <Link to="/" className="brand" aria-label="Boletos Seguros, inicio">
          <BrandMark className="brand__mark" />
          <span>Boletos Seguros</span>
          <span className="brand__sub">ESCOM·Cripto 2</span>
        </Link>
        <nav className="nav" aria-label="Principal">
          {items.map((i) => (
            <NavLink key={i.to} to={i.to} end={i.end}>
              {i.label}
            </NavLink>
          ))}
        </nav>
        <div className="header__right">
          {isAuthenticated ? (
            <>
              <span className="user-chip" title={user?.email}>
                <span className="user-chip__name">{user?.nombre || user?.email}</span>
                <span className="user-chip__role">{ROLE_LABEL[role] || role}</span>
              </span>
              <button className="icon-btn" onClick={onLogout} title="Cerrar sesión" aria-label="Cerrar sesión">
                <Icon name="logout" />
              </button>
            </>
          ) : onAuthPage ? null : (
            <Link to="/login" className="btn btn--sm btn--primary">
              Iniciar sesión
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}

function BottomNav() {
  const { role, isAuthenticated } = useAuth();
  const items = navFor(isAuthenticated ? role : null).slice(0, 5);
  return (
    <nav className="bottom-nav" aria-label="Principal (móvil)">
      {items.map((i) => (
        <NavLink key={i.to} to={i.to} end={i.end}>
          <Icon name={i.icon} />
          <span>{i.short}</span>
        </NavLink>
      ))}
    </nav>
  );
}

export default function Layout() {
  const online = useOnline();
  const { expired, dismissExpired } = useAuth();
  const location = useLocation();
  const fullBleed = location.pathname.startsWith('/staff/escaner');

  return (
    <div className={`app ${fullBleed ? 'app--bleed' : ''}`}>
      <Header />
      {!online && <div className="net-banner">Sin conexión — tus boletos siguen disponibles desde la copia cifrada local</div>}
      {expired && (
        <div className="net-banner" role="alert">
          Tu sesión terminó. <Link to="/login" onClick={dismissExpired}>Inicia sesión de nuevo</Link>
        </div>
      )}
      <Outlet />
      {!fullBleed && (
        <footer className="footer">
          <div className="footer__inner">
            <span>Sistema Seguro de Emisión y Validación de Boletos Digitales</span>
            <span>
              Criptografía 2 · ESCOM-IPN · <Link to="/como-funciona">cómo funciona</Link>
            </span>
          </div>
        </footer>
      )}
      <BottomNav />
    </div>
  );
}
