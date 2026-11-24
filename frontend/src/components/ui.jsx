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

export function Notice({ kind, icon, children }) {
  return (
    <div className={`notice ${kind ? `notice--${kind}` : ''}`} role={kind === 'error' ? 'alert' : undefined}>
      <Icon name={icon || (kind === 'lime' ? 'shield' : kind ? 'alert' : 'info')} />
      <div>{children}</div>
    </div>
  );
}

export function TagLine({ children, as: As = 'span', className = '' }) {
  return <As className={`tag-line ${className}`}>{children}</As>;
}

const ESTADO_PILL = {
  ACTIVO: 'lime',
  PUBLICADO: 'lime',
  PAGADA: 'lime',
  DISPONIBLE: 'lime',
  USADO: 'amber',
  PENDIENTE: 'amber',
  BORRADOR: 'amber',
  BLOQUEADO: 'amber',
  CANCELADO: 'red',
  RECHAZADA: 'red',
  VENDIDO: 'red',
  REVOCADO: 'red',
};

export function EstadoPill({ estado, children }) {
  const tone = ESTADO_PILL[String(estado || '').toUpperCase()];
  return <span className={`pill ${tone ? `pill--${tone}` : ''}`}>{children || estado}</span>;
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
