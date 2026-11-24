/** Explicación visual del flujo criptográfico completo (CONTRATOS §9), pensada para la presentación. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icons.jsx';
import { TagLine } from '../components/ui.jsx';

const STEPS = [
  {
    mod: 'M1',
    title: 'Te identificas',
    text: 'Tu contraseña se guarda como hash Argon2id. Al entrar recibes un JWT firmado con ES256 que dura 15 minutos y un refresh token que cambia en cada uso.',
    algos: ['Argon2id', 'JWT ES256', 'Refresh rotativo'],
    stops: 'Robo de base de datos, fuerza bruta y sesiones robadas: si un refresh viejo se reutiliza, se revoca toda la familia.',
    rf: 'RF-01 – RF-09',
  },
  {
    mod: 'M2',
    title: 'Eliges y apartas asientos',
    text: 'El mapa llega por WebSocket. Cada actualización trae un HMAC calculado con una llave derivada solo para tu conexión; el navegador lo verifica antes de pintarla. Al apartar recibes un lock_token firmado.',
    algos: ['HKDF-SHA256', 'HMAC-SHA256', 'Redis SET NX'],
    stops: 'Mapas falsificados en tránsito y dobles ventas: el bloqueo es atómico (todos o ninguno) y expira solo.',
    rf: 'RF-41 – RF-48',
  },
  {
    mod: 'M3',
    title: 'Pagas con un canal cifrado',
    text: 'Tu navegador y el servidor acuerdan una llave con ECDH sin enviarla, la derivan con HKDF y cifran la orden con AES-256-GCM. El servidor recalcula el total y el pago se confirma con un webhook firmado.',
    algos: ['ECDH P-256', 'HKDF-SHA256', 'AES-256-GCM', 'Webhook HMAC'],
    stops: 'Manipulación del precio desde el navegador, reenvío de órdenes y webhooks falsos o repetidos.',
    rf: 'RF-26 – RF-33',
  },
  {
    mod: 'M4',
    title: 'Se emite tu boleto firmado',
    text: 'Solo si el pago está confirmado, el emisor arma el boleto en JSON canónico y lo firma como JWS ES256 con una llave certificada por nuestra PKI. Un asiento solo puede tener un boleto.',
    algos: ['JWS ES256', 'SHA-256', 'X.509 signing'],
    stops: 'Boletos inventados o duplicados: cambiar un solo byte invalida la firma.',
    rf: 'RF-49 – RF-56',
  },
  {
    mod: 'M5',
    title: 'Lo guardas en tu wallet',
    text: 'Se guarda cifrado en tu navegador con una llave AES no exportable. La firma se verifica sin conexión y el QR añade un sello HMAC que cambia cada 15 segundos.',
    algos: ['AES-GCM local', 'ES256 offline', 'HMAC 15 s'],
    stops: 'Capturas de pantalla y reenvíos: un QR copiado deja de servir en menos de 30 segundos.',
    rf: 'RF-19 – RF-25',
  },
  {
    mod: 'M6',
    title: 'Entras al evento',
    text: 'El escáner tiene su propio certificado y firma cada lectura. El servidor revisa la firma del boleto, el sello del QR y que no haya entrado antes; cada intento queda en una bitácora encadenada.',
    algos: ['ECDSA r‖s', 'CRL', 'Hash chain + HMAC'],
    stops: 'Escáneres piratas, boletos clonados, reingresos y alteración del registro de accesos.',
    rf: 'RF-34 – RF-40',
  },
];

const QR_PARTS = [
  { key: 'B1', label: 'Versión', sample: 'B1', text: 'Formato del contenido. Permite cambiarlo en el futuro sin ambigüedad.' },
  { key: 'jws', label: 'Boleto JWS', sample: 'eyJhbGciOiJFUzI1NiIs…ZmQ.Mz…Ag', text: 'El boleto firmado por el emisor con ES256: evento, asiento, titular y vigencia.' },
  { key: 'sid', label: 'session_id', sample: 'q7Z1…Hw', text: 'Identifica la sesión de QR del teléfono. Con ella la puerta re-deriva la llave sin preguntar a la wallet.' },
  { key: 'exp', label: 'exp', sample: '1765281600', text: 'Hasta cuándo vale esa sesión (12 h). Entra en la derivación de la llave.' },
  { key: 'w', label: 'Ventana w', sample: '117685440', text: 'floor(tiempo / 15). Cambia cada 15 segundos.' },
  { key: 'mac', label: 'Sello MAC', sample: 'p3K9…x0', text: 'HMAC-SHA256(SK_session, ticket_id | w). Sin la llave de sesión nadie puede generar el de la siguiente ventana.' },
];

const VERDICTS = [
  { tone: 'ok', title: 'Válido', text: 'Firma, sello y ventana correctos; primer ingreso.' },
  { tone: 'replay', title: 'Replay', text: 'El sello es auténtico pero viejo: alguien reusó una captura.' },
  { tone: 'fake', title: 'Falso', text: 'Firma del boleto o sello MAC inválidos, o evento equivocado.' },
  { tone: 'dup', title: 'Ya ingresó', text: 'Boleto legítimo que ya se usó: no hay segunda entrada.' },
];

export default function ComoFunciona() {
  const [part, setPart] = useState('mac');
  const active = QR_PARTS.find((p) => p.key === part);
  return (
    <main className="page how">
      <section className="hero">
        <TagLine>Cómo funciona</TagLine>
        <h1 className="hero__title">Seis pasos, ninguna confianza ciega.</h1>
        <p className="hero__lead">
          Cada módulo del sistema verifica lo que recibe con criptografía, desde que te registras hasta que cruzas la puerta. Así se protege un boleto de principio a fin.
        </p>
      </section>

      <ol className="flow">
        {STEPS.map((s, i) => (
          <li key={s.mod} className="flow__step">
            <div className="flow__num" aria-hidden="true">
              <span className="mono">{String(i + 1).padStart(2, '0')}</span>
            </div>
            <div className="flow__card">
              <div className="flow__head">
                <span className="flow__mod mono">{s.mod}</span>
                <h2 className="flow__title">{s.title}</h2>
              </div>
              <p className="flow__text">{s.text}</p>
              <div className="chip-list">
                {s.algos.map((a) => (
                  <span key={a} className="algo">
                    {a}
                  </span>
                ))}
              </div>
              <p className="flow__stops">
                <Icon name="shield" />
                <span>
                  <strong>Evita:</strong> {s.stops}
                </span>
              </p>
              <span className="flow__rf mono">{s.rf}</span>
            </div>
          </li>
        ))}
      </ol>

      <section className="how-section">
        <div className="stack stack--sm">
          <TagLine>Anatomía del QR</TagLine>
          <h2>Lo que lleva el código que muestras en la puerta</h2>
          <p className="muted how-lead">Toca cada parte para ver qué hace.</p>
        </div>
        <div className="qr-anatomy card">
          <div className="qr-anatomy__string mono" role="tablist" aria-label="Partes del QR">
            {QR_PARTS.map((p, i) => (
              <span key={p.key} className="qr-anatomy__piece">
                <button role="tab" aria-selected={part === p.key} className={`seg seg--${p.key}`} onClick={() => setPart(p.key)}>
                  {p.sample}
                </button>
                {i < QR_PARTS.length - 1 && <span className="faint">~</span>}
              </span>
            ))}
          </div>
          <div className={`qr-anatomy__detail seg-border--${active.key}`}>
            <strong>{active.label}</strong>
            <p>{active.text}</p>
          </div>
        </div>
      </section>

      <section className="how-section how-two">
        <div className="stack">
          <div className="stack stack--sm">
            <TagLine>PKI propia</TagLine>
            <h2>Una raíz, tres intermedias</h2>
            <p className="muted how-lead">La raíz solo firma intermedias. Cada intermedia emite un tipo de certificado y publica su propia lista de revocación.</p>
          </div>
          <div className="pki card">
            <div className="pki__root">
              <Icon name="key" />
              <div>
                <strong>Boletos Root CA</strong>
                <span className="mono faint">ECDSA P-256 · 10 años · pathLen 1</span>
              </div>
            </div>
            <div className="pki__children">
              {[
                ['services', 'mTLS entre servicios', 'serverAuth + clientAuth'],
                ['devices', 'Escáneres de acceso', 'clientAuth · 2 años'],
                ['signing', 'Firma de boletos', 'codeSigning · nonRepudiation'],
              ].map(([n, d, e]) => (
                <div key={n} className="pki__node">
                  <strong className="mono">{n}</strong>
                  <span>{d}</span>
                  <span className="mono faint">{e}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="stack">
          <div className="stack stack--sm">
            <TagLine>En la puerta</TagLine>
            <h2>Cuatro respuestas posibles</h2>
            <p className="muted how-lead">El escáner muestra el veredicto a pantalla completa y cada intento se encadena en la bitácora.</p>
          </div>
          <ul className="verdict-legend">
            {VERDICTS.map((v) => (
              <li key={v.title} className={`verdict-legend__item vtone--${v.tone}`}>
                <strong>{v.title}</strong>
                <span>{v.text}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="how-cta card">
        <div>
          <h3>Pruébalo en vivo</h3>
          <p className="muted">Aparta un asiento y abre la consola de red: verás la orden viajar cifrada.</p>
        </div>
        <Link to="/" className="btn btn--primary">
          Ir a la cartelera <Icon name="arrowRight" />
        </Link>
      </section>
    </main>
  );
}
