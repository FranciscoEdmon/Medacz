export function instalarDialogos() {
  document.addEventListener('click', event => {
    const trigger = event.target.closest('[data-dialog]');
    if (trigger) document.querySelector(trigger.dataset.dialog).showModal();
  });
  document.addEventListener('cancel', event => {
    if (event.target.matches('dialog.modal')) event.preventDefault();
  }, true);
}

export function cerrarModal(modalElement, despues) {
  const cerrado = new Promise(resolve => {
    modalElement.addEventListener('close', () => {
      resolve();
      despues?.();
    }, { once: true });
  });
  modalElement.close();
  return cerrado;
}

export function vincularCancelacion(modalElement, formulario, despues) {
  modalElement.querySelector(`[data-cancelar-${formulario}]`).onclick = () => {
    if (!confirm('¿Seguro que deseas cancelar? Se descartarán los cambios ingresados.')) return;
    cerrarModal(modalElement, despues);
  };
}
