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
import { Button, EstadoPill, StateBlock, TagLine } from '../components/ui.jsx';
import { dateParts, relativeTime } from '../lib/format.js';
import { loadCachedTickets, syncTickets, ticketView, verifyTicket } from '../lib/walletSync.js';

export function SignatureBadge({ result }) {
  if (!result) {
    return (
      <span className="pill">
        <span className="spinner spinner--xs" /> Verificando firma
      </span>
    );
  }
  if (result.error) return <span className="pill pill--amber" title={result.error}>Sin llave para verificar</span>;
  return result.valid ? (
    <span className="pill pill--lime" title={`ES256 · kid ${result.kid || ''}`}>
      <Icon name="shield" /> Firma verificada
    </span>
  ) : (
    <span className="pill pill--red" title={result.reason}>
      <Icon name="shieldOff" /> Firma inválida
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

function TicketCard({ t, verification }) {
  const payload = useMemo(() => {
    try {
      return decodeJws(t.jws).payload;
    } catch {
      return null;
    }
  }, [t.jws]);
  const v = ticketView(t, payload);
  const d = dateParts(v.fecha);
  const estado = (t.estado || 'ACTIVO').toUpperCase();
  return (
    <Link to={`/wallet/${encodeURIComponent(t.ticket_id)}`} className={`wticket ${estado !== 'ACTIVO' ? 'wticket--dim' : ''}`}>
      <div className="wticket__main">
        <div className="row row--between" style={{ alignItems: 'flex-start' }}>
          <div className="stack stack--sm" style={{ minWidth: 0 }}>
            <span className="wticket__date mono">
              {d.weekday} {d.day} {d.month} · {v.inicio}
            </span>
            <h3 className="wticket__name">{v.evento}</h3>
          </div>
          <EstadoPill estado={estado} />
        </div>
        <div className="seat-facts">
          <div>
            <span>Zona</span>
            <strong>{v.zona}</strong>
          </div>
          <div>
            <span>Fila</span>
            <strong>{v.fila}</strong>
          </div>
          <div>
            <span>Asiento</span>
            <strong>{v.numero}</strong>
          </div>
        </div>
      </div>
      <div className="wticket__foot">
        <SignatureBadge result={verification} />
        <span className="wticket__open">
          {estado === 'ACTIVO' ? 'Mostrar QR' : 'Ver detalle'} <Icon name="arrowRight" />
        </span>
      </div>
    </Link>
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
        <StateBlock icon="wallet" title="Inicia sesión para ver tus boletos" action={<Link className="btn btn--primary" to="/login?next=/wallet">Iniciar sesión</Link>} />
      </main>
    );
  }

  const offline = state.source === 'cache';

  return (
    <main className="page">
      <header className="page-head">
        <div>
          <TagLine>Wallet</TagLine>
          <h1 className="page-title">Mis boletos</h1>
          <p>Cada boleto está firmado por el emisor. Tu navegador comprueba la firma aunque no tengas conexión.</p>
        </div>
        <div className="wallet-sync">
          <span className={`pill ${offline ? 'pill--amber' : 'pill--lime'}`}>
            <Icon name={offline ? 'wifiOff' : 'check'} />
            {offline ? 'Copia local cifrada' : 'Sincronizado'}
          </span>
          <span className="mono faint">{state.syncedAt ? relativeTime(state.syncedAt) : ''}</span>
          {isAuthenticated && (
            <button className="icon-btn" onClick={refresh} aria-label="Sincronizar" title="Sincronizar">
              {state.loading ? <span className="spinner spinner--xs" /> : <Icon name="refresh" />}
            </button>
          )}
        </div>
      </header>

      {offline && state.error && (
        <div className="notice notice--amber" style={{ marginBottom: 20 }}>
          <Icon name="wifiOff" />
          <div>
            <strong>No pudimos contactar a la wallet.</strong> Mostramos la copia guardada en este dispositivo, cifrada con AES-GCM.
          </div>
        </div>
      )}
      {!isAuthenticated && (
        <div className="notice" style={{ marginBottom: 20 }}>
          <Icon name="info" />
          <div>
            Estás viendo la copia local de {profile.nombre || profile.email}. <Link to="/login?next=/wallet">Inicia sesión</Link> para sincronizar.
          </div>
        </div>
      )}
      {state.tampered > 0 && (
        <div className="notice notice--error" style={{ marginBottom: 20 }}>
          <Icon name="shieldOff" />
          <div>{state.tampered} registro(s) locales no pasaron la verificación AES-GCM y se descartaron.</div>
        </div>
      )}

      {state.loading && tickets.length === 0 ? (
        <div className="wallet-grid" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="skeleton" style={{ height: 210 }} />
          ))}
        </div>
      ) : tickets.length === 0 ? (
        state.error && offline ? (
          <StateBlock kind="error" title="No pudimos cargar tus boletos" action={<Button onClick={refresh}>Reintentar</Button>}>
            {errorMessage(state.error)}. Aún no hay copia local en este dispositivo.
          </StateBlock>
        ) : (
          <StateBlock icon="ticket" title="Aún no tienes boletos" action={<Link className="btn btn--primary" to="/">Explorar la cartelera</Link>}>
            Cuando completes una compra, tus boletos aparecerán aquí.
          </StateBlock>
        )
      ) : (
        <div className="wallet-grid">
          {tickets.map((t) => (
            <TicketCard key={t.ticket_id} t={t} verification={verifications[t.ticket_id]} />
          ))}
        </div>
      )}
    </main>
  );
}
