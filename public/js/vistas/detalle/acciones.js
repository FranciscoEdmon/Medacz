import { estado, panel, aviso, reglas } from '../../estado.js';
import { api } from '../../utils/api.js';
import { esc } from '../../utils/esc.js';
import { mensaje } from '../../utils/mensajes.js';
import { bind } from '../../ui/form.js';
import { listaParaFinalizar } from './checklist.js';

const { estadosTransicion } = reglas;
const { pendiente, enProceso, finalizado, abortado } = reglas.estadosSolicitud;

export function botonEstado(s, id) {
  let accionEstado = '';
  if (estado.cuenta.rol === 'hospital' && s.estado === pendiente) {
    accionEstado = `<button class="btn btn-danger" data-action="${abortado}" data-id="${esc(id)}">Abortar solicitud</button>`;
  }
  if (estado.cuenta.rol === 'ingeniero' && s.estado === pendiente) {
    accionEstado = `<button class="btn btn-primary" data-action="${enProceso}" data-id="${esc(id)}">Aceptar servicio</button>`;
  }
  if (estado.cuenta.rol === 'ingeniero' && s.estado === enProceso) {
    accionEstado = `<button class="btn btn-success" data-action="${finalizado}" data-id="${esc(id)}">Finalizar servicio</button>`;
  }
  return accionEstado;
}

export function vincularAccionesDetalle(s, id, recargar) {
  if (document.getElementById('asignacion')) {
    bind('asignacion', async (d) => {
      if (!confirm('¿Estás seguro de asignar este ingeniero? Una vez confirmada, la asignación no se podrá cambiar.')) {
        return;
      }
      await api('/solicitudes/' + id + '/asignacion', 'PATCH', { ...d, version: s.version });
      await recargar();
      mensaje('Ingeniero asignado.');
    });
  }

  if (document.getElementById('observaciones')) {
    bind('observaciones', async (d) => {
      await api('/solicitudes/' + id + '/observaciones', 'PATCH', { ...d, version: s.version });
      await recargar();
      mensaje('Observaciones guardadas.');
    });
  }

  for (const b of panel.querySelectorAll('[data-action]')) {
    const estado = b.dataset.action;
    if (!estadosTransicion.includes(estado)) continue;
    b.removeAttribute('data-action');
    b.onclick = async () => {
      const datos = { version: s.version, estado };
      if (estado === finalizado) {
        const formulario = document.getElementById('checklist');
        datos.lista = listaParaFinalizar(formulario);
        if (!datos.lista) return;
        datos.observaciones = document.getElementById('observaciones').elements.observaciones.value;
      } else if (!confirm(estado === abortado ? '¿Seguro que deseas abortar esta solicitud?' : '¿Confirmas que aceptas atender este servicio?')) {
        return;
      }
      b.disabled = true;
      try {
        await api('/solicitudes/' + id + '/estado', 'PATCH', datos);
        await recargar();
        mensaje(estado === finalizado ? 'Servicio finalizado. El reporte está disponible.' : 'Estado actualizado.');
        aviso.scrollIntoView({ block: 'center' });
      } catch (e) {
        mensaje(e.message, true);
        aviso.scrollIntoView({ block: 'center' });
        b.disabled = false;
      }
    };
  }

  if (document.getElementById('imprimir')) {
    document.getElementById('imprimir').onclick = () => window.print();
  }
}
