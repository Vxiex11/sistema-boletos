/** RF-41: alta de eventos con zonas y precios, publicación y cancelación. */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { cancelarEvento, crearEvento, listEventos, publicarEvento } from '../../api/catalog.js';
import { asList, errorMessage } from '../../api/client.js';
import { Icon } from '../../components/Icons.jsx';
import { useToast } from '../../components/Toast.jsx';
import { Button, EstadoPill, Modal, Notice, StateBlock } from '../../components/ui.jsx';
import { useAsync } from '../../hooks/useAsync.js';
import { formatMoney } from '../../lib/format.js';

/** "A-F" → [A..F]; "A,B,C" → [A,B,C]; "AA-AC" no se soporta (se toma literal). */
export function parseFilas(text) {
  const out = [];
  for (const part of String(text || '').split(/[,\s]+/).filter(Boolean)) {
    const m = /^([A-Za-z])\s*-\s*([A-Za-z])$/.exec(part);
    if (m) {
      const a = m[1].toUpperCase().charCodeAt(0);
      const b = m[2].toUpperCase().charCodeAt(0);
      for (let c = Math.min(a, b); c <= Math.max(a, b); c++) out.push(String.fromCharCode(c));
    } else out.push(part.toUpperCase());
  }
  return [...new Set(out)];
}

// Lima, ámbar y rojo ya significan selección / apartado / vendido en el mapa: las zonas usan otros tonos.
const ZONE_COLORS = ['#5CC8FF', '#B78CFF', '#FF8A5C', '#4FD1A5', '#F28FD0'];
const blankZone = (i) => ({ nombre: '', precio: '', color: ZONE_COLORS[i % ZONE_COLORS.length], filas: '', asientos: '' });

function in14Days() {
  const d = new Date(Date.now() + 14 * 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function NuevoEvento({ onClose, onCreated }) {
  const [f, setF] = useState({ nombre: '', descripcion: '', fecha: in14Days(), hora_inicio: '19:00', hora_fin: '22:00' });
  const [zonas, setZonas] = useState([{ nombre: 'General', precio: '200', color: ZONE_COLORS[0], filas: 'A-H', asientos: '12' }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const setZ = (i, k) => (e) => setZonas((zs) => zs.map((z, j) => (j === i ? { ...z, [k]: e.target.value } : z)));

  const parsed = useMemo(
    () =>
      zonas.map((z) => ({
        nombre: z.nombre.trim(),
        precio_centavos: Math.round(Number(String(z.precio).replace(',', '.')) * 100),
        color: z.color.toUpperCase(),
        filas: parseFilas(z.filas),
        asientos_por_fila: parseInt(z.asientos, 10),
      })),
    [zonas],
  );
  const capacidad = parsed.reduce((s, z) => s + (z.filas.length * (z.asientos_por_fila || 0) || 0), 0);
  const zonesOk = parsed.length > 0 && parsed.every((z) => z.nombre && z.precio_centavos >= 0 && Number.isFinite(z.precio_centavos) && z.filas.length && z.asientos_por_fila > 0 && z.asientos_por_fila <= 60);
  const valid = f.nombre.trim().length >= 2 && f.fecha && f.hora_inicio && f.hora_fin && zonesOk;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await crearEvento({ ...f, nombre: f.nombre.trim(), descripcion: f.descripcion.trim(), zonas: parsed });
      onCreated();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal onClose={onClose} labelledBy="ne-title">
      <form className="form" onSubmit={submit}>
        <h3 id="ne-title">Nuevo evento</h3>
        <div className="field">
          <label htmlFor="ne-nombre">Nombre</label>
          <input id="ne-nombre" className="input" value={f.nombre} onChange={set('nombre')} placeholder="Noche de Jazz ESCOM" />
        </div>
        <div className="field">
          <label htmlFor="ne-desc">Descripción</label>
          <input id="ne-desc" className="input" value={f.descripcion} onChange={set('descripcion')} />
        </div>
        <div className="form-row">
          <div className="field">
            <label htmlFor="ne-fecha">Fecha</label>
            <input id="ne-fecha" className="input" type="date" value={f.fecha} onChange={set('fecha')} />
          </div>
          <div className="field">
            <label htmlFor="ne-hi">Inicio</label>
            <input id="ne-hi" className="input" type="time" value={f.hora_inicio} onChange={set('hora_inicio')} />
          </div>
          <div className="field">
            <label htmlFor="ne-hf">Fin</label>
            <input id="ne-hf" className="input" type="time" value={f.hora_fin} onChange={set('hora_fin')} />
          </div>
        </div>
        <div className="stack stack--sm">
          <div className="row row--between">
            <span className="field__label">Zonas</span>
            <span className="mono faint">{capacidad} asientos</span>
          </div>
          <div className="zone-editor zone-editor--head" aria-hidden="true">
            <span>Color</span>
            <span>Nombre</span>
            <span>Precio $</span>
            <span>Filas</span>
            <span>Asientos/fila</span>
            <span />
          </div>
          {zonas.map((z, i) => (
            <div key={i} className="zone-editor">
              <input type="color" className="zone-editor__color" value={z.color} onChange={setZ(i, 'color')} aria-label="Color de la zona" />
              <input className="input" placeholder="Nombre" value={z.nombre} onChange={setZ(i, 'nombre')} aria-label="Nombre de la zona" />
              <input className="input input--mono" placeholder="Precio $" inputMode="decimal" value={z.precio} onChange={setZ(i, 'precio')} aria-label="Precio en pesos" />
              <input className="input input--mono" placeholder="Filas A-F" value={z.filas} onChange={setZ(i, 'filas')} aria-label="Filas" />
              <input className="input input--mono" placeholder="Asientos/fila" inputMode="numeric" value={z.asientos} onChange={setZ(i, 'asientos')} aria-label="Asientos por fila" />
              <button type="button" className="icon-btn" disabled={zonas.length === 1} onClick={() => setZonas((zs) => zs.filter((_, j) => j !== i))} aria-label="Quitar zona">
                <Icon name="trash" />
              </button>
            </div>
          ))}
          <Button type="button" size="sm" variant="ghost" onClick={() => setZonas((zs) => [...zs, blankZone(zs.length)])}>
            <Icon name="plus" /> Agregar zona
          </Button>
          <span className="field__hint">Filas como rango (A-F) o lista (A, B, C). Precio en pesos; se guarda en centavos.</span>
        </div>
        {error && <Notice kind="error">{error}</Notice>}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" loading={busy} disabled={!valid}>
            Crear como borrador
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export default function Eventos() {
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(() => listEventos({ todos: true }), []);
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState(null);
  const eventos = asList(data, 'eventos');

  const act = async (e, fn, msg) => {
    setPending(e.id);
    try {
      await fn(e.id);
      toast.ok(msg);
      reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setPending(null);
    }
  };

  return (
    <div className="stack">
      <div className="row row--between">
        <p className="muted">Los eventos nacen como borrador; publícalos para que aparezcan en la cartelera.</p>
        <Button variant="primary" onClick={() => setCreating(true)}>
          <Icon name="plus" /> Nuevo evento
        </Button>
      </div>
      {loading && !data ? (
        <div className="skeleton" style={{ height: 200 }} />
      ) : error && !data ? (
        <StateBlock kind="error" title="No pudimos cargar los eventos" action={<Button onClick={reload}>Reintentar</Button>}>
          {errorMessage(error)}
        </StateBlock>
      ) : eventos.length === 0 ? (
        <StateBlock icon="calendar" title="Todavía no hay eventos" action={<Button variant="primary" onClick={() => setCreating(true)}>Crear el primero</Button>} />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Evento</th>
                <th>Fecha</th>
                <th>Estado</th>
                <th>Ocupación</th>
                <th>Desde</th>
                <th aria-label="Acciones" />
              </tr>
            </thead>
            <tbody>
              {eventos.map((e) => (
                <tr key={e.id}>
                  <td>
                    <Link to={`/eventos/${e.id}`}>
                      <strong>{e.nombre}</strong>
                    </Link>
                  </td>
                  <td className="mono">
                    {e.fecha} {e.hora_inicio}
                  </td>
                  <td>
                    <EstadoPill estado={e.estado} />
                  </td>
                  <td className="mono">{e.capacidad != null ? `${(e.capacidad || 0) - (e.disponibles ?? 0)}/${e.capacidad}` : '—'}</td>
                  <td className="mono">{formatMoney(e.precio_desde)}</td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {e.estado === 'BORRADOR' && (
                      <Button size="sm" variant="primary" loading={pending === e.id} onClick={() => act(e, publicarEvento, `“${e.nombre}” publicado.`)}>
                        Publicar
                      </Button>
                    )}{' '}
                    {e.estado !== 'CANCELADO' && (
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={pending === e.id}
                        onClick={() => window.confirm(`¿Cancelar “${e.nombre}”? Ya no se podrán comprar boletos.`) && act(e, cancelarEvento, `“${e.nombre}” cancelado.`)}
                      >
                        Cancelar
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {creating && (
        <NuevoEvento
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false);
            toast.ok('Evento creado como borrador.');
            reload();
          }}
        />
      )}
    </div>
  );
}
