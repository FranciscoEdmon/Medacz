import { reglas } from '../../estado.js';
import { esc } from '../../utils/esc.js';
import { card } from '../../ui/tabla.js';

const { pendiente, enProceso, finalizado, abortado } = reglas.estadosSolicitud;

export function renderizarSeguimiento(s, id, claseEstado, accionEstado) {
  const indiceActual = { [pendiente]: 0, [enProceso]: 1, [finalizado]: 2, [abortado]: 1 }[s.estado] ?? 0;
  const pasos = [
    { estado: pendiente, titulo: 'Solicitud recibida' },
    {
      estado: s.estado === abortado ? abortado : enProceso,
      titulo: s.estado === abortado ? 'Solicitud cancelada' : 'Servicio en atención',
    },
    { estado: finalizado, titulo: 'Servicio finalizado' },
  ];

  const pasosHtml = pasos
    .map((paso, i) => {
      const evento = s.eventos.find((x) => x.estado === paso.estado);
      const cancelado = s.estado === abortado && i === 1;
      const completo = s.estado === finalizado || i < indiceActual || (s.estado === abortado && i === 0);
      const actual = i === indiceActual && !completo && !cancelado;
      const clase = cancelado ? 'is-cancelled' : completo ? 'is-complete' : actual ? 'is-current' : '';

      return `<li class="medacz-paso ${clase}" ${actual ? 'aria-current="step"' : ''}>
          <span class="medacz-paso-marca">${i + 1}</span>
          <span class="medacz-paso-texto">
            <strong>${esc(paso.titulo)}</strong>
            ${evento ? `<small>${esc(new Date(evento.fecha).toLocaleString('es-MX'))}</small>` : ''}
          </span>
        </li>`;
    })
    .join('');

  return card(`
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-4">
        <button class="btn btn-sm btn-outline-secondary" type="button" data-action="volver-solicitudes">← Volver a solicitudes</button>
        <span class="badge ${claseEstado}">${esc(s.estado)}</span>
      </div>
      <p class="small text-body-secondary mb-1">Seguimiento de servicio</p>
      <h2 class="h4 mb-4">OS-${String(id).padStart(8, '0')}</h2>
      <ol class="medacz-seguimiento" aria-label="Progreso de la solicitud">${pasosHtml}</ol>
      ${accionEstado ? `<div class="d-flex justify-content-end border-top pt-3 mt-3">${accionEstado}</div>` : ''}
    `);
}
