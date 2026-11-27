import { estado, actividades, reglas } from '../../estado.js';
import { api } from '../../utils/api.js';
import { esc } from '../../utils/esc.js';
import { mensaje } from '../../utils/mensajes.js';
import { field, select } from '../../ui/campos.js';
import { bind, form } from '../../ui/form.js';
import { card, table } from '../../ui/tabla.js';

const { resultadosChecklist, faltaAnomalia } = reglas;
const { enProceso } = reglas.estadosSolicitud;

export function renderizarChecklist(s) {
  return card(
    '<h2 class="h5">Lista de verificación</h2>' +
      (estado.cuenta.rol === 'ingeniero' && s.estado === enProceso
        ? form(
            'checklist',
            actividades
              .map((a, i) => {
                const f = s.lista?.find((x) => x.actividad === a);
                return (
                  `<fieldset class="col-12 border rounded p-3"><legend class="fs-6 fw-semibold">${esc(a)}</legend><div class="row g-3">` +
                  select('r' + i, 'Resultado', [['', 'Seleccionar'], ...resultadosChecklist], f?.resultado) +
                  field('a' + i, 'Anomalía (obligatoria si no cumple)', f?.anomalia, 'text', false) +
                  '</div></fieldset>'
                );
              })
              .join(''),
            'Guardar checklist'
          )
        : table(
            ['Actividad', 'Resultado', 'Anomalía'],
            (s.lista || []).map((x) => [esc(x.actividad), esc(x.resultado), esc(x.anomalia)])
          ))
  );
}

function datosChecklist(leerResultado, leerAnomalia) {
  return actividades.map((actividad, i) => ({
    actividad,
    resultado: leerResultado(i),
    anomalia: leerAnomalia(i),
  }));
}

export function listaParaFinalizar(formulario) {
  for (const [i] of actividades.entries()) {
    const anomalia = formulario.elements['a' + i];
    const anomaliaPendiente = faltaAnomalia(formulario.elements['r' + i].value, anomalia.value);
    if (!formulario.elements['r' + i].value || anomaliaPendiente) {
      mensaje('Completa la actividad: ' + actividades[i], true);
      const campo = anomaliaPendiente ? anomalia : formulario.elements['r' + i];
      campo.setCustomValidity(anomaliaPendiente ? 'Describe la anomalía de esta actividad.' : 'Selecciona un resultado.');
      campo.focus();
      campo.reportValidity();
      campo.setCustomValidity('');
      return;
    }
  }
  return datosChecklist(i => formulario.elements['r' + i].value, i => formulario.elements['a' + i].value.trim());
}

export function vincularChecklist(s, id, recargar) {
  if (document.getElementById('checklist')) {
    bind('checklist', async (d) => {
      await api('/solicitudes/' + id + '/checklist', 'PUT', {
        version: s.version,
        lista: datosChecklist(i => d['r' + i], i => d['a' + i]),
      });
      await recargar();
      mensaje('Checklist guardado.');
    });
  }
}
