/** RF-42 Cartelera: eventos publicados con disponibilidad y precio desde. */
import { Link } from 'react-router-dom';
import { listEventos } from '../api/catalog.js';
import { asList, errorMessage } from '../api/client.js';
import { Icon } from '../components/Icons.jsx';
import { Button, StateBlock } from '../components/ui.jsx';
import { useAsync } from '../hooks/useAsync.js';
import { dateParts, formatMoney, formatWhen } from '../lib/format.js';

/** Medidor delgado: la parte llena son los lugares ya tomados (como las butacas vendidas del mapa). */
function Availability({ disponibles, capacidad }) {
  if (capacidad == null) return null;
  const libres = disponibles ?? 0;
  const pct = capacidad > 0 ? Math.round(((capacidad - libres) / capacidad) * 100) : 0;
  const low = disponibles != null && capacidad > 0 && libres / capacidad < 0.1;
  return (
    <div className="marquee__avail">
      <div className="meter" aria-hidden="true">
        <span style={{ width: `${pct}%` }} />
      </div>
      <span className={`num ${disponibles === 0 ? 'bad-text' : low ? 'warn-text' : 'muted'}`}>
        {disponibles === 0 ? 'Agotado' : `${disponibles ?? '—'} de ${capacidad} lugares libres`}
      </span>
    </div>
  );
}

function Funcion({ e }) {
  const d = dateParts(e.fecha);
  const soldOut = e.disponibles === 0;
  return (
    <li className="marquee__row">
      <div className="marquee__date" aria-hidden="true">
        <span className="marquee__day">{d.dayNum}</span>
        <span className="marquee__month">{d.monthLong}</span>
      </div>
      <div className="marquee__body">
        <h3 className="marquee__name">
          <Link to={`/eventos/${e.id}`}>{e.nombre}</Link>
        </h3>
        <p className="marquee__when">{formatWhen(e.fecha, e.hora_inicio, e.hora_fin)}</p>
        {e.descripcion && <p className="marquee__desc">{e.descripcion}</p>}
        <Availability disponibles={e.disponibles} capacidad={e.capacidad} />
      </div>
      <div className="marquee__cta">
        {e.precio_desde != null && (
          <p className="marquee__price">
            desde <strong className="num">{formatMoney(e.precio_desde)}</strong>
          </p>
        )}
        {/* Visual: toda la fila es el enlace del nombre (ver .marquee__name a::after) */}
        <span className={`btn ${soldOut ? '' : 'btn--primary'}`} aria-hidden="true">
          {soldOut ? 'Ver el mapa' : 'Elegir asientos'}
        </span>
      </div>
    </li>
  );
}

export default function Cartelera() {
  const { data, error, loading, reload } = useAsync(() => listEventos(), []);
  const eventos = asList(data, 'eventos').filter((e) => !e.estado || e.estado === 'PUBLICADO');

  return (
    <main className="page cartelera">
      <section className="hero">
        <h1 className="hero__title">Funciones en el auditorio de ESCOM</h1>
        <p className="hero__lead">
          Elige tu asiento en el mapa y paga en línea. Cada boleto va firmado digitalmente y su código QR cambia cada 15 segundos, así que una captura de pantalla no sirve para entrar.
        </p>
      </section>

      <section aria-labelledby="proximas">
        <h2 id="proximas" className="visually-hidden">
          Próximas funciones
        </h2>

        {loading && !data && (
          <div className="stack" aria-busy="true">
            {[0, 1].map((i) => (
              <div key={i} className="placeholder" style={{ height: 180 }} />
            ))}
          </div>
        )}

        {error && !data && (
          <StateBlock
            kind="error"
            title="No pudimos cargar la cartelera"
            action={
              <Button onClick={reload}>
                <Icon name="refresh" /> Reintentar
              </Button>
            }
          >
            {errorMessage(error)}. Revisa que el servicio de cartelera (M2) esté en línea y vuelve a intentarlo.
          </StateBlock>
        )}

        {!loading && !error && eventos.length === 0 && (
          <StateBlock icon="calendar" title="Todavía no hay funciones publicadas">
            Cuando la administración publique una función, aparecerá aquí con su mapa de asientos.
          </StateBlock>
        )}

        {eventos.length > 0 && (
          <ol className="marquee">
            {eventos.map((e) => (
              <Funcion key={e.id} e={e} />
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}
