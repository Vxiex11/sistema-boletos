/** RF-42 Cartelera: eventos publicados con disponibilidad y precio desde. */
import { Link } from 'react-router-dom';
import { listEventos } from '../api/catalog.js';
import { asList, errorMessage } from '../api/client.js';
import { Icon } from '../components/Icons.jsx';
import { Button, StateBlock, TagLine } from '../components/ui.jsx';
import { useAsync } from '../hooks/useAsync.js';
import { dateParts, formatMoney } from '../lib/format.js';

function Availability({ disponibles, capacidad }) {
  if (capacidad == null) return null;
  const pct = capacidad > 0 ? Math.round(((capacidad - (disponibles ?? 0)) / capacidad) * 100) : 0;
  const low = disponibles != null && capacidad > 0 && disponibles / capacidad < 0.1;
  return (
    <div className="evt__avail">
      <div className="bar" aria-hidden="true">
        <span style={{ width: `${pct}%`, background: disponibles === 0 ? 'var(--red)' : low ? 'var(--amber)' : undefined }} />
      </div>
      <span className="mono">
        {disponibles === 0 ? (
          <span className="red">Agotado</span>
        ) : (
          <>
            <span className={low ? 'amber' : ''}>{disponibles ?? '—'}</span> de {capacidad} lugares libres
          </>
        )}
      </span>
    </div>
  );
}

function EventoTicket({ e, featured }) {
  const d = dateParts(e.fecha);
  const soldOut = e.disponibles === 0;
  return (
    <Link to={`/eventos/${e.id}`} className={`evt ${featured ? 'evt--featured' : ''}`}>
      <div className="evt__stub" aria-hidden="true">
        <span className="evt__wd">{d.weekday}</span>
        <span className="evt__day">{d.day}</span>
        <span className="evt__mon">
          {d.month} {d.year}
        </span>
      </div>
      <div className="evt__body">
        <h3 className="evt__name">{e.nombre}</h3>
        {e.descripcion && <p className="evt__desc">{e.descripcion}</p>}
        <div className="evt__meta">
          <span>
            <Icon name="clock" /> {e.hora_inicio}–{e.hora_fin}
          </span>
          <span className="visually-hidden">{d.weekday} {d.day} {d.month} {d.year}</span>
          {e.capacidad != null && (
            <span>
              <Icon name="seat" /> {e.capacidad} asientos numerados
            </span>
          )}
        </div>
        <Availability disponibles={e.disponibles} capacidad={e.capacidad} />
      </div>
      <div className="evt__cta">
        {e.precio_desde != null && (
          <div className="evt__price">
            <span className="muted">desde</span>
            <strong>{formatMoney(e.precio_desde)}</strong>
          </div>
        )}
        <span className={`btn ${soldOut ? '' : 'btn--primary'}`}>
          {soldOut ? 'Ver mapa' : 'Elegir asientos'}
          <Icon name="arrowRight" />
        </span>
      </div>
    </Link>
  );
}

export default function Cartelera() {
  const { data, error, loading, reload } = useAsync(() => listEventos(), []);
  const eventos = asList(data, 'eventos').filter((e) => !e.estado || e.estado === 'PUBLICADO');

  return (
    <main className="page">
      <section className="hero">
        <TagLine>Cartelera</TagLine>
        <h1 className="hero__title">Boletos firmados que no se pueden clonar.</h1>
        <p className="hero__lead">
          Elige tu función, aparta hasta seis asientos por 10 minutos y recibe boletos con firma digital ES256 y un QR que cambia cada 15 segundos.
        </p>
      </section>

      <section aria-labelledby="proximas" className="stack">
        <div className="row row--between">
          <h2 id="proximas" className="section-title">
            Próximas funciones
          </h2>
          {eventos.length > 0 && <span className="pill">{eventos.length} {eventos.length === 1 ? 'evento' : 'eventos'}</span>}
        </div>

        {loading && !data && (
          <div className="stack" aria-busy="true">
            {[0, 1].map((i) => (
              <div key={i} className="skeleton" style={{ height: 168 }} />
            ))}
          </div>
        )}

        {error && !data && (
          <StateBlock kind="error" title="No pudimos cargar la cartelera" action={<Button onClick={reload}><Icon name="refresh" /> Reintentar</Button>}>
            {errorMessage(error)}. Verifica que el servicio de cartelera (M2) esté en línea.
          </StateBlock>
        )}

        {!loading && !error && eventos.length === 0 && (
          <StateBlock icon="calendar" title="Aún no hay funciones publicadas">
            Cuando un administrador publique un evento aparecerá aquí.
          </StateBlock>
        )}

        <div className="evt-list">
          {eventos.map((e, i) => (
            <EventoTicket key={e.id} e={e} featured={i === 0} />
          ))}
        </div>
      </section>
    </main>
  );
}
