/**
 * RF-43 Mapa interactivo del auditorio: escenario arriba y filas en arcos concéntricos que miran
 * hacia él. Cada asiento es un <button> (accesible con teclado y lector de pantalla).
 *
 * Geometría (en "pasos" de asiento, el CSS los multiplica por --pitch): la fila k está a una distancia
 * R del foco del escenario; un asiento desplazado dx del centro sube dx²/2R y gira hacia el foco.
 */
import { memo, useEffect, useMemo, useRef } from 'react';
import { formatMoney, zoneLabel } from '../lib/format.js';

const sortFila = (a, b) => a.length - b.length || a.localeCompare(b, 'es');

export function groupSeats(zonas, asientos) {
  const byZone = new Map(zonas.map((z) => [String(z.id), { zona: z, rows: new Map() }]));
  for (const a of asientos) {
    const g = byZone.get(String(a.zona_id));
    if (!g) continue;
    const fila = String(a.fila);
    if (!g.rows.has(fila)) g.rows.set(fila, []);
    g.rows.get(fila).push(a);
  }
  return [...byZone.values()].map((g) => ({
    zona: g.zona,
    rows: [...g.rows.entries()].sort(([a], [b]) => sortFila(a, b)).map(([fila, seats]) => ({ fila, seats: seats.sort((x, y) => x.numero - y.numero) })),
  }));
}

const R0 = 24; // distancia del foco a la primera fila
const ROW_STEP = 1.3; // separación entre filas
const ZONE_STEP = 2.2; // espacio extra entre zonas (rótulo)
const AISLE = 0.7; // pasillo central
const TURN = 0.5; // fracción del giro real (girar del todo distrae)

function arc(dx, r) {
  return { lift: (dx * dx) / (2 * r), rot: (-dx / r) * (180 / Math.PI) * TURN };
}

const STATE_LABEL = { DISPONIBLE: 'disponible', BLOQUEADO: 'apartado por otra persona', VENDIDO: 'vendido' };

const Seat = memo(function Seat({ seat, estado, selected, mine, zonaNombre, precio, aisle, geo, onToggle, disabled }) {
  const ref = useRef(null);
  const prev = useRef(estado);
  // Destello breve cuando el estado cambia en vivo (WebSocket), no al montar.
  useEffect(() => {
    if (prev.current === estado) return undefined;
    prev.current = estado;
    const el = ref.current;
    if (!el) return undefined;
    el.classList.remove('seat--flash');
    void el.offsetWidth; // reinicia la animación
    el.classList.add('seat--flash');
    const t = setTimeout(() => el.classList.remove('seat--flash'), 800);
    return () => clearTimeout(t);
  }, [estado]);

  const available = estado === 'DISPONIBLE';
  const cls = ['seat', `seat--${(estado || 'DISPONIBLE').toLowerCase()}`, selected && 'seat--selected', mine && 'seat--mine', aisle && 'seat--aisle']
    .filter(Boolean)
    .join(' ');
  const label = `${zonaNombre}, fila ${seat.fila}, asiento ${seat.numero}, ${formatMoney(precio)}, ${mine ? 'apartado por ti' : selected ? 'en tu selección' : STATE_LABEL[estado] || estado}`;
  return (
    <button
      ref={ref}
      type="button"
      className={cls}
      style={{ '--lift': geo.lift.toFixed(3), '--rot': geo.rot.toFixed(2) }}
      aria-label={label}
      title={label}
      aria-pressed={selected}
      disabled={(!available && !selected) || disabled}
      onClick={() => onToggle(seat)}
    >
      <span>{seat.numero}</span>
    </button>
  );
});

/** Escenario: telón con bambalina de festones, piernas laterales y proscenio curvo. */
function Stage() {
  const swags = [];
  for (let x = 640; x > 0; x -= 64) swags.push(`Q${x - 32} 46 ${x - 64} 24`);
  return (
    <div className="stage">
      <svg viewBox="0 0 640 128" className="stage__art" aria-hidden="true" preserveAspectRatio="xMidYMin meet">
        <path className="stage__floor" d="M52 20 H588 V92 Q320 132 52 92 Z" />
        <path className="stage__leg" d="M0 0 H78 C70 38 62 78 84 120 C54 113 26 110 0 114 Z" />
        <path className="stage__leg" d="M640 0 H562 C570 38 578 78 556 120 C586 113 614 110 640 114 Z" />
        <path className="stage__valance" d={`M0 0 H640 V24 ${swags.join(' ')} Z`} />
        <text className="stage__label" x="320" y="88" textAnchor="middle">
          Escenario
        </text>
      </svg>
    </div>
  );
}

export default function SeatMap({ zonas, asientos, estados, selected, mine, onToggle, locked }) {
  const groups = useMemo(() => groupSeats(zonas, asientos), [zonas, asientos]);

  // Distancia al foco de cada fila (en pasos de asiento).
  const layout = useMemo(() => {
    let k = 0;
    return groups.map((g, zi) =>
      g.rows.map((row) => {
        const r = R0 + k * ROW_STEP + zi * ZONE_STEP;
        k += 1;
        const n = row.seats.length;
        const hasAisle = n > 6;
        const half = Math.ceil(n / 2);
        const c = (n - 1 + (hasAisle ? AISLE : 0)) / 2;
        const seats = row.seats.map((s, i) => arc(i + (hasAisle && i >= half ? AISLE : 0) - c, r));
        const label = arc(c + 1.05, r);
        return { r, half, hasAisle, seats, label };
      }),
    );
  }, [groups]);

  return (
    <div className="venue" role="group" aria-label="Mapa de asientos del auditorio">
      <Stage />
      {groups.map(({ zona, rows }, zi) => (
        <section key={zona.id} className={`zone zone--${zi % 3}`} aria-label={`Zona ${zoneLabel(zona.nombre)}, ${formatMoney(zona.precio_centavos)} por asiento`}>
          <header className="zone__head">
            <span className="zone__name">{zoneLabel(zona.nombre)}</span>
            <span className="zone__price num">{formatMoney(zona.precio_centavos)}</span>
          </header>
          <div className="zone__rows">
            {rows.map(({ fila, seats }, ri) => {
              const geo = layout[zi][ri];
              const labelStyle = { '--lift': geo.label.lift.toFixed(3) };
              return (
                <div className="seat-row" key={fila}>
                  <span className="row-label" style={labelStyle} aria-hidden="true">
                    {fila}
                  </span>
                  {seats.map((s, i) => (
                    <Seat
                      key={s.id}
                      seat={s}
                      estado={estados.get(String(s.id)) || s.estado}
                      selected={selected.has(String(s.id))}
                      mine={mine.has(String(s.id))}
                      zonaNombre={zoneLabel(zona.nombre)}
                      precio={zona.precio_centavos}
                      aisle={geo.hasAisle && i === geo.half}
                      geo={geo.seats[i]}
                      onToggle={onToggle}
                      disabled={locked}
                    />
                  ))}
                  <span className="row-label" style={labelStyle} aria-hidden="true">
                    {fila}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
