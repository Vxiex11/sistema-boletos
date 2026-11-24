/**
 * Detalle del boleto con QR dinámico — RF-23 contenido `B1~jws~session_id~exp~w~mac`,
 * RF-24 rotación cada 15 s alineada a la ventana con contador y barra,
 * RF-25 barrido animado + reloj vivo para que una captura de pantalla sea evidente y caduque.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { errorMessage } from '../api/client.js';
import { getOfflineProfile } from '../api/session.js';
import { ellipsize } from '../crypto/encoding.js';
import { decodeJws } from '../crypto/jws.js';
import { QR_WINDOW_SECONDS, generateDynamicQr, msUntilNextWindow } from '../crypto/qr.js';
import { Icon } from '../components/Icons.jsx';
import QrCanvas from '../components/QrCanvas.jsx';
import { Button, EstadoPill, Notice, StateBlock } from '../components/ui.jsx';
import { clockOffsetMs, nowMs } from '../lib/clock.js';
import { formatDateLong, formatTime } from '../lib/format.js';
import { getQrSession, loadCachedTickets, syncTickets, ticketView } from '../lib/walletSync.js';
import { SignatureBadge, useVerifications } from './Wallet.jsx';

/** Rota el QR justo en el cambio de ventana (no con un intervalo fijo que se desfasaría). */
function useDynamicQr({ session, ticket, active }) {
  const [qr, setQr] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!session || !ticket || !active) return undefined;
    let timer;
    let alive = true;
    const tick = async () => {
      try {
        const r = await generateDynamicQr(
          { sessionKey: session.key, ticketId: ticket.ticket_id, jws: ticket.jws, sessionId: session.session_id, exp: session.exp },
          nowMs(),
        );
        if (alive) setQr(r);
      } catch (e) {
        if (alive) setError(e);
      }
      if (alive) timer = setTimeout(tick, msUntilNextWindow(nowMs()) + 25);
    };
    tick();
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        clearTimeout(timer);
        tick();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [session, ticket, active]);
  return { qr, error };
}

/** Contador suave (rAF) de los segundos restantes de la ventana. */
function WindowCountdown({ w }) {
  const barRef = useRef(null);
  const [secs, setSecs] = useState(QR_WINDOW_SECONDS);
  const [clock, setClock] = useState(formatTime(nowMs()));
  useEffect(() => {
    let raf;
    let lastSec = -1;
    const loop = () => {
      const left = msUntilNextWindow(nowMs());
      if (barRef.current) barRef.current.style.transform = `scaleX(${left / (QR_WINDOW_SECONDS * 1000)})`;
      const s = Math.ceil(left / 1000);
      if (s !== lastSec) {
        lastSec = s;
        setSecs(s);
        setClock(formatTime(nowMs()));
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div className="qr-timer">
      <div className="qr-timer__row">
        <span className={`qr-timer__num mono ${secs <= 3 ? 'is-low' : ''}`} aria-live="off">
          {secs}
          <small>s</small>
        </span>
        <div className="qr-timer__meta">
          <span>El código cambia en {secs} s</span>
          <span className="mono faint">
            ventana {w} · {clock}
          </span>
        </div>
      </div>
      <div className="qr-timer__bar" aria-hidden="true">
        <span ref={barRef} />
      </div>
    </div>
  );
}

export default function Ticket() {
  const { ticketId } = useParams();
  const { user, isAuthenticated } = useAuth();
  const profile = user || getOfflineProfile();
  const userId = profile?.id;
  const [ticket, setTicket] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [session, setSession] = useState(null);
  const [sessionError, setSessionError] = useState(null);
  const [flip, setFlip] = useState(false);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    (async () => {
      const cached = await loadCachedTickets(userId);
      const local = cached.tickets.find((t) => t.ticket_id === ticketId);
      if (local && alive) {
        setTicket(local);
        setLoading(false);
      }
      if (isAuthenticated) {
        const r = await syncTickets(userId);
        const fresh = r.tickets.find((t) => t.ticket_id === ticketId);
        if (!alive) return;
        if (fresh) setTicket(fresh);
        else if (!local) setLoadError(r.error || new Error('Este boleto no está en tu wallet'));
      } else if (!local) setLoadError(new Error('Este boleto no está en la copia local'));
      if (alive) setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, [userId, ticketId, isAuthenticated]);

  const loadSession = async (forceNew = false) => {
    setSessionError(null);
    try {
      setSession(await getQrSession(userId, { forceNew }));
    } catch (e) {
      setSessionError(e);
    }
  };

  useEffect(() => {
    if (userId && ticket) loadSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, ticket?.ticket_id]);

  const verifications = useVerifications(ticket ? [ticket] : []);
  const verification = ticket ? verifications[ticket.ticket_id] : null;
  const decoded = useMemo(() => {
    try {
      return ticket ? decodeJws(ticket.jws) : null;
    } catch {
      return null;
    }
  }, [ticket]);

  const estado = (ticket?.estado || 'ACTIVO').toUpperCase();
  const active = estado === 'ACTIVO' && verification?.valid !== false;
  const { qr, error: qrError } = useDynamicQr({ session, ticket, active });

  useEffect(() => {
    if (!qr) return undefined;
    setFlip(true);
    const t = setTimeout(() => setFlip(false), 380);
    return () => clearTimeout(t);
  }, [qr?.w]);

  // Mantener la pantalla encendida mientras se muestra el QR (si el navegador lo permite).
  useEffect(() => {
    let lock;
    navigator.wakeLock?.request?.('screen').then((l) => (lock = l)).catch(() => {});
    return () => lock?.release?.().catch?.(() => {});
  }, []);

  if (!userId) {
    return (
      <main className="page page--narrow">
        <StateBlock icon="wallet" title="Inicia sesión para ver tu boleto" action={<Link className="btn btn--primary" to="/login">Iniciar sesión</Link>} />
      </main>
    );
  }
  if (loading && !ticket) {
    return (
      <main className="page page--narrow">
        <div className="skeleton" style={{ height: 620, borderRadius: 28 }} />
      </main>
    );
  }
  if (!ticket) {
    return (
      <main className="page page--narrow">
        <StateBlock kind="error" title="No encontramos este boleto" action={<Link className="btn" to="/wallet">Volver a mis boletos</Link>}>
          {errorMessage(loadError)}
        </StateBlock>
      </main>
    );
  }

  const v = ticketView(ticket, decoded?.payload);
  const sessionExpired = session && Number(session.exp) * 1000 < nowMs();

  return (
    <main className="page page--narrow ticket-page">
      <Link to="/wallet" className="back-link">
        <Icon name="arrowLeft" /> Mis boletos
      </Link>

      <article className={`pass ${!active ? 'pass--inactive' : ''}`} aria-label={`Boleto para ${v.evento}`}>
        <header className="pass__head">
          <div className="row row--between" style={{ alignItems: 'flex-start' }}>
            <span className="pass__brand mono">BOLETO DIGITAL</span>
            <EstadoPill estado={estado} />
          </div>
          <h1 className="pass__event">{v.evento}</h1>
          <p className="pass__when">
            {formatDateLong(v.fecha)} · {v.inicio} h
          </p>
        </header>

        <div className="pass__seat">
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

        <div className="pass__perf" aria-hidden="true" />

        <div className="pass__qr-zone">
          {estado !== 'ACTIVO' ? (
            <div className="qr-shield qr-shield--void">
              <div className="qr-placeholder" />
              <span className="void-stamp">{estado === 'USADO' ? 'Ya ingresó' : estado}</span>
            </div>
          ) : verification && !verification.valid && !verification.error ? (
            <Notice kind="error" icon="shieldOff">
              La firma de este boleto no es válida ({verification.reason}). No lo presentes en la entrada y contacta a soporte.
            </Notice>
          ) : sessionError && !session ? (
            <div className="stack" style={{ width: '100%' }}>
              <Notice kind="amber" icon="wifiOff">
                No pudimos preparar el QR dinámico: {errorMessage(sessionError)}. La primera vez en este dispositivo necesitas conexión.
              </Notice>
              {isAuthenticated && <Button onClick={() => loadSession(true)}>Reintentar</Button>}
            </div>
          ) : !qr ? (
            <div className="qr-shield">
              <div className="qr-placeholder skeleton" />
            </div>
          ) : (
            <>
              <div className={`qr-shield ${flip ? 'is-flipping' : ''}`}>
                <QrCanvas value={qr.content} size={320} label={`Código QR del boleto, ventana ${qr.w}`} />
                <div className="qr-sweep" aria-hidden="true" />
                <div className="qr-watermark" aria-hidden="true">
                  <span>{profile.nombre || profile.email}</span>
                </div>
              </div>
              <WindowCountdown w={qr.w} />
            </>
          )}
          {sessionExpired && <Notice kind="amber">La sesión del QR venció. Conéctate para renovarla.</Notice>}
          {qrError && <Notice kind="error">{errorMessage(qrError)}</Notice>}
        </div>

        <footer className="pass__foot">
          <SignatureBadge result={verification} />
          {session?.source === 'cache' && <span className="pill">QR generado sin red</span>}
        </footer>
      </article>

      <p className="ticket-hint muted">
        Muestra este código en la entrada. Una captura de pantalla deja de servir en menos de 30 segundos: el código lleva un sello que cambia cada {QR_WINDOW_SECONDS} s.
      </p>

      <details className="disclosure">
        <summary>Detalles criptográficos</summary>
        <div>
          <dl className="kv">
            <dt>Boleto (jti)</dt>
            <dd>{ticket.ticket_id}</dd>
            <dt>Algoritmo</dt>
            <dd>
              {decoded?.header?.alg} · {decoded?.header?.typ}
            </dd>
            <dt>kid emisor</dt>
            <dd>{ellipsize(decoded?.header?.kid, 16, 8)}</dd>
            <dt>payload_hash</dt>
            <dd>{verification?.payloadHash || '…'}</dd>
            <dt>Emisor → audiencia</dt>
            <dd>
              {decoded?.payload?.iss} → {decoded?.payload?.aud}
            </dd>
            <dt>Titular (sub)</dt>
            <dd>{ellipsize(decoded?.payload?.sub, 16, 8)}</dd>
            {session && (
              <>
                <dt>Sesión QR</dt>
                <dd>
                  {session.session_id} · vence {formatTime(Number(session.exp) * 1000)}
                </dd>
              </>
            )}
            {qr && (
              <>
                <dt>Ventana w</dt>
                <dd>{qr.w}</dd>
                <dt>MAC (HMAC-SHA256)</dt>
                <dd>{qr.mac}</dd>
              </>
            )}
            {clockOffsetMs() !== 0 && (
              <>
                <dt>Ajuste de reloj</dt>
                <dd>{(clockOffsetMs() / 1000).toFixed(1)} s respecto al servidor</dd>
              </>
            )}
          </dl>
        </div>
      </details>
    </main>
  );
}
