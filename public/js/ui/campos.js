import { esc } from '../utils/esc.js';
import { reglas } from '../estado.js';

const { limites } = reglas;

export function instalarValidacionCampos() {
  document.addEventListener('input', ({ target }) => {
    if (!target.matches('form#equipo input[type=text], form#hospital input[type=text]')) return;
    target.setCustomValidity(reglas.error(target.form.id, target.name, target.value));
  });
}

export const field = (name, label, value = '', type = 'text', required = true, maxlength = limites.campoPanelMax) =>
  `<label class="col-12 col-md-6">
      <span class="form-label d-block">${esc(label)}</span>
      <input class="form-control bg-white" name="${name}" type="${type}" value="${esc(value)}" ${required ? 'required' : ''} ${type === 'password' ? `minlength="${limites.claveMin}" autocomplete="new-password"` : ''} maxlength="${maxlength}">
    </label>`;

export const passwordField = (name, label, required = true) =>
  `<div class="col-12 col-md-6">
      <label class="form-label d-block" for="${name}">${esc(label)}</label>
      <div class="input-group">
        <input id="${name}" class="form-control bg-white" name="${name}" type="password" ${required ? 'required' : ''} minlength="${limites.claveMin}" maxlength="${limites.claveMax}" autocomplete="new-password">
        <button class="btn btn-outline-secondary" type="button" data-mostrar-clave aria-label="Mostrar contraseña" title="Mostrar contraseña" aria-pressed="false">Mostrar</button>
      </div>
    </div>`;

export const select = (name, label, options, value = '') =>
  `<label class="col-12 col-md-6">
      <span class="form-label d-block">${esc(label)}</span>
      <select class="form-select bg-white" name="${name}" required>
        ${options
        .map((o) => {
          const [v, t] = Array.isArray(o) ? o : [o, o];
          return `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(t)}</option>`;
        })
        .join('')}
      </select>
    </label>`;

export const area = (name, label, value = '', required = false) =>
  `<label class="col-12">
      <span class="form-label d-block">${esc(label)}</span>
      <textarea class="form-control bg-white" rows="3" name="${name}" maxlength="${limites.textoLargoMax}" ${required ? 'required' : ''}>${esc(value)}</textarea>
    </label>`;
