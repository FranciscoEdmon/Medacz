import { esc } from '../utils/esc.js';
import { reglas } from '../estado.js';

export const card = (html) =>
  `<section class="card bg-white shadow-sm p-3 p-md-4 mb-4">${html}</section>`;

export const table = (heads, rows) =>
  `<div class="table-responsive" tabindex="0">
      <table class="table table-hover align-middle small text-nowrap">
        <thead class="table-light">
          <tr>${heads.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>
        </thead>
        <tbody>
          ${
          rows.length
            ? rows.map((row) => `<tr>${row.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')
            : `<tr><td colspan="${heads.length}">Todavía no hay registros.</td></tr>`
        }
        </tbody>
      </table>
    </div>`;

export const btn = (text, action, id) =>
  `<button class="btn btn-sm btn-outline-secondary me-2" data-action="${action}" data-id="${id}">${esc(text)}</button>`;

const { pendiente, enProceso, finalizado, abortado } = reglas.estadosSolicitud;
const clasesEstado = {
  [pendiente]: 'bg-warning text-dark',
  [enProceso]: 'bg-primary',
  [finalizado]: 'bg-success',
  [abortado]: 'bg-danger',
};

export function claseEstadoSolicitud(estado) {
  return clasesEstado[estado] || 'bg-secondary';
}
