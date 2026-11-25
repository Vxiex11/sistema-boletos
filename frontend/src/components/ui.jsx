import { useEffect } from 'react';
import { Icon } from './Icons.jsx';

export function Spinner({ label }) {
  return <span className="spinner" role="status" aria-label={label || 'Cargando'} />;
}

/** Botón con estado de carga. */
export function Button({ variant, size, block, loading, children, className = '', ...rest }) {
  const cls = ['btn', variant && `btn--${variant}`, size && `btn--${size}`, block && 'btn--block', className].filter(Boolean).join(' ');
  return (
    <button className={cls} disabled={loading || rest.disabled} aria-busy={loading || undefined} {...rest}>
      {loading ? <Spinner /> : null}
      {children}
    </button>
  );
}

/** Bloque para estados vacío / error / carga. */
export function StateBlock({ kind = 'empty', icon, title, children, action }) {
  return (
    <div className={`state state--${kind}`}>
      {kind === 'loading' ? (
        <Spinner />
      ) : (
        <div className="state__icon">
          <Icon name={icon || (kind === 'error' ? 'alert' : 'info')} />
        </div>
      )}
      {title && <h3>{title}</h3>}
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

const NOTICE_ICON = { error: 'alert', warn: 'alert', ok: 'shield' };

/** Aviso con filete lateral. kind: error | warn | ok | (neutro). */
export function Notice({ kind, icon, children }) {
  return (
    <div className={`notice ${kind ? `notice--${kind}` : ''}`} role={kind === 'error' ? 'alert' : undefined}>
      <Icon name={icon || NOTICE_ICON[kind] || 'info'} />
      <div>{children}</div>
    </div>
  );
}

const ESTADO = {
  ACTIVO: ['ok', 'Activo'],
  PUBLICADO: ['ok', 'Publicado'],
  PAGADA: ['ok', 'Pagada'],
  DISPONIBLE: ['ok', 'Disponible'],
  USADO: ['off', 'Usado'],
  PENDIENTE: ['warn', 'Pendiente'],
  BORRADOR: ['warn', 'Borrador'],
  BLOQUEADO: ['warn', 'Apartado'],
  CANCELADO: ['bad', 'Cancelado'],
  RECHAZADA: ['bad', 'Rechazada'],
  VENDIDO: ['bad', 'Vendido'],
  REVOCADO: ['bad', 'Revocado'],
};

/** Estado como texto de color con un cuadrito tipo butaca (en lugar de pastillas). */
export function Estado({ estado, tone, children }) {
  const [t, label] = ESTADO[String(estado || '').toUpperCase()] || [tone, estado];
  return <span className={`estado ${tone || t ? `estado--${tone || t}` : ''}`}>{children || label}</span>;
}

/** Cifras de ancho fijo para la fuente de cartel (evita que el contador "baile"). */
export function Digits({ value, className = '' }) {
  const s = String(value);
  return (
    <span className={`digits ${className}`} aria-hidden="true">
      {s.split('').map((c, i) => (
        <span key={i} className={/\d/.test(c) ? undefined : 'sep'}>
          {c}
        </span>
      ))}
    </span>
  );
}

export function Modal({ children, onClose, labelledBy }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby={labelledBy}>
        {children}
      </div>
    </div>
  );
}
