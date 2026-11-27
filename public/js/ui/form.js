import { mensaje } from '../utils/mensajes.js';

export const form = (id, html, label = 'Guardar', cancelar = '') =>
  `<form id="${id}" class="row g-3">
      ${html}
      <div class="col-12 d-flex justify-content-end gap-2 border-top pt-3 mt-4">
        ${cancelar ? `<button class="btn btn-danger" type="button" data-cancelar-${cancelar}>Cancelar</button>` : ''}
        <button class="btn btn-primary" type="submit">${label}</button>
      </div>
    </form>`;

export function bind(id, fn) {
  document.getElementById(id).onsubmit = async (e) => {
    e.preventDefault();
    const b = e.target.querySelector('button[type=submit],button:not([type])');
    b.disabled = true;
    try {
      await fn(Object.fromEntries(new FormData(e.target)));
    } catch (err) {
      mensaje(err.message, true);
    } finally {
      b.disabled = false;
    }
  };
}
