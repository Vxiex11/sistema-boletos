/** Explicación visual del flujo criptográfico completo (CONTRATOS §9), pensada para la presentación. */
import { useState } from 'react';
import { Link } from 'react-router-dom';

const STEPS = [
  {
    mod: 'M1',
    modName: 'Identidad',
    title: 'Te identificas',
    text: 'Tu contraseña se guarda como hash Argon2id. Al entrar recibes un JWT firmado con ES256 que dura 15 minutos y un refresh token que cambia en cada uso.',
    algos: ['Argon2id', 'JWT ES256', 'refresh rotativo'],
    stops: 'Robo de base de datos, fuerza bruta y sesiones robadas: si un refresh viejo se reutiliza, se revoca toda la familia.',
    rf: 'RF-01 a RF-09',
  },
  {
    mod: 'M2',
    modName: 'Cartelera y asientos',
    title: 'Eliges y apartas asientos',
    text: 'El mapa llega por WebSocket. Cada actualización trae un HMAC calculado con una llave derivada solo para tu conexión; el navegador lo verifica antes de pintarla. Al apartar recibes un lock_token firmado.',
    algos: ['HKDF-SHA256', 'HMAC-SHA256', 'Redis SET NX'],
    stops: 'Mapas falsificados en tránsito y dobles ventas: el bloqueo es atómico (todos o ninguno) y expira solo.',
    rf: 'RF-41 a RF-48',
  },
  {
    mod: 'M3',
    modName: 'Pagos',
    title: 'Pagas con un canal cifrado',
    text: 'Tu navegador y el servidor acuerdan una llave con ECDH sin enviarla, la derivan con HKDF y cifran la orden con AES-256-GCM. El servidor recalcula el total y el pago se confirma con un webhook firmado.',
    algos: ['ECDH P-256', 'HKDF-SHA256', 'AES-256-GCM', 'Webhook HMAC'],
    stops: 'Manipulación del precio desde el navegador, reenvío de órdenes y webhooks falsos o repetidos.',
    rf: 'RF-26 a RF-33',
  },
  {
    mod: 'M4',
    modName: 'Emisión',
    title: 'Se emite tu boleto firmado',
    text: 'Solo si el pago está confirmado, el emisor arma el boleto en JSON canónico y lo firma como JWS ES256 con una llave certificada por nuestra PKI. Un asiento solo puede tener un boleto.',
    algos: ['JWS ES256', 'SHA-256', 'certificado X.509 de firma'],
    stops: 'Boletos inventados o duplicados: cambiar un solo byte invalida la firma.',
    rf: 'RF-49 a RF-56',
  },
  {
    mod: 'M5',
    modName: 'Wallet',
    title: 'Lo guardas en tu wallet',
    text: 'Se guarda cifrado en tu navegador con una llave AES no exportable. La firma se verifica sin conexión y el QR añade un sello HMAC que cambia cada 15 segundos.',
    algos: ['AES-GCM local', 'ES256 sin conexión', 'HMAC cada 15 s'],
    stops: 'Capturas de pantalla y reenvíos: un QR copiado deja de servir en menos de 30 segundos.',
    rf: 'RF-19 a RF-25',
  },
  {
    mod: 'M6',
    modName: 'Acceso',
    title: 'Entras al evento',
    text: 'El escáner tiene su propio certificado y firma cada lectura. El servidor revisa la firma del boleto, el sello del QR y que no haya entrado antes; cada intento queda en una bitácora encadenada.',
    algos: ['ECDSA', 'CRL', 'cadena de hashes con HMAC'],
    stops: 'Escáneres piratas, boletos clonados, reingresos y alteración del registro de accesos.',
    rf: 'RF-34 a RF-40',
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
  { tone: 'ok', title: 'Válido', text: 'Firma, sello y ventana correctos, y es el primer ingreso.' },
  { tone: 'replay', title: 'Replay', text: 'El sello es auténtico pero viejo: alguien reusó una captura.' },
  { tone: 'fake', title: 'Falso', text: 'La firma del boleto o el sello MAC no son válidos, o es de otra función.' },
  { tone: 'dup', title: 'Ya ingresó', text: 'Boleto legítimo que ya se usó: no hay segunda entrada.' },
];

const PKI = [
  ['services', 'mTLS entre servicios', 'serverAuth, clientAuth'],
  ['devices', 'Escáneres de acceso', 'clientAuth, 2 años'],
  ['signing', 'Firma de boletos', 'codeSigning, nonRepudiation'],
];

const listJoin = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`);

export default function ComoFunciona() {
  const [part, setPart] = useState('mac');
  const active = QR_PARTS.find((p) => p.key === part);
  return (
    <main className="page how">
      <section className="hero">
        <h1 className="hero__title">Cómo funciona</h1>
        <p className="hero__lead">Del registro a la puerta, cada parte del sistema comprueba con criptografía lo que recibe. Este es el recorrido de un boleto, en seis pasos.</p>
      </section>

      <section className="program" aria-labelledby="program-title">
        <h2 id="program-title" className="program__title">
          El recorrido de un boleto
        </h2>
        <ol className="program__list">
          {STEPS.map((s, i) => (
            <li key={s.mod} className="act">
              <div className="act__head">
                <span className="act__num" aria-hidden="true">
                  {i + 1}
                </span>
                <h3 className="act__title">{s.title}</h3>
                <span className="act__leader" aria-hidden="true" />
                <span className="act__mod">
                  {s.modName} <span className="muted">({s.mod})</span>
                </span>
              </div>
              <div className="act__body">
                <p>{s.text}</p>
                <p className="act__algos">
                  <span className="muted">Usa</span> {listJoin(s.algos)}.
                </p>
                <p className="act__stops">
                  <strong>Evita:</strong> {s.stops}
                </p>
                <p className="act__rf">Requisitos {s.rf}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="how-band" aria-labelledby="qr-title">
        <div className="how-band__inner">
          <div className="how-band__intro">
            <h2 id="qr-title">Lo que lleva el código que muestras en la puerta</h2>
            <p className="muted">Toca cada parte del contenido del QR para ver qué hace.</p>
          </div>
          <div className="qr-anatomy">
            <div className="qr-anatomy__string mono" role="tablist" aria-label="Partes del QR">
              {QR_PARTS.map((p, i) => (
                <span key={p.key} className="qr-anatomy__piece">
                  <button role="tab" aria-selected={part === p.key} className="seg" onClick={() => setPart(p.key)}>
                    {p.sample}
                  </button>
                  {i < QR_PARTS.length - 1 && <span className="qr-anatomy__sep">~</span>}
                </span>
              ))}
            </div>
            <div className="qr-anatomy__detail" role="tabpanel">
              <p className="qr-anatomy__label">{active.label}</p>
              <p>{active.text}</p>
            </div>
          </div>
        </div>
      </section>

      <div className="how-two">
        <section aria-labelledby="pki-title" className="stack">
          <div className="stack stack--sm">
            <h2 id="pki-title">Una raíz, tres intermedias</h2>
            <p className="muted how-lead">La raíz solo firma intermedias. Cada intermedia emite un tipo de certificado y publica su propia lista de revocación.</p>
          </div>
          <div className="pki">
            <p className="pki__root">
              <strong>Boletos Root CA</strong>
              <span className="muted">ECDSA P-256, 10 años, pathLen 1</span>
            </p>
            <ul className="pki__children">
              {PKI.map(([n, d, e]) => (
                <li key={n}>
                  <strong className="mono">{n}</strong>
                  <span>{d}</span>
                  <span className="muted">{e}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section aria-labelledby="verdicts-title" className="stack">
          <div className="stack stack--sm">
            <h2 id="verdicts-title">Cuatro respuestas posibles</h2>
            <p className="muted how-lead">El escáner muestra el veredicto a pantalla completa y cada intento queda encadenado en la bitácora.</p>
          </div>
          <ul className="verdict-legend">
            {VERDICTS.map((v) => (
              <li key={v.title}>
                <span className={`verdict-legend__chip vtone--${v.tone}`}>{v.title}</span>
                <span>{v.text}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="how-cta">
        <div>
          <h2>Pruébalo en vivo</h2>
          <p className="muted">Aparta un asiento y abre las herramientas de red del navegador: verás la orden viajar cifrada.</p>
        </div>
        <Link to="/" className="btn btn--primary btn--lg">
          Ir a la cartelera
        </Link>
      </section>
    </main>
  );
}
