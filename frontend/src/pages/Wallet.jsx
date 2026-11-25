/**
 * RF-19/20 Wallet del comprador · RF-21 copia local cifrada (AES-GCM, llave no exportable) ·
 * RF-22 verificación offline de la firma ES256 de cada boleto.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { errorMessage } from '../api/client.js';
import { getOfflineProfile } from '../api/session.js';
import { decodeJws } from '../crypto/jws.js';
import { Icon } from '../components/Icons.jsx';
import { Button, Estado, Notice, StateBlock } from '../components/ui.jsx';
import { folio, formatWhen, relativeTime, zoneLabel } from '../lib/format.js';
import { loadCachedTickets, syncTickets, ticketView, verifyTicket } from '../lib/walletSync.js';

/** RF-22: resultado de la verificación ES256 como un sello de tinta (no una pastilla). */
export function SignatureStamp({ result, className = '' }) {
  if (!result) {
    return (
      <span className={`stamp stamp--pending ${className}`}>
        <span className="spinner spinner--xs" /> Verificando firma
      </span>
    );
  }
  if (result.error)
    return (
      <span className={`stamp stamp--warn ${className}`} title={result.error}>
        Sin llave para verificar
      </span>
    );
  return result.valid ? (
    <span className={`stamp ${className}`} title={`Firma ES256 del emisor (kid ${result.kid || 'desconocido'})`}>
      <span className="stamp__main">Firma verificada</span>
      <span className="stamp__sub">ES256</span>
    </span>
  ) : (
    <span className={`stamp stamp--bad ${className}`} title={result.reason}>
      <span className="stamp__main">Firma inválida</span>
    </span>
  );
}

export function useVerifications(tickets) {
  const [results, setResults] = useState({});
  const key = tickets.map((t) => `${t.ticket_id}:${t.jws?.length}`).join('|');
  useEffect(() => {
    let alive = true;
    (async () => {
      for (const t of tickets) {
        let r;
        try {
          r = await verifyTicket(t.jws);
        } catch (e) {
          r = { error: errorMessage(e) };
        }
        if (!alive) return;
        setResults((prev) => ({ ...prev, [t.ticket_id]: r }));
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return results;
}

function TicketStub({ t, verification }) {
  const payload = useMemo(() => {
    try {
      return decodeJws(t.jws).payload;
    } catch {
      return null;
    }
  }, [t.jws]);
  const v = ticketView(t, payload);
  const estado = (t.estado || 'ACTIVO').toUpperCase();
  const activo = estado === 'ACTIVO';
  return (
    <li>
      <Link
        to={`/wallet/${encodeURIComponent(t.ticket_id)}`}
        className={`stub ${activo ? '' : 'stub--used'}`}
        aria-label={`${v.evento}, ${formatWhen(v.fecha, v.inicio)}. ${zoneLabel(v.zona)}, fila ${v.fila}, asiento ${v.numero}. ${activo ? 'Mostrar QR' : 'Ya ingresó; ver detalle'}`}
      >
        <div className="stub__body">
          <p className="stub__when">{formatWhen(v.fecha, v.inicio)}</p>
          <h2 className="stub__name">{v.evento}</h2>
          <p className="stub__zone">{zoneLabel(v.zona)}</p>
          <div className="stub__foot">
            {activo ? <SignatureStamp result={verification} className="stamp--sm" /> : <Estado estado={estado}>{estado === 'USADO' ? 'Ya ingresó' : undefined}</Estado>}
            <span className="stub__open">{activo ? 'Mostrar QR' : 'Ver detalle'}</span>
          </div>
        </div>
        <div className="stub__talon">
          <div className="stub__seat">
            <span>Fila</span>
            <strong>{v.fila}</strong>
          </div>
          <div className="stub__seat">
            <span>Asiento</span>
            <strong>{v.numero}</strong>
          </div>
          <span className="stub__folio mono">{folio(t.ticket_id)}</span>
        </div>
      </Link>
    </li>
  );
}

export default function Wallet() {
  const { user, isAuthenticated } = useAuth();
  const profile = user || getOfflineProfile();
  const userId = profile?.id;
  const [state, setState] = useState({ tickets: [], loading: true, source: null, syncedAt: null, error: null, tampered: 0 });

  const refresh = async () => {
    if (!userId) return;
    setState((s) => ({ ...s, loading: true }));
    const r = isAuthenticated ? await syncTickets(userId) : { ...(await loadCachedTickets(userId)), source: 'cache' };
    setState({ tickets: r.tickets || [], loading: false, source: r.source, syncedAt: r.syncedAt, error: r.error || null, tampered: r.tampered || 0 });
  };

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    // 1) copia local al instante; 2) servidor
    loadCachedTickets(userId).then((c) => {
      if (alive && c.tickets.length) setState((s) => (s.source === 'server' ? s : { ...s, tickets: c.tickets, source: 'cache', syncedAt: c.syncedAt, tampered: c.tampered }));
    });
    refresh();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, isAuthenticated]);

  const tickets = useMemo(() => {
    const order = { ACTIVO: 0, USADO: 1 };
    return [...state.tickets].sort((a, b) => (order[a.estado] ?? 2) - (order[b.estado] ?? 2) || String(b.recibido_en || '').localeCompare(String(a.recibido_en || '')));
  }, [state.tickets]);
  const verifications = useVerifications(tickets);

  if (!userId) {
    return (
      <main className="page page--narrow">
        <StateBlock icon="wallet" title="Inicia sesión para ver tus boletos" action={<Link className="btn btn--primary" to="/login?next=/wallet">Iniciar sesión</Link>}>
          Tus boletos se guardan cifrados en este dispositivo después de tu primera sesión.
        </StateBlock>
      </main>
    );
  }

  const offline = state.source === 'cache';

  return (
    <main className="page wallet">
      <header className="page-head">
        <div>
          <h1 className="page-title">Mis boletos</h1>
          <p>Cada boleto lleva la firma del emisor. Tu navegador la comprueba aunque no tengas conexión.</p>
        </div>
        <div className="wallet-sync">
          <span className={offline ? 'warn-text' : 'muted'}>
            {offline ? 'Mostrando la copia cifrada de este dispositivo' : 'Sincronizado'}
            {state.syncedAt ? `, ${relativeTime(state.syncedAt)}` : ''}
          </span>
          {isAuthenticated && (
            <Button size="sm" onClick={refresh} loading={state.loading}>
              {!state.loading && <Icon name="refresh" />} Sincronizar
            </Button>
          )}
        </div>
      </header>

      <div className="stack wallet__notices">
        {offline && state.error && (
          <Notice kind="warn" icon="wifiOff">
            <strong>No pudimos contactar al servidor de boletos.</strong> Te mostramos la copia guardada en este dispositivo, cifrada con AES-GCM. Sincroniza cuando vuelvas a tener conexión.
          </Notice>
        )}
        {!isAuthenticated && (
          <Notice>
            Estás viendo la copia local de {profile.nombre || profile.email}. <Link to="/login?next=/wallet">Inicia sesión</Link> para sincronizar.
          </Notice>
        )}
        {state.tampered > 0 && (
          <Notice kind="error" icon="shieldOff">
            {state.tampered === 1 ? 'Un registro local no pasó' : `${state.tampered} registros locales no pasaron`} la verificación AES-GCM y lo descartamos. Sincroniza para recuperar tus boletos del servidor.
          </Notice>
        )}
      </div>

      {state.loading && tickets.length === 0 ? (
        <div className="stub-list" aria-busy="true">
          {[0, 1].map((i) => (
            <div key={i} className="placeholder" style={{ height: 170 }} />
          ))}
        </div>
      ) : tickets.length === 0 ? (
        state.error && offline ? (
          <StateBlock kind="error" title="No pudimos cargar tus boletos" action={<Button onClick={refresh}>Reintentar</Button>}>
            {errorMessage(state.error)}. Este dispositivo todavía no tiene una copia local; conéctate y vuelve a intentarlo.
          </StateBlock>
        ) : (
          <StateBlock icon="ticket" title="Todavía no tienes boletos" action={<Link className="btn btn--primary" to="/">Ver la cartelera</Link>}>
            Cuando completes una compra, tus boletos aparecerán aquí.
          </StateBlock>
        )
      ) : (
        <ul className="stub-list">
          {tickets.map((t) => (
            <TicketStub key={t.ticket_id} t={t} verification={verifications[t.ticket_id]} />
          ))}
        </ul>
      )}
    </main>
  );
}
