/** RF-18: bitácora de seguridad de M1 encadenada por hash (logins, bloqueos, reúso de refresh, PKI…). */
import { useMemo, useState } from 'react';
import { getSecurityLog } from '../../api/admin.js';
import { asList, errorMessage } from '../../api/client.js';
import { ellipsize } from '../../crypto/encoding.js';
import { Icon } from '../../components/Icons.jsx';
import { Button, StateBlock } from '../../components/ui.jsx';
import { useAsync } from '../../hooks/useAsync.js';
import { formatDateTime } from '../../lib/format.js';

const TYPE = {
  login_ok: { label: 'Inicio de sesión', tone: 'lime' },
  login_fail: { label: 'Contraseña incorrecta', tone: 'amber' },
  lockout: { label: 'Cuenta bloqueada', tone: 'red' },
  refresh_reuse: { label: 'Reúso de refresh token', tone: 'red' },
  logout: { label: 'Cierre de sesión', tone: '' },
  user_created: { label: 'Usuario creado', tone: '' },
  role_changed: { label: 'Cambio de rol', tone: 'amber' },
  user_deactivated: { label: 'Usuario desactivado', tone: 'red' },
  cert_issued: { label: 'Certificado emitido', tone: 'lime' },
  cert_revoked: { label: 'Certificado revocado', tone: 'red' },
  device_enrolled: { label: 'Dispositivo enrolado', tone: 'lime' },
  device_revoked: { label: 'Dispositivo revocado', tone: 'red' },
};

function norm(e) {
  const tipo = e.tipo || e.evento || e.event || e.type || e.accion || 'evento';
  const ts = e.ts || e.creado_en || e.fecha || e.timestamp || e.created_at;
  const who = e.email || e.actor || e.usuario || e.user_email || e.user_id || e.sujeto || '';
  const detail = e.detalle ?? e.detail ?? e.datos ?? e.data ?? null;
  return { id: e.id ?? e.seq ?? e.hash, tipo, ts, who, detail, hash: e.hash || e.entry_hash, prev: e.prev_hash, ip: e.ip };
}

export default function Seguridad() {
  const { data, error, loading, reload } = useAsync(() => getSecurityLog(), []);
  const [filter, setFilter] = useState('todos');
  const rows = useMemo(() => {
    const list = asList(data, 'eventos', 'entradas', 'log').map(norm);
    const t = (x) => (typeof x.ts === 'number' ? x.ts : Date.parse(x.ts));
    return list.every((x) => !Number.isNaN(t(x))) ? list.sort((a, b) => t(b) - t(a)) : list.reverse();
  }, [data]);
  const alerts = rows.filter((r) => TYPE[r.tipo]?.tone === 'red').length;
  const visible = filter === 'alertas' ? rows.filter((r) => TYPE[r.tipo]?.tone === 'red' || TYPE[r.tipo]?.tone === 'amber') : rows;

  return (
    <div className="stack">
      <div className="row row--between">
        <div className="tabs tabs--sm" role="tablist" aria-label="Filtro">
          <button role="tab" aria-selected={filter === 'todos'} onClick={() => setFilter('todos')}>
            Todos <span className="mono faint">{rows.length}</span>
          </button>
          <button role="tab" aria-selected={filter === 'alertas'} onClick={() => setFilter('alertas')}>
            Alertas <span className="mono faint">{alerts}</span>
          </button>
        </div>
        <Button size="sm" onClick={reload} loading={loading}>
          <Icon name="refresh" /> Actualizar
        </Button>
      </div>
      {loading && !data ? (
        <div className="skeleton" style={{ height: 260 }} />
      ) : error && !data ? (
        <StateBlock kind="error" title="No pudimos cargar la bitácora" action={<Button onClick={reload}>Reintentar</Button>}>
          {errorMessage(error)}
        </StateBlock>
      ) : visible.length === 0 ? (
        <StateBlock icon="list" title="Sin eventos registrados" />
      ) : (
        <ol className="seclog">
          {visible.map((r, i) => {
            const t = TYPE[r.tipo] || { label: r.tipo, tone: '' };
            return (
              <li key={r.id ?? i} className={`seclog__item seclog__item--${t.tone || 'none'}`}>
                <span className="seclog__node" aria-hidden="true" />
                <div className="seclog__body">
                  <div className="row row--between" style={{ gap: 8 }}>
                    <span className="row" style={{ gap: 8 }}>
                      <span className={`pill ${t.tone ? `pill--${t.tone}` : ''}`}>{t.label}</span>
                      {r.who && <span className="muted break">{String(r.who)}</span>}
                    </span>
                    <span className="mono faint">{formatDateTime(r.ts)}</span>
                  </div>
                  {r.detail != null && r.detail !== '' && <p className="hash">{typeof r.detail === 'string' ? r.detail : JSON.stringify(r.detail)}</p>}
                  {r.hash && (
                    <p className="hash">
                      <Icon name="chain" className="seclog__chain" /> {ellipsize(r.hash, 12, 6)}
                      {r.prev ? <span className="faint"> ← {ellipsize(r.prev, 8, 4)}</span> : null}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
