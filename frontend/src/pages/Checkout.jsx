/**
 * Checkout — RF-26 handshake ECDH · RF-27 orden cifrada AES-256-GCM · RF-28 total calculado en servidor ·
 * RF-29/30 PaymentIntent (Stripe o sandbox) · RF-31..33 webhook firmado → emisión de boletos.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { errorMessage } from '../api/client.js';
import { confirmarSimulado, crearIntento, crearOrden, getOrden, handshake } from '../api/payments.js';
import { sealOrder, startHandshake } from '../crypto/ecdh-aesgcm.js';
import { ellipsize } from '../crypto/encoding.js';
import { decodeJwtPayload } from '../crypto/jws.js';
import { Icon } from '../components/Icons.jsx';
import { useToast } from '../components/Toast.jsx';
import { Button, Notice, StateBlock, TagLine } from '../components/ui.jsx';
import { useNow } from '../hooks/useNow.js';
import { clearCheckout, loadCheckout, lockExpiryMs, saveCheckout } from '../lib/checkout.js';
import { formatCountdown, formatDateLong, formatMoney } from '../lib/format.js';

const TEST_CARDS = [
  { number: '4242424242424242', label: 'Aprobada', tone: 'lime' },
  { number: '4000000000000002', label: 'Rechazada', tone: 'red' },
];

const groupCard = (digits) => digits.replace(/(\d{4})(?=\d)/g, '$1 ');

/* ---------- Panel "Cómo se protege tu orden" ---------- */

function ProtectionPanel({ crypto, phase }) {
  const steps = [
    {
      key: 'ecdh',
      algo: 'ECDH P-256',
      title: 'Acuerdo de llaves',
      text: 'Tu navegador y el servidor calculan el mismo secreto sin enviarlo nunca por la red.',
      rows: crypto.clientPub && [
        ['Tu llave pública', ellipsize(crypto.clientPub, 10, 6)],
        ['Llave del servidor', crypto.serverPub ? ellipsize(crypto.serverPub, 10, 6) : '…'],
      ],
    },
    {
      key: 'hkdf',
      algo: 'HKDF-SHA256',
      title: 'Derivación',
      text: 'El secreto se convierte en una llave AES de 256 bits única para esta orden.',
      rows: crypto.salt && [
        ['salt', ellipsize(crypto.salt, 12, 6)],
        ['info', 'boletos-pagos-v1'],
      ],
    },
    {
      key: 'gcm',
      algo: 'AES-256-GCM',
      title: 'Cifrado autenticado',
      text: 'Tu orden viaja cifrada; la AAD la ata a este handshake y a tu usuario.',
      rows: crypto.iv && [
        ['IV', crypto.iv],
        ['AAD', ellipsize(crypto.aad, 10, 8)],
        ['Cifrado', `${crypto.ciphertextBytes} B (incl. tag de 16)`],
      ],
    },
  ];
  const doneIdx = { review: -1, sealing: crypto.iv ? 2 : crypto.salt ? 1 : crypto.clientPub ? 0 : -1 }[phase] ?? 2;
  return (
    <section className="protect card" aria-labelledby="protect-title">
      <div className="stack stack--sm">
        <TagLine>Protección</TagLine>
        <h3 id="protect-title">Cómo se protege tu orden</h3>
      </div>
      <ol className="protect__steps">
        {steps.map((s, i) => (
          <li key={s.key} className={i <= doneIdx ? 'done' : ''}>
            <span className="protect__node" aria-hidden="true">
              {i <= doneIdx ? <Icon name="check" /> : i + 1}
            </span>
            <div className="protect__body">
              <div className="row" style={{ gap: 8 }}>
                <strong>{s.title}</strong>
                <span className="algo">{s.algo}</span>
              </div>
              <p>{s.text}</p>
              {s.rows && (
                <dl className="kv kv--tight">
                  {s.rows.map(([k, v]) => (
                    <div key={k} className="kv__pair">
                      <dt>{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          </li>
        ))}
      </ol>
      <p className="protect__foot">
        El servidor vuelve a calcular el total con los precios oficiales y el pago se confirma con un webhook firmado (HMAC-SHA256). Nada que modifiques en el navegador cambia lo que pagas.
      </p>
    </section>
  );
}

/* ---------- Formulario sandbox ---------- */

function SandboxForm({ total, onPay, busy }) {
  const [digits, setDigits] = useState('');
  const [exp, setExp] = useState('12/30');
  const [cvc, setCvc] = useState('123');
  const valid = digits.length === 16 && /^\d{2}\/\d{2}$/.test(exp) && /^\d{3,4}$/.test(cvc);
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onPay(digits);
      }}
    >
      <Notice kind="amber" icon="info">
        <strong>Modo sandbox.</strong> No se cobra nada: el servidor simula a Stripe y dispara el mismo webhook firmado.
      </Notice>
      <div className="test-cards" role="group" aria-label="Tarjetas de prueba">
        {TEST_CARDS.map((c) => (
          <button type="button" key={c.number} className={`test-card ${digits === c.number ? 'is-active' : ''}`} onClick={() => setDigits(c.number)}>
            <span className="mono">{groupCard(c.number)}</span>
            <span className={`pill pill--${c.tone}`}>{c.label}</span>
          </button>
        ))}
      </div>
      <div className="field">
        <label htmlFor="cc">Número de tarjeta</label>
        <input
          id="cc"
          className="input input--mono"
          inputMode="numeric"
          autoComplete="off"
          placeholder="4242 4242 4242 4242"
          value={groupCard(digits)}
          onChange={(e) => setDigits(e.target.value.replace(/\D/g, '').slice(0, 16))}
        />
      </div>
      <div className="form-row">
        <div className="field">
          <label htmlFor="exp">Vencimiento</label>
          <input id="exp" className="input input--mono" placeholder="MM/AA" value={exp} onChange={(e) => setExp(e.target.value.slice(0, 5))} />
        </div>
        <div className="field">
          <label htmlFor="cvc">CVC</label>
          <input id="cvc" className="input input--mono" inputMode="numeric" value={cvc} onChange={(e) => setCvc(e.target.value.replace(/\D/g, '').slice(0, 4))} />
        </div>
      </div>
      <Button variant="primary" size="lg" block disabled={!valid} loading={busy}>
        <Icon name="card" /> Pagar {formatMoney(total)}
      </Button>
    </form>
  );
}

/* ---------- Stripe Payment Element ---------- */

let stripeScript = null;
function loadStripeJs() {
  if (window.Stripe) return Promise.resolve(window.Stripe);
  if (!stripeScript) {
    stripeScript = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://js.stripe.com/v3/';
      s.async = true;
      s.onload = () => (window.Stripe ? resolve(window.Stripe) : reject(new Error('Stripe.js no se inicializó')));
      s.onerror = () => {
        stripeScript = null;
        reject(new Error('No se pudo cargar Stripe.js'));
      };
      document.head.appendChild(s);
    });
  }
  return stripeScript;
}

function StripeForm({ intent, total, onConfirmed }) {
  const mountRef = useRef(null);
  const ctx = useRef({});
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let element;
    let cancelled = false;
    loadStripeJs()
      .then((Stripe) => {
        if (cancelled) return;
        const stripe = Stripe(intent.publishable_key);
        const elements = stripe.elements({
          clientSecret: intent.client_secret,
          locale: 'es-419',
          appearance: {
            theme: 'night',
            variables: {
              colorPrimary: '#C6F135',
              colorBackground: '#0A0E14',
              colorText: '#F2F5F8',
              colorTextSecondary: '#8B98A9',
              colorDanger: '#FF5C5C',
              borderRadius: '12px',
              fontFamily: 'system-ui, sans-serif',
            },
          },
        });
        element = elements.create('payment', { layout: 'tabs' });
        element.on('ready', () => setReady(true));
        element.mount(mountRef.current);
        ctx.current = { stripe, elements };
      })
      .catch((e) => setError(e.message));
    return () => {
      cancelled = true;
      element?.destroy();
    };
  }, [intent.client_secret, intent.publishable_key]);

  const pay = async (e) => {
    e.preventDefault();
    const { stripe, elements } = ctx.current;
    if (!stripe) return;
    setBusy(true);
    setError(null);
    const { error: err } = await stripe.confirmPayment({
      elements,
      redirect: 'if_required',
      confirmParams: { return_url: `${window.location.origin}/wallet` },
    });
    setBusy(false);
    if (err) setError(err.message || 'El pago no se pudo completar');
    else onConfirmed();
  };

  return (
    <form className="form" onSubmit={pay}>
      <div ref={mountRef} className="stripe-mount" />
      {!ready && !error && (
        <div className="row muted">
          <span className="spinner" /> Cargando formulario seguro de Stripe…
        </div>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      <Button variant="primary" size="lg" block disabled={!ready} loading={busy}>
        <Icon name="card" /> Pagar {formatMoney(total)}
      </Button>
      <p className="sel-note">Los datos de tu tarjeta van directo a Stripe; nunca pasan por nuestros servidores.</p>
    </form>
  );
}

/* ---------- Página ---------- */

export default function Checkout() {
  const { user, session } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [checkout, setCheckout] = useState(() => loadCheckout());
  const [phase, setPhase] = useState(() => (checkout?.intent ? 'pay' : 'review')); // review | sealing | pay | confirming | done | failed
  const [crypto, setCrypto] = useState(() => checkout?.crypto || {});
  const [order, setOrder] = useState(() => checkout?.orden || null);
  const [intent, setIntent] = useState(() => checkout?.intent || null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [final, setFinal] = useState(null);
  const now = useNow(1000);

  const lock = checkout?.lock;
  const evento = order?.evento || checkout?.evento;
  const expMs = lockExpiryMs(lock);
  const secondsLeft = expMs ? Math.max(0, Math.round((expMs - now) / 1000)) : null;
  const lockExpired = phase === 'review' && secondsLeft === 0;

  const persist = (patch) => {
    const next = { ...loadCheckout(), ...patch };
    saveCheckout(next);
    setCheckout(next);
  };

  /** RF-26..30 en secuencia: handshake → K → orden cifrada → total del servidor → intento de pago. */
  const sealAndCreate = async () => {
    setError(null);
    setBusy(true);
    setPhase('sealing');
    try {
      const userId = user?.id || decodeJwtPayload(session?.access_token)?.sub;
      const { keyPair, clientPublicKey } = await startHandshake();
      setCrypto({ clientPub: clientPublicKey });
      const hs = await handshake(clientPublicKey);
      setCrypto((c) => ({ ...c, serverPub: hs.server_public_key, salt: hs.salt, handshakeId: hs.handshake_id }));
      const plain = {
        lock_token: lock.lock_token,
        email: user?.email,
        tipo_boleto: 'general',
        cantidad: (lock.asientos || []).length || lock.asiento_ids?.length || 1,
      };
      const sealed = await sealOrder({ keyPair, handshake: hs, userId, order: plain });
      const details = { clientPub: clientPublicKey, serverPub: hs.server_public_key, salt: hs.salt, handshakeId: hs.handshake_id, iv: sealed.iv, aad: sealed.details.aad, ciphertextBytes: sealed.details.ciphertextBytes };
      setCrypto(details);
      const o = await crearOrden({ handshake_id: hs.handshake_id, iv: sealed.iv, ciphertext: sealed.ciphertext });
      setOrder(o);
      const it = await crearIntento(o.orden_id);
      setIntent(it);
      persist({ orden: o, intent: it, crypto: details });
      setPhase('pay');
    } catch (err) {
      setPhase('review');
      setError(err.status === 409 || err.status === 400 ? `${errorMessage(err)}. Si tu apartado venció, vuelve a elegir asientos.` : errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  /** Espera a que el webhook firmado cambie la orden a PAGADA o RECHAZADA (RF-31..33). */
  const pollOrder = useCallback(
    async (ordenId) => {
      setPhase('confirming');
      const started = Date.now();
      while (Date.now() - started < 90000) {
        try {
          const o = await getOrden(ordenId);
          if (o.estado === 'PAGADA' || o.estado === 'RECHAZADA') {
            // Tras PAGADA los boletos se emiten enseguida; se espera un momento a que aparezcan.
            if (o.estado === 'PAGADA' && !(o.boletos || []).length && Date.now() - started < 12000) {
              await new Promise((r) => setTimeout(r, 1200));
              continue;
            }
            setFinal(o);
            setPhase(o.estado === 'PAGADA' ? 'done' : 'failed');
            clearCheckout();
            return;
          }
        } catch (err) {
          if (err.status && err.status !== 404 && err.status < 500) {
            setError(errorMessage(err));
            setPhase('pay');
            return;
          }
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
      setError('El pago tarda más de lo normal. Revisa tu wallet en unos minutos.');
      setPhase('pay');
    },
    [],
  );

  const paySandbox = async (numero) => {
    setBusy(true);
    setError(null);
    try {
      await confirmarSimulado(order.orden_id, numero);
      await pollOrder(order.orden_id);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  // Al volver a esta página con una orden en curso, revisa si ya se resolvió.
  useEffect(() => {
    if (order?.orden_id && phase === 'pay') {
      getOrden(order.orden_id)
        .then((o) => {
          if (o.estado === 'PAGADA' || o.estado === 'RECHAZADA') {
            setFinal(o);
            setPhase(o.estado === 'PAGADA' ? 'done' : 'failed');
            clearCheckout();
          }
        })
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (phase !== 'done') return undefined;
    toast.ok('Pago confirmado. Tus boletos están en tu wallet.');
    const t = setTimeout(() => navigate('/wallet'), 4000);
    return () => clearTimeout(t);
  }, [phase, navigate, toast]);

  if (!checkout && phase !== 'done' && phase !== 'failed') {
    return (
      <main className="page page--narrow">
        <StateBlock icon="seat" title="No tienes asientos apartados" action={<Link className="btn btn--primary" to="/">Ir a la cartelera</Link>}>
          Elige un evento, selecciona tus asientos y apártalos para pagar.
        </StateBlock>
      </main>
    );
  }

  const seats = order?.asientos || lock?.asientos || [];
  const total = order?.total_centavos ?? lock?.total_centavos;

  return (
    <main className="page checkout">
      <header className="page-head">
        <div>
          <TagLine>Checkout</TagLine>
          <h1 className="page-title">Pago seguro</h1>
        </div>
        {secondsLeft != null && phase !== 'done' && phase !== 'failed' && (
          <div className={`lock-timer ${secondsLeft < 60 ? 'is-low' : ''}`}>
            <Icon name="lock" />
            <span>Apartado por</span>
            <strong className="mono">{formatCountdown(secondsLeft)}</strong>
          </div>
        )}
      </header>

      <div className="checkout__grid">
        <div className="stack stack--lg">
          {/* Resumen */}
          <section className="card summary">
            <div className="summary__head">
              <div>
                <h3>{evento?.nombre}</h3>
                <p className="muted">
                  {formatDateLong(evento?.fecha)} · {evento?.hora_inicio}
                  {evento?.hora_fin ? `–${evento.hora_fin}` : ''}
                </p>
              </div>
              <span className="pill">
                {seats.length} {seats.length === 1 ? 'boleto' : 'boletos'}
              </span>
            </div>
            <ul className="sel-list">
              {seats.map((a) => (
                <li key={a.id || `${a.fila}-${a.numero}`}>
                  <span>
                    <strong>
                      Fila {a.fila} · {a.numero}
                    </strong>{' '}
                    <span className="muted">{a.zona}</span>
                  </span>
                  <span className="mono">{formatMoney(a.precio_centavos)}</span>
                </li>
              ))}
            </ul>
            <div className="sel-total">
              <span>{order ? 'Total calculado por el servidor' : 'Total del apartado'}</span>
              <strong>{formatMoney(total)}</strong>
            </div>
            {order && lock?.total_centavos != null && order.total_centavos !== lock.total_centavos && (
              <Notice kind="amber">El servidor recalculó el total con las tarifas vigentes: {formatMoney(order.total_centavos)}.</Notice>
            )}
          </section>

          {/* Paso actual */}
          <section className="card step-card" aria-live="polite">
            {phase === 'review' || phase === 'sealing' ? (
              <div className="stack">
                <div className="step-card__title">
                  <span className="step-num">1</span>
                  <div>
                    <h3>Confirma tu orden</h3>
                    <p className="muted">Ciframos la orden en tu navegador antes de enviarla.</p>
                  </div>
                </div>
                {lockExpired ? (
                  <Notice kind="error">
                    Tu apartado expiró y los asientos se liberaron. <Link to={evento?.id ? `/eventos/${evento.id}` : '/'}>Vuelve a elegirlos</Link>.
                  </Notice>
                ) : (
                  <Button variant="primary" size="lg" block loading={busy} onClick={sealAndCreate}>
                    <Icon name="lock" /> Cifrar y crear orden
                  </Button>
                )}
              </div>
            ) : phase === 'pay' ? (
              <div className="stack">
                <div className="step-card__title">
                  <span className="step-num">2</span>
                  <div>
                    <h3>Paga tu orden</h3>
                    <p className="muted">
                      Orden <code>{ellipsize(order?.orden_id, 8, 4)}</code> · {intent?.modo === 'stripe' ? 'Stripe' : 'Sandbox'}
                    </p>
                  </div>
                </div>
                {intent?.modo === 'stripe' ? (
                  <StripeForm intent={intent} total={total} onConfirmed={() => pollOrder(order.orden_id)} />
                ) : (
                  <SandboxForm total={total} onPay={paySandbox} busy={busy} />
                )}
              </div>
            ) : phase === 'confirming' ? (
              <div className="confirming">
                <span className="spinner spinner--lg" />
                <h3>Confirmando tu pago…</h3>
                <p className="muted">Esperamos el webhook firmado del procesador y la emisión de tus boletos firmados.</p>
              </div>
            ) : phase === 'done' ? (
              <div className="result result--ok">
                <span className="result__icon">
                  <Icon name="check" />
                </span>
                <h3>Pago confirmado</h3>
                <p className="muted">
                  {(final?.boletos || []).length || seats.length} {((final?.boletos || []).length || seats.length) === 1 ? 'boleto firmado' : 'boletos firmados'} con ES256 ya están en tu wallet.
                </p>
                <Button variant="primary" size="lg" onClick={() => navigate('/wallet')}>
                  <Icon name="wallet" /> Ver mis boletos
                </Button>
              </div>
            ) : (
              <div className="result result--fail">
                <span className="result__icon">
                  <Icon name="x" />
                </span>
                <h3>Pago rechazado</h3>
                <p className="muted">El banco rechazó el cargo. Liberamos tus asientos para que puedas intentarlo de nuevo.</p>
                <Link className="btn" to={evento?.id ? `/eventos/${evento.id}` : '/'}>
                  Volver al mapa
                </Link>
              </div>
            )}
            {error && <Notice kind="error">{error}</Notice>}
          </section>
        </div>

        <ProtectionPanel crypto={crypto} phase={phase} />
      </div>
    </main>
  );
}
