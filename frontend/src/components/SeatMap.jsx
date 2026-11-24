/**
 * RF-43 Mapa interactivo del auditorio: asientos agrupados por zona y fila, coloreados por zona y
 * por estado. Cada asiento es un <button> (accesible con teclado y lector de pantalla).
 */
import { memo, useMemo } from 'react';
import { formatMoney } from '../lib/format.js';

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

const STATE_LABEL = { DISPONIBLE: 'disponible', BLOQUEADO: 'apartado', VENDIDO: 'vendido' };

const Seat = memo(function Seat({ seat, estado, selected, mine, zonaNombre, precio, aisle, onToggle, disabled }) {
  const available = estado === 'DISPONIBLE';
  const cls = [
    'seat',
    `seat--${(estado || 'DISPONIBLE').toLowerCase()}`,
    selected && 'seat--selected',
    mine && 'seat--mine',
    aisle && 'seat--aisle',
  ]
    .filter(Boolean)
    .join(' ');
  const label = `${zonaNombre}, fila ${seat.fila}, asiento ${seat.numero}, ${formatMoney(precio)}, ${mine ? 'apartado por ti' : selected ? 'seleccionado' : STATE_LABEL[estado] || estado}`;
  return (
    <button
      type="button"
      className={cls}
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

export default function SeatMap({ zonas, asientos, estados, selected, mine, onToggle, locked }) {
  const groups = useMemo(() => groupSeats(zonas, asientos), [zonas, asientos]);
  return (
    <div className="venue" role="group" aria-label="Mapa de asientos">
      <div className="stage" aria-hidden="true">
        <span>Escenario</span>
      </div>
      {groups.map(({ zona, rows }) => (
        <section key={zona.id} className="zone" style={{ '--zc': zona.color || '#8B98A9' }} aria-label={`Zona ${zona.nombre}`}>
          <header className="zone__head">
            <span className="zone__swatch" />
            <span className="zone__name">{zona.nombre}</span>
            <span className="zone__price mono">{formatMoney(zona.precio_centavos)}</span>
          </header>
          <div className="zone__rows">
            {rows.map(({ fila, seats }) => {
              const half = Math.ceil(seats.length / 2);
              return (
                <div className="seat-row" key={fila}>
                  <span className="row-label">{fila}</span>
                  <div className="seats">
                    {seats.map((s, i) => (
                      <Seat
                        key={s.id}
                        seat={s}
                        estado={estados.get(String(s.id)) || s.estado}
                        selected={selected.has(String(s.id))}
                        mine={mine.has(String(s.id))}
                        zonaNombre={zona.nombre}
                        precio={zona.precio_centavos}
                        aisle={i === half && seats.length > 6}
                        onToggle={onToggle}
                        disabled={locked}
                      />
                    ))}
                  </div>
                  <span className="row-label">{fila}</span>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
