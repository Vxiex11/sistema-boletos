/** RF-16 códigos de enrolamiento de un solo uso (10 min) · RF-17 revocación de dispositivos. */
import { useState } from 'react';
import { crearCodigoEnrolamiento, listDevices, revocarDevice } from '../../api/admin.js';
import { asList, errorMessage } from '../../api/client.js';
import { ellipsize } from '../../crypto/encoding.js';
import { Icon } from '../../components/Icons.jsx';
import { useToast } from '../../components/Toast.jsx';
import { Button, StateBlock } from '../../components/ui.jsx';
import { useAsync } from '../../hooks/useAsync.js';
import { useNow } from '../../hooks/useNow.js';
import { formatCountdown, formatDateTime, toEpochMs } from '../../lib/format.js';

function CodeCard({ code, onDone }) {
  const now = useNow(1000);
  const toast = useToast();
  const exp = toEpochMs(code.expires_at);
  const left = exp ? Math.max(0, Math.round((exp - now) / 1000)) : null;
  const expired = left === 0;
  return (
    <section className={`card code-card ${expired ? 'is-expired' : ''}`} aria-live="polite">
      <div className="row row--between">
        <div>
          <strong>Código para “{code.device_name}”</strong>
          <p className="muted" style={{ fontSize: '0.88rem' }}>
            En el dispositivo abre Escáner e ingresa este código. Solo sirve una vez.
          </p>
        </div>
        <button className="icon-btn" onClick={onDone} aria-label="Cerrar">
          <Icon name="x" />
        </button>
      </div>
      <div className="code-card__code mono" aria-label={`Código ${code.code.split('').join(' ')}`}>
        {code.code.split('').map((c, i) => (
          <span key={i}>{c}</span>
        ))}
      </div>
      <div className="row row--between">
        <span className={`pill ${expired ? 'pill--red' : left < 120 ? 'pill--amber' : 'pill--lime'}`}>
          <Icon name="clock" /> {expired ? 'Expirado' : `Expira en ${formatCountdown(left)}`}
        </span>
        <Button
          size="sm"
          onClick={() =>
            navigator.clipboard
              ?.writeText(code.code)
              .then(() => toast.ok('Código copiado.'))
              .catch(() => toast.error('No se pudo copiar.'))
          }
        >
          <Icon name="copy" /> Copiar
        </Button>
      </div>
    </section>
  );
}

export default function Dispositivos() {
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(() => listDevices(), []);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState(null);
  const [pending, setPending] = useState(null);
  const devices = asList(data, 'devices', 'dispositivos');

  const generate = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await crearCodigoEnrolamiento(name.trim());
      setCode({ ...r, device_name: name.trim() });
      setName('');
      reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (d) => {
    if (!window.confirm(`¿Revocar “${d.name}”? Su certificado entra a la CRL y ya no podrá validar boletos.`)) return;
    setPending(d.device_id);
    try {
      await revocarDevice(d.device_id);
      toast.ok(`“${d.name}” revocado.`);
      reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setPending(null);
    }
  };

  return (
    <div className="stack stack--lg">
      <div className="devices-top">
        <form className="card form" onSubmit={generate}>
          <div>
            <h3>Enrolar un escáner</h3>
            <p className="muted" style={{ fontSize: '0.9rem', marginTop: 4 }}>
              Genera un código de un solo uso. El dispositivo crea su llave, pide su certificado a la CA de dispositivos y queda listo.
            </p>
          </div>
          <div className="field">
            <label htmlFor="dev-name">Nombre del dispositivo</label>
            <input id="dev-name" className="input" placeholder="Puerta norte" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          </div>
          <Button variant="primary" loading={busy} disabled={name.trim().length < 2}>
            <Icon name="key" /> Generar código
          </Button>
        </form>
        {code && <CodeCard code={code} onDone={() => setCode(null)} />}
      </div>

      {loading && !data ? (
        <div className="skeleton" style={{ height: 180 }} />
      ) : error && !data ? (
        <StateBlock kind="error" title="No pudimos cargar los dispositivos" action={<Button onClick={reload}>Reintentar</Button>}>
          {errorMessage(error)}
        </StateBlock>
      ) : devices.length === 0 ? (
        <StateBlock icon="device" title="Ningún dispositivo enrolado">
          Genera un código para enrolar el primer escáner.
        </StateBlock>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Dispositivo</th>
                <th>Serie del certificado</th>
                <th>Enrolado</th>
                <th>Estado</th>
                <th aria-label="Acciones" />
              </tr>
            </thead>
            <tbody>
              {devices.map((d) => {
                const revoked = d.activo === false || !!d.revoked_at;
                const enrolled = !!d.enrolled_at;
                return (
                  <tr key={d.device_id} className={revoked ? 'is-muted' : ''}>
                    <td>
                      <strong>{d.name}</strong>
                      <div className="mono faint" style={{ fontSize: '0.72rem' }}>
                        {ellipsize(d.device_id, 8, 4)}
                      </div>
                    </td>
                    <td className="mono">{d.serial ? ellipsize(String(d.serial), 12, 6) : '—'}</td>
                    <td className="mono">{enrolled ? formatDateTime(d.enrolled_at) : 'pendiente'}</td>
                    <td>
                      <span className={`pill ${revoked ? 'pill--red' : enrolled ? 'pill--lime' : 'pill--amber'}`}>{revoked ? 'Revocado' : enrolled ? 'Activo' : 'Esperando código'}</span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {!revoked && (
                        <Button size="sm" variant="danger" loading={pending === d.device_id} onClick={() => revoke(d)}>
                          Revocar
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
