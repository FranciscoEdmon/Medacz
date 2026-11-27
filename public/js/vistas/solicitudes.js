import { estado, panel, aviso, reglas } from '../estado.js';
import { api } from '../utils/api.js';
import { esc } from '../utils/esc.js';
import { mensaje } from '../utils/mensajes.js';
import { area, field, select } from '../ui/campos.js';
import { bind, form } from '../ui/form.js';
import { btn, card, claseEstadoSolicitud } from '../ui/tabla.js';
import { cerrarModal, vincularCancelacion } from '../ui/dialogos.js';

const { estadosPorVista, tiposServicio, fechasInvertidas } = reglas;

export async function solicitudes(historial = false) {
  const query = new URLSearchParams({
    pagina: String(estado.pagina),
    vista: historial ? 'historial' : 'activas',
  });
  for (const [key, value] of Object.entries(estado.filtrosSolicitud)) {
    if (value) query.set(key, value);
  }

  const data = await api('/solicitudes?' + query);
  const puedeCrear = estado.cuenta.rol === 'hospital' && !historial;
  const equiposDisponibles = puedeCrear ? await api('/equipos') : [];

  let hospitales = [];
  let ingenieros = [];
  if (historial && estado.cuenta.rol === 'administrador') {
    const [h, u] = await Promise.all([api('/hospitales'), api('/usuarios')]);
    hospitales = h;
    ingenieros = u.filter((x) => x.rol === 'ingeniero');
  }

  let filtros = select(
    'estado',
    'Estado',
    [
      ['', historial ? 'Todos los cerrados' : 'Todas las activas'],
      ...(historial ? estadosPorVista.historial : estadosPorVista.activas),
    ],
    estado.filtrosSolicitud.estado
  );

  if (historial) {
    filtros +=
      field('desde', 'Desde', estado.filtrosSolicitud.desde, 'date', false) +
      field('hasta', 'Hasta', estado.filtrosSolicitud.hasta, 'date', false);

    if (estado.cuenta.rol === 'administrador') {
      filtros +=
        select(
          'hospital',
          'Hospital',
          [['', 'Todos los hospitales'], ...hospitales.map((x) => [x.identificador, x.nombre])],
          estado.filtrosSolicitud.hospital
        ) +
        select(
          'ingeniero',
          'Ingeniero',
          [['', 'Todos los ingenieros'], ...ingenieros.map((x) => [x.identificador, x.nombre_completo || x.nombre])],
          estado.filtrosSolicitud.ingeniero
        );
    }
  }

  const tarjetas = data.resultados.map((x) => {
    const descripcion = String(x.descripcion ?? '');
    const resumen = descripcion.length > 60 ? descripcion.slice(0, 57) + '...' : descripcion;
    const badge = claseEstadoSolicitud(x.estado);

    const hospital =
      historial && estado.cuenta.rol === 'administrador'
        ? `<p class="small text-body-secondary mb-1">Hospital: ${esc(hospitales.find((h) => h.identificador === x.hospital)?.nombre || '—')} · Ingeniero: ${esc(ingenieros.find((i) => i.identificador === x.ingeniero)?.nombre || 'Sin asignar')}</p>`
        : '';

    return `<article class="card h-100 shadow-sm medacz-solicitud-card" role="button" tabindex="0" data-action="detalle" data-id="${esc(x.identificador)}" aria-label="Abrir solicitud OS-${esc(String(x.identificador).padStart(8, '0'))}">
        <div class="card-body d-flex flex-column">
          <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
            <div>
              <p class="small text-body-secondary mb-1">OS-${esc(String(x.identificador).padStart(8, '0'))} · ${esc(new Date(x.fecha).toLocaleString('es-MX'))}</p>
              <h3 class="h5 mb-0">${esc(x.equipo_registrado?.nombre || 'Equipo #' + x.equipo)}</h3>
            </div>
            <span class="badge ${badge}">${esc(x.estado)}</span>
          </div>
          <p class="small mb-1"><strong>Serie:</strong> ${esc(x.equipo_registrado?.serie || '—')} <span class="mx-1">·</span> <strong>Servicio:</strong> ${esc(x.tipo)}</p>
          <p class="mb-2">${esc(resumen)}${resumen !== descripcion ? '…' : ''}</p>
          ${hospital}
          <span class="small text-primary fw-semibold mt-auto pt-2">Abrir seguimiento y detalles <span aria-hidden="true">→</span></span>
        </div>
      </article>`;
  });

  const listado = tarjetas.length
    ? `<div class="row row-cols-1 row-cols-xl-2 g-3 mx-0 my-1">${tarjetas.join('')}</div>`
    : '<div class="alert alert-light border mb-0">No hay solicitudes para mostrar.</div>';

  panel.innerHTML =
    card(`
        <div class="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-4">
          <div>
            <h2 class="h5 mb-1">${historial ? 'Historial de solicitudes' : 'Solicitudes de servicio'}</h2>
            <p class="small text-body-secondary mb-0">Consulta el estado y los datos de cada servicio solicitado.</p>
          </div>
          ${puedeCrear ? '<button class="btn btn-primary" type="button" data-dialog="#modal-solicitud">Solicitud Nueva</button>' : ''}
        </div>
        <div id="filtros-solicitudes" class="row g-3 mb-3">${filtros}</div>
        ${listado}
        <div class="d-flex gap-2 border-top pt-3 mt-3">
          ${btn('Anterior', 'anterior', 0)}
          <span class="align-self-center">Página ${estado.pagina}</span>
          ${btn('Siguiente', 'siguiente', 0)}
        </div>
      `) +
    (puedeCrear
      ? `
        <dialog class="modal" id="modal-solicitud" tabindex="-1" aria-labelledby="titulo-modal-solicitud">
          <div class="modal-dialog modal-dialog-centered modal-lg">
            <div class="modal-content">
              <div class="modal-header">
                <div>
                  <h2 class="modal-title fs-5" id="titulo-modal-solicitud">Solicitud Nueva</h2>
                  <p class="small text-body-secondary mb-0">Describe el servicio requerido para uno de tus equipos.</p>
                </div>
              </div>
              <div class="modal-body">
                ${form(
                'solicitud',
                select('equipo', 'Equipo', [['', 'Seleccionar'], ...equiposDisponibles.map((x) => [x.identificador, x.nombre + ' · ' + x.serie])]) +
                  select('tipo', 'Tipo', tiposServicio) +
                  area('descripcion', 'Descripción de la falla o requerimiento', '', true),
                'Registrar solicitud',
                'solicitud'
              )}
              </div>
            </div>
          </div>
        </dialog>`
      : '');

  panel.querySelectorAll('.medacz-solicitud-card').forEach((tarjeta) => {
    tarjeta.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        tarjeta.click();
      }
    };
  });

  panel.querySelectorAll('#filtros-solicitudes input, #filtros-solicitudes select').forEach((input) => {
    input.onchange = async () => {
      const nuevos = Object.fromEntries(
        [...panel.querySelectorAll('#filtros-solicitudes [name]')].map((x) => [x.name, x.value])
      );
      if (fechasInvertidas(nuevos.desde, nuevos.hasta)) {
        mensaje('La fecha inicial no puede ser posterior a la final', true);
        return;
      }
      estado.filtrosSolicitud = nuevos;
      estado.pagina = 1;
      aviso.hidden = true;
      try {
        await solicitudes(historial);
      } catch (e) {
        mensaje(e.message, true);
      }
    };
  });

  panel.querySelector('[data-action=anterior]').disabled = estado.pagina === 1;
  panel.querySelector('[data-action=siguiente]').disabled = !data.siguiente;

  if (puedeCrear) {
    const modalElement = document.getElementById('modal-solicitud');
    vincularCancelacion(modalElement, 'solicitud', () => solicitudes().catch((error) => mensaje(error.message, true)));

    bind('solicitud', async (d) => {
      const resultado = await api('/solicitudes', 'POST', d);
      await cerrarModal(modalElement);
      await solicitudes();
      if (resultado.ingeniero) {
        mensaje('Solicitud registrada y asignada a un ingeniero.');
      } else {
        mensaje(
          'Solicitud registrada; queda pendiente porque no hay ingenieros activos disponibles.',
          false,
          true
        );
      }
    });
  }
}
