export async function api(ruta, method = 'GET', body) {
  const r = await fetch('/api' + ruta, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  if (r.status === 401) {
    location.replace('/login.html');
    throw Error('Sesión vencida');
  }
  if (r.status === 204) return null;

  const data = await r.json();
  if (!r.ok) throw Error(data.error || 'No se pudo completar la operación');
  return data;
}
