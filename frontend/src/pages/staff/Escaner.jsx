/**
 * Escáner de acceso — RF-34 petición firmada por el dispositivo (X-Device-*) + Bearer de staff,
 * RF-35 Falso, RF-36 Replay, RF-37 Ya ingresó, RF-38 Válido. Cámara con jsQR y modo manual.
 */
import jsQR from 'jsqr';
import { useCallback, useEffect, useRef, useState } from 'react';
import { probarDispositivo, validarAcceso } from '../../api/access.js';
import { listEventos } from '../../api/catalog.js';
import { asList, errorMessage } from '../../api/client.js';
import { ellipsize } from '../../crypto/encoding.js';
import { parseQrContent } from '../../crypto/qr.js';
import { deleteDevice, loadDevice } from '../../crypto/storage.js';
import { Icon } from '../../components/Icons.jsx';
import { useToast } from '../../components/Toast.jsx';
import { Button, Notice, StateBlock, TagLine } from '../../components/ui.jsx';
import { useAsync } from '../../hooks/useAsync.js';
import { formatTime } from '../../lib/format.js';
import Enrolamiento from './Enrolamiento.jsx';

const VERDICT_MS = 3000;
const EVENT_KEY = 'boletos.scanner.evento';

const VERDICTS = {
  Válido: { tone: 'ok', icon: 'check', title: 'Válido', sub: 'Adelante, buen evento' },
  Replay: { tone: 'replay', icon: 'refresh', title: 'Replay', sub: 'Código caducado o reutilizado' },
  Falso: { tone: 'fake', icon: 'x', title: 'Falso', sub: 'Firma o sello no válidos' },
  'Ya ingresó': { tone: 'dup', icon: 'alert', title: 'Ya ingresó', sub: 'Este boleto ya se usó para entrar' },
};

function normalizeVerdict(v) {
  const s = String(v || '').toLowerCase();
  if (s.startsWith('v')) return 'Válido';
  if (s.startsWith('r')) return 'Replay';
  if (s.startsWith('y')) return 'Ya ingresó';
  return 'Falso';
}

/* ---------- Retroalimentación sonora y háptica ---------- */
let audioCtx = null;
function feedback(ok) {
  try {
    navigator.vibrate?.(ok ? 70 : [180, 80, 180]);
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const tones = ok ? [880, 1320] : [220, 180];
    tones.forEach((f, i) => {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = ok ? 'sine' : 'square';
      o.frequency.value = f;
      const t = audioCtx.currentTime + i * 0.12;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.18, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
      o.connect(g).connect(audioCtx.destination);
      o.start(t);
      o.stop(t + 0.12);
    });
  } catch {
    /* sin audio */
  }
}

/* ---------- Veredicto a pantalla completa ---------- */
function VerdictOverlay({ result, onClose }) {
  const key = normalizeVerdict(result.veredicto);
  const v = VERDICTS[key];
  const b = result.boleto;
  useEffect(() => {
    const t = setTimeout(onClose, VERDICT_MS);
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  return (
    <div className={`verdict verdict--${v.tone}`} role="alertdialog" aria-live="assertive" aria-label={`Veredicto: ${v.title}`} onClick={onClose}>
      <div className="verdict__inner">
        <span className="verdict__icon">
          <Icon name={v.icon} />
        </span>
        <h2 className="verdict__title">{v.title}</h2>
        <p className="verdict__sub">{result.motivo || v.sub}</p>
        {b && (
          <div className="verdict__seat">
            {b.evento && <span className="verdict__event">{typeof b.evento === 'string' ? b.evento : b.evento?.nombre}</span>}
            <div className="verdict__facts">
              <div>
                <span>Zona</span>
                <strong>{b.zona}</strong>
              </div>
              <div>
                <span>Fila</span>
                <strong>{b.fila}</strong>
              </div>
              <div>
                <span>Asiento</span>
                <strong>{b.numero}</strong>
              </div>
            </div>
            {b.ticket_id && <span className="verdict__id mono">{ellipsize(b.ticket_id, 8, 4)}</span>}
          </div>
        )}
      </div>
      <div className="verdict__timer" style={{ animationDuration: `${VERDICT_MS}ms` }} />
    </div>
  );
}

/* ---------- Cámara + jsQR ---------- */
function useQrCamera({ enabled, onCode }) {
  const videoRef = useRef(null);
  const [state, setState] = useState('idle'); // idle | starting | running | denied | unsupported | error
  const [errorMsg, setErrorMsg] = useState('');
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;

  useEffect(() => {
    if (!enabled) return undefined;
    if (!navigator.mediaDevices?.getUserMedia) {
      setState('unsupported');
      return undefined;
    }
    let stream;
    let raf;
    let stopped = false;
    let last = 0;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    setState('starting');
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      .then(async (s) => {
        if (stopped) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        const video = videoRef.current;
        video.srcObject = s;
        video.setAttribute('playsinline', 'true');
        await video.play().catch(() => {});
        setState('running');
        const loop = (t) => {
          if (stopped) return;
          raf = requestAnimationFrame(loop);
          if (t - last < 110 || video.readyState < 2) return; // ~9 fps de decodificación basta
          last = t;
          const scale = Math.min(1, 960 / video.videoWidth);
          canvas.width = Math.round(video.videoWidth * scale);
          canvas.height = Math.round(video.videoHeight * scale);
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
          if (code?.data) onCodeRef.current(code.data);
        };
        raf = requestAnimationFrame(loop);
      })
      .catch((e) => {
        if (stopped) return;
        setState(e?.name === 'NotAllowedError' ? 'denied' : 'error');
        setErrorMsg(e?.message || '');
      });
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [enabled]);

  return { videoRef, state, errorMsg };
}

/* ---------- Página ---------- */
export default function Escaner() {
  const [device, setDevice] = useState(undefined);
  useEffect(() => {
    loadDevice()
      .then((d) => setDevice(d || null))
      .catch(() => setDevice(null));
  }, []);

  if (device === undefined) {
    return (
      <main className="page page--narrow">
        <StateBlock kind="loading" title="Cargando identidad del dispositivo…" />
      </main>
    );
  }
  if (!device) return <Enrolamiento onEnrolled={setDevice} />;
  return <Scanner device={device} onForget={() => setDevice(null)} />;
}

function Scanner({ device, onForget }) {
  const toast = useToast();
  const eventos = useAsync(() => listEventos(), []);
  const list = asList(eventos.data, 'eventos');
  const [eventoId, setEventoId] = useState(() => {
    try {
      return localStorage.getItem(EVENT_KEY) || '';
    } catch {
      return '';
    }
  });
  const [camera, setCamera] = useState(false);
  const [manual, setManual] = useState(false);
  const [manualText, setManualText] = useState('');
  const [verdict, setVerdict] = useState(null);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState([]);
  const [deviceError, setDeviceError] = useState(null);
  const lastScan = useRef({ content: '', at: 0 });
  const busyRef = useRef(false);
  const verdictRef = useRef(null);
  verdictRef.current = verdict;

  useEffect(() => {
    if (!eventoId && list.length === 1) setEventoId(String(list[0].id));
  }, [list, eventoId]);
  useEffect(() => {
    try {
      if (eventoId) localStorage.setItem(EVENT_KEY, eventoId);
    } catch {
      /* nada */
    }
  }, [eventoId]);

  const submit = useCallback(
    async (content) => {
      const qr = String(content || '').trim();
      if (!qr || busyRef.current || verdictRef.current) return;
      const t = Date.now();
      if (lastScan.current.content === qr && t - lastScan.current.at < 10000) return; // la cámara lee el mismo QR muchas veces por segundo
      lastScan.current = { content: qr, at: t };
      if (!eventoId) {
        toast.warn('Elige primero el evento que estás validando.');
        return;
      }
      busyRef.current = true;
      setBusy(true);
      try {
        const r = await validarAcceso(device, { qr, eventoId });
        const key = normalizeVerdict(r.veredicto);
        feedback(key === 'Válido');
        setVerdict(r);
        setDeviceError(null);
        setHistory((h) => [{ at: Date.now(), veredicto: key, motivo: r.motivo, boleto: r.boleto }, ...h].slice(0, 12));
      } catch (err) {
        feedback(false);
        if (err.status === 401 || err.status === 403) {
          setDeviceError(errorMessage(err));
        } else toast.error(errorMessage(err));
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [device, eventoId, toast],
  );

  const { videoRef, state: camState, errorMsg } = useQrCamera({ enabled: camera, onCode: submit });
  const closeVerdict = useCallback(() => setVerdict(null), []);

  const testDevice = async () => {
    try {
      const r = await probarDispositivo(device);
      if (r?.valido === false) toast.error('M6 reconoce el certificado pero lo marca como no válido.');
      else toast.ok(`Firma del dispositivo aceptada por M6 (${ellipsize(r?.device_id || device.device_id, 8, 4)}).`);
      setDeviceError(null);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const forget = async () => {
    if (!window.confirm('¿Borrar el certificado y la llave de este dispositivo? Tendrás que enrolarlo de nuevo.')) return;
    await deleteDevice().catch(() => {});
    onForget();
  };

  const parsed = parseQrContent(manualText);

  return (
    <main className="page scanner-page">
      <header className="page-head scanner-head">
        <div>
          <TagLine>Escáner</TagLine>
          <h1 className="page-title">Control de acceso</h1>
        </div>
        <div className="scanner-controls">
          <label className="visually-hidden" htmlFor="evento">
            Evento
          </label>
          <select id="evento" className="select select--sm" value={eventoId} onChange={(e) => setEventoId(e.target.value)}>
            <option value="">{eventos.loading ? 'Cargando eventos…' : list.length ? 'Elige el evento' : 'Sin eventos'}</option>
            {list.map((e) => (
              <option key={e.id} value={e.id}>
                {e.nombre} · {e.fecha}
              </option>
            ))}
          </select>
        </div>
      </header>

      {deviceError && (
        <div style={{ marginBottom: 16 }}>
          <Notice kind="error" icon="shieldOff">
            <strong>M6 rechazó la petición:</strong> {deviceError}. Si el certificado fue revocado, borra este dispositivo y enrólalo de nuevo.
          </Notice>
        </div>
      )}
      {eventos.error && !list.length && (
        <div style={{ marginBottom: 16 }}>
          <Notice kind="amber">No pudimos cargar los eventos: {errorMessage(eventos.error)}.</Notice>
        </div>
      )}

      <div className="scanner-grid">
        <section className="viewfinder" aria-label="Cámara">
          <video ref={videoRef} muted playsInline className={camState === 'running' ? 'is-on' : ''} />
          <div className="viewfinder__frame" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
            {camState === 'running' && <i className="viewfinder__laser" />}
          </div>
          {camState !== 'running' && (
            <div className="viewfinder__idle">
              {camState === 'starting' ? (
                <>
                  <span className="spinner" /> <p>Abriendo cámara…</p>
                </>
              ) : camState === 'denied' ? (
                <p>Permiso de cámara denegado. Actívalo en tu navegador o usa el modo manual.</p>
              ) : camState === 'unsupported' ? (
                <p>La cámara requiere HTTPS o localhost. Usa el modo manual.</p>
              ) : camState === 'error' ? (
                <p>No se pudo abrir la cámara{errorMsg ? `: ${errorMsg}` : ''}.</p>
              ) : (
                <>
                  <Icon name="camera" />
                  <p>Apunta al QR del boleto. Se valida automáticamente.</p>
                </>
              )}
              {camState !== 'starting' && camState !== 'unsupported' && (
                <Button variant="primary" onClick={() => setCamera(true)} disabled={camera && camState === 'starting'}>
                  <Icon name="camera" /> Activar cámara
                </Button>
              )}
            </div>
          )}
          {busy && (
            <div className="viewfinder__busy">
              <span className="spinner" /> Validando…
            </div>
          )}
          {camState === 'running' && (
            <button className="viewfinder__stop btn btn--sm" onClick={() => setCamera(false)}>
              Detener
            </button>
          )}
        </section>

        <aside className="stack">
          <section className="card device-card">
            <div className="row row--between">
              <div className="row" style={{ gap: 10 }}>
                <span className="device-card__icon">
                  <Icon name="device" />
                </span>
                <div>
                  <strong>{device.device_name}</strong>
                  <div className="mono faint" style={{ fontSize: '0.72rem' }}>
                    serie {ellipsize(String(device.serial || ''), 10, 4)}
                  </div>
                </div>
              </div>
              <span className="pill pill--lime">
                <Icon name="shield" /> Enrolado
              </span>
            </div>
            <p className="sel-note">Cada validación va firmada con la llave ECDSA no exportable de este dispositivo y su certificado X.509.</p>
            <div className="row">
              <Button size="sm" onClick={testDevice}>
                Probar firma
              </Button>
              <Button size="sm" variant="ghost" onClick={forget}>
                Olvidar dispositivo
              </Button>
            </div>
          </section>

          <section className="card">
            <button className="manual-toggle" onClick={() => setManual((m) => !m)} aria-expanded={manual}>
              <Icon name="keyboard" /> Validar pegando el código
              <span className="mono faint">{manual ? '−' : '+'}</span>
            </button>
            {manual && (
              <form
                className="form"
                style={{ marginTop: 14 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  lastScan.current = { content: '', at: 0 };
                  submit(manualText);
                }}
              >
                <textarea className="textarea" placeholder="B1~eyJhbGciOi…~…" value={manualText} onChange={(e) => setManualText(e.target.value)} spellCheck={false} />
                {manualText && (
                  <p className={`sel-note ${parsed ? '' : 'amber'}`}>
                    {parsed ? `Formato B1 · ventana ${parsed.w} · sesión ${ellipsize(parsed.sessionId, 6, 4)}` : 'No parece un código B1; se enviará igual para que M6 lo juzgue.'}
                  </p>
                )}
                <Button variant="primary" block loading={busy} disabled={!manualText.trim()}>
                  Validar
                </Button>
              </form>
            )}
          </section>

          <section className="card">
            <div className="row row--between">
              <h3>Últimas lecturas</h3>
              <span className="mono faint">{history.length}</span>
            </div>
            {history.length === 0 ? (
              <p className="muted sel-empty">Aún no hay lecturas en esta sesión.</p>
            ) : (
              <ul className="scan-history">
                {history.map((h) => (
                  <li key={h.at}>
                    <span className={`vdot vdot--${VERDICTS[h.veredicto].tone}`} />
                    <span className="scan-history__main">
                      <strong>{h.veredicto}</strong>
                      <span className="muted">{h.boleto ? `${h.boleto.zona} · ${h.boleto.fila}-${h.boleto.numero}` : h.motivo}</span>
                    </span>
                    <span className="mono faint">{formatTime(h.at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>

      {verdict && <VerdictOverlay result={verdict} onClose={closeVerdict} />}
    </main>
  );
}
