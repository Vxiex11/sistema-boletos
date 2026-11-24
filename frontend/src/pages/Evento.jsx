/**
 * RF-43 Mapa interactivo · RF-44/45 Bloqueo temporal con lock_token firmado ·
 * RF-46 Integridad del mapa (HMAC por conexión) · RF-47 Actualizaciones en vivo (WebSocket).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { bloquearAsientos, getEvento, liberarAsientos } from '../api/catalog.js';
import { errorMessage } from '../api/client.js';
import { Icon } from '../components/Icons.jsx';
import SeatMap from '../components/SeatMap.jsx';
import { useToast } from '../components/Toast.jsx';
import { Button, Notice, StateBlock, TagLine } from '../components/ui.jsx';
import { useAsync } from '../hooks/useAsync.js';
import { useNow } from '../hooks/useNow.js';
import { useSeatFeed } from '../hooks/useSeatFeed.js';
import { clearCheckout, decodeLockToken, loadCheckout, lockExpiryMs, saveCheckout } from '../lib/checkout.js';
import { formatCountdown, formatDateLong, formatMoney } from '../lib/format.js';

const MAX_SEATS = 6;

function IntegrityBadge({ status, stats }) {
  const live = status === 'live';
  return (
    <div className="integrity" aria-live="polite">
      <span className={`pill ${live ? 'pill--lime' : status === 'unavailable' ? '' : 'pill--amber'}`}>
        <span className={`dot ${live ? 'dot--live' : ''}`} />
        {live ? 'En vivo' : status === 'unavailable' ? 'Sin tiempo real' : status === 'connecting' ? 'Conectando' : 'Reconectando'}
      </span>
      {live && (
        <span className="pill pill--lime" title="Cada actualización del mapa se verifica con HMAC-SHA256 antes de pintarse">
          <Icon name="shield" /> Integridad verificada · {stats.verified}
        </span>
      )}
      {stats.rejected > 0 && (
        <span className="pill pill--red" title={stats.lastReason || ''}>
          <Icon name="shieldOff" /> {stats.rejected} {stats.rejected === 1 ? 'mensaje rechazado' : 'mensajes rechazados'}
        </span>
      )}
    </div>
  );
}

function Legend() {
  return (
    <ul className="legend" aria-label="Simbología">
      <li>
        <span className="seat seat--legend" /> Disponible
      </li>
      <li>
        <span className="seat seat--legend seat--selected" /> Tu selección
      </li>
      <li>
        <span className="seat seat--legend seat--mine" /> Apartados por ti
      </li>
      <li>
        <span className="seat seat--legend seat--bloqueado" /> Apartado
      </li>
      <li>
        <span className="seat seat--legend seat--vendido" /> Vendido
      </li>
    </ul>
  );
}

export default function Evento() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { isAuthenticated, role } = useAuth();
  const { data, error, loading, reload } = useAsync(() => getEvento(id), [id]);

  const [estados, setEstados] = useState(() => new Map());
  const [selected, setSelected] = useState(() => new Set());
  const [lock, setLock] = useState(() => {
    const c = loadCheckout();
    return c && String(c.evento?.id) === String(id) && lockExpiryMs(c.lock) > Date.now() ? c.lock : null;
  });
  const [busy, setBusy] = useState(false);
  const now = useNow(500);

  const evento = data?.evento;
  const zonas = data?.zonas || [];
  const asientos = data?.asientos || [];
  const seatIndex = useMemo(() => new Map(asientos.map((a) => [String(a.id), a])), [asientos]);
  const zonaIndex = useMemo(() => new Map(zonas.map((z) => [String(z.id), z])), [zonas]);
  const mine = useMemo(() => new Set((lock?.asientos || []).map((a) => String(a.id)).concat((decodeLockToken(lock?.lock_token)?.asiento_ids || []).map(String))), [lock]);

  // Estados iniciales del GET; el WebSocket los sobrescribe con datos verificados.
  useEffect(() => {
    if (data?.asientos) setEstados(new Map(data.asientos.map((a) => [String(a.id), a.estado])));
  }, [data]);

  const onSnapshot = useCallback((payload) => {
    setEstados(new Map((payload.asientos || []).map((a) => [String(a.id), a.estado])));
  }, []);

  // Refs para decidir dentro del callback del WebSocket sin depender de renders pendientes.
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const lockingRef = useRef(new Set()); // asientos de un bloqueo propio en curso: su eco por WS no es "otra persona"

  const onUpdate = useCallback(
    (p) => {
      const sid = String(p.asiento_id);
      setEstados((prev) => {
        const next = new Map(prev);
        next.set(sid, p.estado);
        return next;
      });
      if (p.estado !== 'DISPONIBLE' && selectedRef.current.has(sid) && !lockingRef.current.has(sid)) {
        const seat = seatIndex.get(sid);
        toast.warn(`Alguien más tomó el asiento ${seat ? `${seat.fila}-${seat.numero}` : ''}. Lo quitamos de tu selección.`);
        setSelected((prev) => {
          const next = new Set(prev);
          next.delete(sid);
          return next;
        });
      }
    },
    [seatIndex, toast],
  );

  const { status, stats } = useSeatFeed(id, { onSnapshot, onUpdate, enabled: !!evento });

  // Expiración del apartado (RF-45/48): al vencer, el servidor libera; aquí se limpia la vista.
  const expMs = lock ? lockExpiryMs(lock) : null;
  const secondsLeft = expMs ? Math.max(0, Math.round((expMs - now) / 1000)) : 0;
  useEffect(() => {
    if (lock && expMs && now >= expMs) {
      setLock(null);
      clearCheckout();
      toast.warn('Tu apartado expiró y los asientos se liberaron.');
    }
  }, [lock, expMs, now, toast]);

  const toggle = useCallback(
    (seat) => {
      const sid = String(seat.id);
      const cur = selectedRef.current;
      if (!cur.has(sid) && cur.size >= MAX_SEATS) {
        toast.info(`Puedes apartar hasta ${MAX_SEATS} asientos por compra.`);
        return;
      }
      setSelected((prev) => {
        const next = new Set(prev);
        if (next.has(sid)) next.delete(sid);
        else if (next.size < MAX_SEATS) next.add(sid);
        return next;
      });
    },
    [toast],
  );

  const selectedSeats = [...selected].map((sid) => seatIndex.get(sid)).filter(Boolean);
  const estimate = selectedSeats.reduce((sum, s) => sum + (zonaIndex.get(String(s.zona_id))?.precio_centavos || 0), 0);
  const canBuy = !isAuthenticated || ['buyer', 'admin'].includes(role); // POST /api/asientos/bloquear: buyer|admin (§4)

  const apartar = async () => {
    if (!isAuthenticated) {
      navigate(`/login?next=${encodeURIComponent(`/eventos/${id}`)}`);
      return;
    }
    setBusy(true);
    lockingRef.current = new Set(selectedSeats.map((s) => String(s.id)));
    try {
      const r = await bloquearAsientos(evento.id, selectedSeats.map((s) => s.id));
      const lockData = {
        ...r,
        ttl_seconds: Math.max(60, Math.round(((lockExpiryMs(r) ?? Date.now() + 600000) - Date.now()) / 1000)),
        asientos:
          r.asientos ||
          selectedSeats.map((s) => ({ id: s.id, zona: zonaIndex.get(String(s.zona_id))?.nombre, fila: s.fila, numero: s.numero, precio_centavos: zonaIndex.get(String(s.zona_id))?.precio_centavos })),
      };
      setLock(lockData);
      setSelected(new Set());
      saveCheckout({ lock: lockData, evento: { id: evento.id, nombre: evento.nombre, fecha: evento.fecha, hora_inicio: evento.hora_inicio, hora_fin: evento.hora_fin } });
      toast.ok('Asientos apartados. Tienes unos minutos para pagar.');
    } catch (err) {
      if (err.status === 409) {
        toast.error('Uno de esos asientos acaba de ser apartado. Elige otros.');
        reload();
      } else toast.error(errorMessage(err));
      lockingRef.current = new Set(); // en éxito se conserva: los ecos por WS pueden llegar después de la respuesta
    } finally {
      setBusy(false);
    }
  };

  const liberar = async () => {
    setBusy(true);
    try {
      await liberarAsientos(lock.lock_token);
      toast.info('Liberaste tus asientos.');
    } catch (err) {
      if (err.status !== 404 && err.status !== 409) toast.error(errorMessage(err));
    } finally {
      setLock(null);
      clearCheckout();
      setBusy(false);
    }
  };

  if (loading && !data) {
    return (
      <main className="page">
        <div className="skeleton" style={{ height: 120, marginBottom: 24 }} />
        <div className="skeleton" style={{ height: 420 }} />
      </main>
    );
  }

  if (error || !evento) {
    return (
      <main className="page page--narrow">
        <StateBlock
          kind="error"
          title={error?.status === 404 ? 'Este evento no existe' : 'No pudimos cargar el evento'}
          action={
            <div className="row" style={{ justifyContent: 'center' }}>
              <Link className="btn" to="/">
                <Icon name="arrowLeft" /> Cartelera
              </Link>
              {error?.status !== 404 && <Button onClick={reload}>Reintentar</Button>}
            </div>
          }
        >
          {error ? errorMessage(error) : 'El servicio no devolvió datos del evento.'}
        </StateBlock>
      </main>
    );
  }

  const lockTotal = lock?.total_centavos ?? (lock?.asientos || []).reduce((s, a) => s + (a.precio_centavos || 0), 0);
  const lockPayload = decodeLockToken(lock?.lock_token);
  const ttlTotal = lock?.ttl_seconds || 600;

  return (
    <main className="page evento">
      <Link to="/" className="back-link">
        <Icon name="arrowLeft" /> Cartelera
      </Link>
      <header className="evento__head">
        <div className="stack stack--sm">
          <TagLine>Evento</TagLine>
          <h1 className="evento__title">{evento.nombre}</h1>
          <p className="evento__when">
            <span>
              <Icon name="calendar" /> {formatDateLong(evento.fecha)}
            </span>
            <span>
              <Icon name="clock" /> {evento.hora_inicio}–{evento.hora_fin}
            </span>
          </p>
          {evento.descripcion && <p className="muted evento__desc">{evento.descripcion}</p>}
        </div>
        {evento.estado && evento.estado !== 'PUBLICADO' && <span className="pill pill--red">{evento.estado}</span>}
      </header>

      <div className="evento__grid">
        <section className="map-card card" aria-labelledby="mapa-titulo">
          <div className="map-card__bar">
            <h2 id="mapa-titulo" className="visually-hidden">
              Mapa del auditorio
            </h2>
            <IntegrityBadge status={status} stats={stats} />
            <Legend />
          </div>
          <div className="map-scroll">
            <SeatMap zonas={zonas} asientos={asientos} estados={estados} selected={selected} mine={mine} onToggle={toggle} locked={!!lock || busy} />
          </div>
        </section>

        <aside className={`sel-panel card ${lock ? 'sel-panel--locked' : ''}`} aria-live="polite">
          {lock ? (
            <div className="stack">
              <div className="row row--between">
                <span className="pill pill--amber">
                  <Icon name="lock" /> Apartados
                </span>
                <span className="countdown mono" aria-label={`Quedan ${formatCountdown(secondsLeft)}`}>
                  {formatCountdown(secondsLeft)}
                </span>
              </div>
              <div className="bar bar--amber" aria-hidden="true">
                <span style={{ width: `${Math.min(100, (secondsLeft / ttlTotal) * 100)}%` }} />
              </div>
              <ul className="sel-list">
                {(lock.asientos || []).map((a) => (
                  <li key={a.id}>
                    <span>
                      <strong>
                        {a.fila}-{a.numero}
                      </strong>{' '}
                      <span className="muted">{a.zona}</span>
                    </span>
                    <span className="mono">{formatMoney(a.precio_centavos)}</span>
                  </li>
                ))}
              </ul>
              <div className="sel-total">
                <span>Total</span>
                <strong>{formatMoney(lockTotal)}</strong>
              </div>
              <Button variant="primary" size="lg" block onClick={() => navigate('/checkout')}>
                Continuar al pago <Icon name="arrowRight" />
              </Button>
              <Button variant="ghost" block onClick={liberar} loading={busy}>
                Liberar asientos
              </Button>
              <p className="sel-note">
                Comprobante <code>lock_token</code> firmado con HMAC-SHA256 por el servidor
                {lockPayload?.jti ? (
                  <>
                    {' '}
                    · jti <code>{String(lockPayload.jti).slice(0, 8)}</code>
                  </>
                ) : null}
                . Nadie más puede apartar estos asientos mientras corre el tiempo.
              </p>
            </div>
          ) : (
            <div className="stack">
              <div className="row row--between">
                <h3>Tu selección</h3>
                <span className="mono muted">
                  {selected.size}/{MAX_SEATS}
                </span>
              </div>
              {selectedSeats.length === 0 ? (
                <p className="muted sel-empty">Toca un asiento disponible del mapa para elegirlo. Puedes apartar hasta {MAX_SEATS}.</p>
              ) : (
                <ul className="sel-list">
                  {selectedSeats.map((s) => {
                    const z = zonaIndex.get(String(s.zona_id));
                    return (
                      <li key={s.id}>
                        <span>
                          <span className="zone-dot" style={{ background: z?.color }} />
                          <strong>
                            {s.fila}-{s.numero}
                          </strong>{' '}
                          <span className="muted">{z?.nombre}</span>
                        </span>
                        <span className="row" style={{ gap: 6 }}>
                          <span className="mono">{formatMoney(z?.precio_centavos)}</span>
                          <button className="icon-btn icon-btn--sm" onClick={() => toggle(s)} aria-label={`Quitar asiento ${s.fila}-${s.numero}`}>
                            <Icon name="x" />
                          </button>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
              {selectedSeats.length > 0 && (
                <div className="sel-total">
                  <span>Estimado</span>
                  <strong>{formatMoney(estimate)}</strong>
                </div>
              )}
              {!canBuy ? (
                <Notice>Tu rol ({role}) no puede comprar boletos. Usa una cuenta de comprador.</Notice>
              ) : (
                <Button variant="primary" size="lg" block disabled={selectedSeats.length === 0 || evento.estado === 'CANCELADO'} loading={busy} onClick={apartar}>
                  <Icon name="lock" />
                  {isAuthenticated ? 'Apartar asientos' : 'Inicia sesión para apartar'}
                </Button>
              )}
              <p className="sel-note">El precio final lo calcula el servidor con las tarifas oficiales de cada zona; el navegador nunca fija el total.</p>
            </div>
          )}
        </aside>
      </div>
    </main>
  );
}
