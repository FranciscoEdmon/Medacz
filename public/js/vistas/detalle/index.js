import { estado, panel, aviso, reglas } from '../../estado.js';
import { api } from '../../utils/api.js';
import { esc } from '../../utils/esc.js';
import { area, select } from '../../ui/campos.js';
import { form } from '../../ui/form.js';
import { card, claseEstadoSolicitud, table } from '../../ui/tabla.js';
import { botonEstado, vincularAccionesDetalle } from './acciones.js';
import { renderizarChecklist, vincularChecklist } from './checklist.js';
import { renderizarSeguimiento } from './seguimiento.js';

const { pendiente, enProceso, finalizado } = reglas.estadosSolicitud;

export async function detalle(id) {
  const s = await api('/solicitudes/' + id);
  aviso.hidden = true;

  let asignacion = '';
  if (estado.cuenta.rol === 'administrador' && (s.estado === pendiente || s.ingeniero)) {
    const users = await api('/usuarios');
    if (s.ingeniero) {
      const ingeniero = users.find((u) => u.identificador === s.ingeniero);
      asignacion = `<div class="alert alert-info mb-0" role="status"><strong>Ingeniero asignado:</strong> ${esc(ingeniero?.nombre_completo || ingeniero?.nombre || 'Identificador ' + s.ingeniero)}. Esta asignación no se puede cambiar.</div>`;
    } else if (s.estado === pendiente) {
      asignacion = form(
        'asignacion',
        select(
          'ingeniero',
          'Asignar ingeniero',
          users.filter((u) => u.rol === 'ingeniero' && u.activo).map((u) => [u.identificador, u.nombre_completo || u.nombre])
        ),
        'Asignar'
      );
    }
  }

  const claseEstado = claseEstadoSolicitud(s.estado);
  const seguimiento = renderizarSeguimiento(s, id, claseEstado, botonEstado(s, id));

  const dato = (etiqueta, valor, ancho = 'col-12 col-md-6') =>
    `<div class="${ancho}"><dl class="border rounded p-3 h-100 mb-0"><dt class="small text-body-secondary fw-semibold">${esc(etiqueta)}</dt><dd class="mt-1 mb-0">${valor}</dd></dl></div>`;

  const datosSolicitud = card(`
      <h2 class="h5 mb-3">Detalles de la solicitud</h2>
      <div class="row g-3">
        ${dato('Tipo de servicio', esc(s.tipo))}
        ${dato('Estado actual', `<span class="badge ${claseEstado}">${esc(s.estado)}</span>`)}
        ${dato('Fecha de registro', esc(new Date(s.fecha).toLocaleString('es-MX')))}
        ${dato('Equipo', esc(s.equipo_registrado.nombre))}
        ${dato('Número de serie', esc(s.equipo_registrado.serie))}
        ${dato('Descripción', `<span class="medacz-multiline">${esc(s.descripcion)}</span>`, 'col-12')}
      </div>
    `);

  panel.innerHTML =
    seguimiento +
    datosSolicitud +
    (asignacion ? card(`<h2 class="h5 mb-3">Asignación de ingeniero</h2>${asignacion}`) : '') +
    renderizarChecklist(s) +
    card(
      '<h2 class="h5">Observaciones técnicas</h2>' +
        (estado.cuenta.rol === 'ingeniero' && s.estado === enProceso
          ? form('observaciones', area('observaciones', 'Observaciones', s.observaciones))
          : `<p class="medacz-multiline">${esc(s.observaciones || 'Sin observaciones')}</p>`)
    ) +
    card(
      '<h2 class="h5">Actividad de la solicitud</h2>' +
        table(
          ['Fecha', 'Estado', 'Movimiento'],
          s.eventos.map((x) => [esc(new Date(x.fecha).toLocaleString('es-MX')), esc(x.estado), esc(x.nota)])
        )
    ) +
    (s.estado === finalizado
      ? '<button class="btn btn-outline-secondary d-print-none mb-4" id="imprimir">Imprimir reporte</button>'
      : '');

  const recargar = () => detalle(id);
  vincularChecklist(s, id, recargar);
  vincularAccionesDetalle(s, id, recargar);
}
