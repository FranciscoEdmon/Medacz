const reglas = require('../public/js/reglas');
const { encriptar, desencriptar } = require('./cifrado');
const express = require('express');
const crypto = require('node:crypto');
const path = require('node:path');
const { transaccion } = require('./db');
const { notas } = require('./notificaciones');
const { derivar, verificar, resumen } = require('./seguridad');
const { fallo, texto, nombre, usuario: usuarioLogin, id, opcion, clave, checklist, textoOpcional } = require('./validacion');
const asyncRoute = fn => (req, res, next) => Promise.resolve().then(() => fn(req, res, next)).catch(next);
const ahora = () => new Date().toISOString();

function validarDato(formulario, campo, valor, maximo) {
  const dato = texto(valor, campo, maximo).normalize('NFC');
  const error = reglas.error(formulario, campo, dato);
  if (error) throw fallo(400, campo + ': ' + error);
  return dato;
}

function crearApp(pool) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '128kb', strict: true }));
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'same-origin');
    if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
    next();
  });
  // Límite en memoria para una instancia. No confiar en X-Forwarded-For sin configurar el proxy.
  const intentos = new Map();
  const limitar = (req, res, next) => {
    const now = Date.now();
    for (const [key, entry] of intentos) if (entry.hasta < now) intentos.delete(key);
    const entry = intentos.get(req.ip) || { numero: 0, hasta: now + 15 * 60 * 1000 };
    if (++entry.numero > 20 || (!intentos.has(req.ip) && intentos.size >= 10000)) return res.status(429).json({ error: 'Demasiados intentos. Intenta más tarde.' });
    intentos.set(req.ip, entry);
    next();
  };
  const publico = row => {
    const nombre = desencriptar(row.nombre_cifrado);
    return {
      identificador: row.identificador,
      nombre,
      apellido_paterno: row.apellido_paterno || null,
      apellido_materno: row.apellido_materno || null,
      nombre_completo: [nombre, row.apellido_paterno, row.apellido_materno].filter(Boolean).join(' '),
      usuario: desencriptar(row.usuario_cifrado),
      rol: row.rol,
      hospital: row.hospital,
      activo: Boolean(row.activo)
    };
  };

  app.post('/api/sesiones', limitar, asyncRoute(async (req, res) => {
    const nombre = usuarioLogin(req.body.usuario, 'usuario');
    const password = req.body.clave;
    if (typeof password !== 'string' || !password.length || password.length > 128) throw fallo(400, 'Contraseña inválida');
    const [rows] = await pool.execute('SELECT * FROM medacz.usuario WHERE usuario_busqueda = ? AND activo = 1', [resumen(nombre)]);
    // Derivación ficticia para reducir diferencias de tiempo cuando no existe la cuenta.
    const stored = rows[0]?.clave_derivada || `scrypt$${'0'.repeat(32)}$${'0'.repeat(128)}`;
    if (!await verificar(password, stored) || !rows[0]) throw fallo(401, 'Credenciales incorrectas');
    const identificadorSesion = crypto.randomBytes(32).toString('hex');
    const caducidad = Date.now() + 8 * 60 * 60 * 1000;
    await pool.execute('DELETE FROM medacz.sesion WHERE caducidad < ?', [Date.now()]);
    await pool.execute('INSERT INTO medacz.sesion (resumen, usuario, proteccion, caducidad) VALUES (?, ?, ?, ?)', [resumen(identificadorSesion), rows[0].identificador, crypto.randomBytes(32).toString('hex'), caducidad]);
    res.cookie('medacz_sesion', identificadorSesion, { httpOnly: true, sameSite: 'strict', secure: Boolean(process.env.VERCEL) || req.secure, path: '/api', maxAge: caducidad - Date.now() });
    res.status(201).json({ caducidad, usuario: publico(rows[0]) });
  }));
  app.use('/api', asyncRoute(async (req, res, next) => {
    const match = /(?:^|;\s*)medacz_sesion=([a-f\d]{64})(?:;|$)/i.exec(req.get('Cookie') || '');
    if (!match) throw fallo(401, 'Se requiere una sesión');
    const [rows] = await pool.execute('SELECT u.* FROM medacz.sesion s JOIN medacz.usuario u ON u.identificador = s.usuario WHERE s.resumen = ? AND s.caducidad > ? AND u.activo = 1', [resumen(match[1]), Date.now()]);
    if (!rows.length) throw fallo(401, 'Sesión vencida o inválida');
    req.usuario = rows[0]; req.identificadorSesion = match[1]; next();
  }));
  const rol = (...roles) => (req, res, next) => roles.includes(req.usuario.rol) ? next() : next(fallo(403, 'Este perfil no tiene permiso'));
  app.get('/api/cuenta', asyncRoute(async (req, res) => {
    const perfil = publico(req.usuario);
    if (req.usuario.hospital) {
      const [rows] = await pool.execute('SELECT nombre FROM medacz.hospital WHERE identificador = ?', [req.usuario.hospital]);
      perfil.hospital_nombre = rows[0]?.nombre || null;
    } else {
      perfil.hospital_nombre = null;
    }
    res.json(perfil);
  }));
  app.delete('/api/sesiones/actual', asyncRoute(async (req, res) => {
    await pool.execute('DELETE FROM medacz.sesion WHERE resumen = ?', [resumen(req.identificadorSesion)]);
    res.clearCookie('medacz_sesion', { path: '/api' });
    res.status(204).end();
  }));
  app.patch('/api/cuenta/clave', asyncRoute(async (req, res) => {
    const nueva = clave(req.body.nueva);
    if (typeof req.body.anterior !== 'string' || req.body.anterior.length > 128 || !await verificar(req.body.anterior, req.usuario.clave_derivada)) throw fallo(401, 'La contraseña actual es incorrecta');
    const hash = await derivar(nueva);
    await transaccion(pool, async con => {
      const [updated] = await con.execute('UPDATE medacz.usuario SET clave_derivada = ? WHERE identificador = ? AND clave_derivada = ?', [hash, req.usuario.identificador, req.usuario.clave_derivada]);
      if (!updated.affectedRows) throw fallo(409, 'La contraseña cambió en otra sesión');
      await con.execute('DELETE FROM medacz.sesion WHERE usuario = ?', [req.usuario.identificador]);
    });
    res.clearCookie('medacz_sesion', { path: '/api' });
    res.status(204).end();
  }));

  app.get('/api/hospitales', rol('administrador'), asyncRoute(async (req, res) => {
    const [rows] = await pool.execute('SELECT identificador, nombre FROM medacz.hospital ORDER BY nombre'); res.json(rows);
  }));
  app.post('/api/hospitales', rol('administrador'), asyncRoute(async (req, res) => {
    const [result] = await pool.execute('INSERT INTO medacz.hospital (nombre) VALUES (?) RETURNING identificador', [validarDato('hospital', 'nombre', req.body.nombre, 140)]);
    res.status(201).json({ identificador: result.insertId });
  }));
  app.delete('/api/hospitales/:id', rol('administrador'), asyncRoute(async (req, res) => {
    const numero = id(req.params.id, 'hospital');
    try {
      await transaccion(pool, async con => {
        const [hospitals] = await con.execute('SELECT identificador FROM medacz.hospital WHERE identificador = ? FOR UPDATE', [numero]);
        if (!hospitals.length) throw fallo(404, 'Hospital no encontrado');
        const [users] = await con.execute('SELECT identificador FROM medacz.usuario WHERE hospital = ? LIMIT 1 FOR UPDATE', [numero]);
        if (users.length) throw fallo(409, 'No se puede eliminar el hospital porque tiene usuarios asociados.');
        const [equipos] = await con.execute('SELECT identificador FROM medacz.equipo WHERE hospital = ? LIMIT 1 FOR UPDATE', [numero]);
        if (equipos.length) throw fallo(409, 'No se puede eliminar el hospital porque tiene equipos asociados.');
        const [solicitudes] = await con.execute('SELECT identificador FROM medacz.solicitud WHERE hospital = ? LIMIT 1 FOR UPDATE', [numero]);
        if (solicitudes.length) throw fallo(409, 'No se puede eliminar el hospital porque tiene solicitudes asociadas.');
        await con.execute('DELETE FROM medacz.hospital WHERE identificador = ?', [numero]);
      });
    } catch (error) {
      if (error.code === '23503') throw fallo(409, 'No se puede eliminar el hospital porque aún tiene registros asociados.');
      throw error;
    }
    res.status(204).end();
  }));
  app.get('/api/usuarios', rol('administrador'), asyncRoute(async (req, res) => {
    const [rows] = await pool.execute('SELECT * FROM medacz.usuario ORDER BY identificador'); res.json(rows.map(publico));
  }));
  app.post('/api/usuarios', rol('administrador'), asyncRoute(async (req, res) => {
    const nombreUsuario = nombre(req.body.nombre, 'Nombre');
    const apellidoPaterno = nombre(req.body.apellido_paterno, 'Apellido paterno');
    const apellidoMaterno = nombre(req.body.apellido_materno, 'Apellido materno');
    const usuario = usuarioLogin(req.body.usuario, 'Nombre de usuario');
    if (!['hospital', 'ingeniero'].includes(req.body.rol)) throw fallo(400, 'Rol: selecciona Gerente de Hospital o Ingeniero.');
    const perfil = req.body.rol;
    let hospital = null;
    if (perfil === 'hospital') {
      if (req.body.hospital === undefined || req.body.hospital === null || req.body.hospital === '') throw fallo(400, 'Hospital: selecciona un hospital.');
      hospital = id(req.body.hospital, 'Hospital');
    }
    const hash = await derivar(clave(req.body.clave));
    let result;
    try {
      [result] = await pool.execute('INSERT INTO medacz.usuario (nombre_cifrado, apellido_paterno, apellido_materno, usuario_cifrado, usuario_busqueda, clave_derivada, rol, hospital, creado) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING identificador', [encriptar(nombreUsuario), apellidoPaterno, apellidoMaterno, encriptar(usuario), resumen(usuario), hash, perfil, hospital, ahora()]);
    } catch (error) {
      if (error.code === '23505') throw fallo(409, 'Nombre de usuario: ya está registrado, elige otro.');
      throw error;
    }
    res.status(201).json({ identificador: result.insertId });
  }));
  app.delete('/api/usuarios/:id', rol('administrador'), asyncRoute(async (req, res) => {
    const numero = id(req.params.id);
    if (numero === req.usuario.identificador) throw fallo(409, 'No puedes eliminar tu propia cuenta');
    await transaccion(pool, async con => {
      const [users] = await con.execute('SELECT rol FROM medacz.usuario WHERE identificador = ? AND activo = 1 FOR UPDATE', [numero]);
      if (!users.length) throw fallo(404, 'Cuenta no encontrada');
      if (users[0].rol === 'administrador') throw fallo(403, 'No se eliminan administradores por esta ruta');
      const [active] = await con.execute("SELECT identificador FROM medacz.solicitud WHERE ingeniero = ? AND estado IN ('pendiente', 'en proceso') LIMIT 1 FOR UPDATE", [numero]);
      if (active.length) throw fallo(409, 'El ingeniero tiene solicitudes activas');
      await con.execute('DELETE FROM medacz.sesion WHERE usuario = ?', [numero]);
      const [deleted] = await con.execute('DELETE FROM medacz.usuario WHERE identificador = ?', [numero]);
      if (!deleted.affectedRows) throw fallo(404, 'Cuenta no encontrada');
    });
    res.status(204).end();
  }));

  app.get('/api/equipos', rol('hospital'), asyncRoute(async (req, res) => {
    const [rows] = await pool.execute('SELECT * FROM medacz.equipo WHERE hospital = ? AND activo = 1 ORDER BY identificador DESC', [req.usuario.hospital]); res.json(rows);
  }));
  app.post('/api/equipos', rol('hospital'), asyncRoute(async (req, res) => {
    const values = ['nombre', 'tipo', 'marca', 'modelo', 'serie'].map(key => validarDato('equipo', key, req.body[key], 150));
    const estado = opcion(req.body.estado, ['Operativo', 'En mantenimiento', 'Fuera de servicio'], 'estado');
    const [result] = await pool.execute('INSERT INTO medacz.equipo (hospital, nombre, tipo, marca, modelo, serie, ubicacion, estado) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING identificador', [req.usuario.hospital, ...values, '', estado]);
    res.status(201).json({ identificador: result.insertId });
  }));

  function alcance(user) {
    if (user.rol === 'hospital') return ['hospital = ?', user.hospital];
    if (user.rol === 'ingeniero') return ['ingeniero = ?', user.identificador];
    return ['1 = ?', 1];
  }
  async function solicitud(con, req, lock = false) {
    const [where, value] = alcance(req.usuario);
    const [rows] = await con.execute(`SELECT * FROM medacz.solicitud WHERE identificador = ? AND ${where}${lock ? ' FOR UPDATE' : ''}`, [id(req.params.id), value]);
    if (!rows.length) throw fallo(404, 'Solicitud no encontrada');
    return rows[0];
  }
  async function evento(con, req, numero, estado, nota) {
    // El identificador del historial es el cursor de los avisos. Asignarlo en
    // orden de confirmación evita saltos entre escrituras de distintas instancias.
    await con.execute('SELECT pg_advisory_xact_lock(741093, 1)');
    await con.execute('INSERT INTO medacz.evento_solicitud (solicitud, usuario, estado, nota, fecha) VALUES (?, ?, ?, ?, ?)', [numero, req.usuario.identificador, estado, nota, ahora()]);
  }
  const version = (req, row) => {
    if (id(req.body.version, 'version') !== row.version) throw fallo(409, 'La solicitud cambió; vuelve a consultarla');
  };
  app.get('/api/solicitudes', asyncRoute(async (req, res) => {
    const [where, value] = alcance(req.usuario);
    const page = req.query.pagina === undefined ? 1 : id(req.query.pagina, 'pagina');
    if (page > 100000) throw fallo(400, 'Página fuera de rango');
    const clauses = [where], values = [value];
    const vista = req.query.vista || 'todas';
    opcion(vista, ['activas', 'historial', 'todas'], 'vista');
    const estados = vista === 'activas' ? ['pendiente', 'en proceso'] : vista === 'historial' ? ['finalizado', 'abortado'] : ['pendiente', 'en proceso', 'finalizado', 'abortado'];
    clauses.push(`estado IN (${estados.map(() => '?').join(',')})`);
    values.push(...estados);
    if (req.query.estado) {
      clauses.push('estado = ?'); values.push(opcion(req.query.estado, estados, 'estado'));
    }
    for (const campo of ['hospital', 'ingeniero']) {
      if (req.query[campo]) {
        if (req.usuario.rol !== 'administrador') throw fallo(403, 'Filtro reservado al administrador');
        clauses.push(`${campo} = ?`); values.push(id(req.query[campo], campo));
      }
    }
    for (const campo of ['desde', 'hasta']) {
      if (req.query[campo]) {
        const fecha = req.query[campo];
        if (typeof fecha !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !Number.isFinite(Date.parse(fecha)) || new Date(fecha).toISOString().slice(0, 10) !== fecha) throw fallo(400, 'Fecha inválida');
        clauses.push(campo === 'desde' ? 'fecha >= ?' : 'fecha <= ?');
        values.push(fecha + (campo === 'desde' ? 'T00:00:00.000Z' : 'T23:59:59.999Z'));
      }
    }
    if (req.query.desde && req.query.hasta && req.query.desde > req.query.hasta) throw fallo(400, 'La fecha inicial no puede ser posterior a la final');
    const [rows] = await pool.execute(`SELECT identificador, equipo, hospital, ingeniero, tipo, descripcion, estado, fecha, version, equipo_registrado FROM medacz.solicitud WHERE ${clauses.join(' AND ')} ORDER BY identificador DESC LIMIT 51 OFFSET ${(page - 1) * 50}`, values);
    res.json({ pagina: page, siguiente: rows.length > 50, resultados: rows.slice(0, 50).map(row => {
      const equipo = row.equipo_registrado;
      return { ...row, equipo_registrado: { nombre: equipo.nombre, serie: equipo.serie } };
    }) });
  }));
  app.get('/api/solicitudes/:id', asyncRoute(async (req, res) => {
    const row = await solicitud(pool, req);
    const [eventos] = await pool.execute('SELECT estado, nota, fecha FROM medacz.evento_solicitud WHERE solicitud = ? ORDER BY identificador', [row.identificador]);
    const lista = row.lista ? row.lista.map(({ actividad, resultado, anomalia }) => ({ actividad, resultado, anomalia })) : null;
    res.json({ ...row, lista, equipo_registrado: row.equipo_registrado, eventos });
  }));
  app.post('/api/solicitudes', rol('hospital'), asyncRoute(async (req, res) => {
    const numero = id(req.body.equipo, 'equipo');
    const tipo = opcion(req.body.tipo, ['Preventivo', 'Correctivo', 'Revisión'], 'tipo');
    const descripcion = texto(req.body.descripcion, 'descripcion', 3000);
    const result = await transaccion(pool, async con => {
      const [equipos] = await con.execute('SELECT * FROM medacz.equipo WHERE identificador = ? AND hospital = ? AND activo = 1 FOR UPDATE', [numero, req.usuario.hospital]);
      if (!equipos.length) throw fallo(404, 'Equipo no disponible en tu hospital');
      const [ingenieros] = await con.execute("SELECT identificador FROM medacz.usuario WHERE rol = 'ingeniero' AND activo = 1 ORDER BY identificador FOR UPDATE");
      let ingeniero = null;
      if (ingenieros.length) {
        const ids = ingenieros.map(x => x.identificador);
        const [cargas] = await con.execute(`SELECT ingeniero, COUNT(*) AS carga FROM medacz.solicitud WHERE ingeniero IN (${ids.map(() => '?').join(',')}) AND estado IN ('pendiente', 'en proceso') GROUP BY ingeniero`, ids);
        const cargaPorIngeniero = new Map(cargas.map(x => [x.ingeniero, Number(x.carga)]));
        const carga = identificador => cargaPorIngeniero.get(identificador) || 0;
        ingeniero = ids.reduce((menosOcupado, candidato) =>
          carga(candidato) < carga(menosOcupado) ? candidato : menosOcupado
        );
      }
      const [insert] = await con.execute('INSERT INTO medacz.solicitud (equipo, hospital, creado_por, ingeniero, tipo, descripcion, fecha, equipo_registrado, observaciones) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING identificador', [numero, req.usuario.hospital, req.usuario.identificador, ingeniero, tipo, descripcion, ahora(), JSON.stringify(equipos[0]), '']);
      await evento(con, req, insert.insertId, 'pendiente', ingeniero ? notas.nuevaAsignada : notas.nuevaPendiente);
      return { identificador: insert.insertId, ingeniero };
    });
    res.status(201).json({ ...result, version: 1 });
  }));
  app.patch('/api/solicitudes/:id/asignacion', rol('administrador'), asyncRoute(async (req, res) => {
    const ingeniero = id(req.body.ingeniero, 'ingeniero');
    const result = await transaccion(pool, async con => {
      // Mismo orden de bloqueo que la desactivación de usuarios.
      const [users] = await con.execute("SELECT identificador FROM medacz.usuario WHERE identificador = ? AND rol = 'ingeniero' AND activo = 1 FOR UPDATE", [ingeniero]);
      if (!users.length) throw fallo(400, 'Ingeniero no disponible');
      const row = await solicitud(con, req, true); version(req, row);
      if (row.estado !== 'pendiente') throw fallo(409, 'Solo se asignan solicitudes pendientes');
      if (row.ingeniero !== null && row.ingeniero !== undefined) throw fallo(409, 'La solicitud ya tiene un ingeniero asignado y no se puede reasignar');
      await con.execute('UPDATE medacz.solicitud SET ingeniero = ?, version = version + 1 WHERE identificador = ?', [ingeniero, row.identificador]);
      await evento(con, req, row.identificador, row.estado, notas.asignacion);
      return row.version + 1;
    });
    res.json({ version: result });
  }));
  app.put('/api/solicitudes/:id/checklist', rol('ingeniero'), asyncRoute(async (req, res) => {
    const lista = checklist(req.body.lista);
    const result = await transaccion(pool, async con => {
      const row = await solicitud(con, req, true); version(req, row);
      if (row.estado !== 'en proceso') throw fallo(409, 'El servicio debe estar en proceso');
      await con.execute('UPDATE medacz.solicitud SET lista = ?, version_lista = version_lista + 1, version = version + 1 WHERE identificador = ?', [JSON.stringify(lista), row.identificador]);
      await evento(con, req, row.identificador, row.estado, 'Lista de verificación guardada.');
      return row.version + 1;
    });
    res.json({ version: result });
  }));
  app.patch('/api/solicitudes/:id/observaciones', rol('ingeniero'), asyncRoute(async (req, res) => {
    const observaciones = textoOpcional(req.body.observaciones, 'observaciones');
    const result = await transaccion(pool, async con => {
      const row = await solicitud(con, req, true); version(req, row);
      if (row.estado !== 'en proceso') throw fallo(409, 'El servicio debe estar en proceso');
      await con.execute('UPDATE medacz.solicitud SET observaciones = ?, version = version + 1 WHERE identificador = ?', [observaciones, row.identificador]);
      await evento(con, req, row.identificador, row.estado, 'Observaciones actualizadas.');
      return row.version + 1;
    });
    res.json({ version: result });
  }));
  app.patch('/api/solicitudes/:id/estado', rol('hospital', 'ingeniero'), asyncRoute(async (req, res) => {
    const estado = opcion(req.body.estado, ['abortado', 'en proceso', 'finalizado'], 'estado');
    const result = await transaccion(pool, async con => {
      const row = await solicitud(con, req, true); version(req, row);
      const permitido = req.usuario.rol === 'hospital'
        ? row.estado === 'pendiente' && estado === 'abortado'
        : (row.estado === 'pendiente' && estado === 'en proceso') || (row.estado === 'en proceso' && estado === 'finalizado');
      if (!permitido) throw fallo(409, 'Transición de estado no permitida');
      if (estado === 'finalizado') {
        const lista = checklist(req.body.lista ?? (row.lista ? row.lista : null));
        const observaciones = textoOpcional(req.body.observaciones ?? row.observaciones, 'observaciones');
        await con.execute(
          'UPDATE medacz.solicitud SET estado = ?, finalizada = ?, lista = ?, observaciones = ?, version_lista = version_lista + 1, version = version + 1 WHERE identificador = ?',
          [estado, ahora(), JSON.stringify(lista), observaciones, row.identificador]
        );
      } else {
        await con.execute('UPDATE medacz.solicitud SET estado = ?, version = version + 1 WHERE identificador = ?', [estado, row.identificador]);
      }
      await evento(con, req, row.identificador, estado, notas.estado);
      return row.version + 1;
    });
    res.json({ version: result, estado });
  }));
  app.patch('/api/usuarios/:id', rol('administrador'), asyncRoute(async (req, res) => {
    const numero = id(req.params.id);
    const nombreUsuario = nombre(req.body.nombre, 'Nombre');
    const apellidoPaterno = req.body.apellido_paterno === undefined || req.body.apellido_paterno === null || req.body.apellido_paterno === ''
      ? null
      : nombre(req.body.apellido_paterno, 'Apellido paterno');
    const apellidoMaterno = req.body.apellido_materno === undefined || req.body.apellido_materno === null || req.body.apellido_materno === ''
      ? null
      : nombre(req.body.apellido_materno, 'Apellido materno');
    const usuario = usuarioLogin(req.body.usuario, 'Nombre de usuario');
    const hash = req.body.clave ? await derivar(clave(req.body.clave)) : null;
    await transaccion(pool, async con => {
      const [rows] = await con.execute('SELECT identificador FROM medacz.usuario WHERE identificador = ? AND activo = 1 FOR UPDATE', [numero]);
      if (!rows.length) throw fallo(404, 'Cuenta no encontrada');
      await con.execute('UPDATE medacz.usuario SET nombre_cifrado = ?, apellido_paterno = COALESCE(?, apellido_paterno), apellido_materno = COALESCE(?, apellido_materno), usuario_cifrado = ?, usuario_busqueda = ?, clave_derivada = COALESCE(?, clave_derivada) WHERE identificador = ?', [encriptar(nombreUsuario), apellidoPaterno, apellidoMaterno, encriptar(usuario), resumen(usuario), hash, numero]);
      if (hash) await con.execute('DELETE FROM medacz.sesion WHERE usuario = ?', [numero]);
    });
    res.status(204).end();
  }));
  app.patch('/api/equipos/:id', rol('hospital'), asyncRoute(async (req, res) => {
    const values = ['nombre', 'tipo', 'marca', 'modelo', 'serie'].map(key => validarDato('equipo', key, req.body[key], 150));
    const estado = opcion(req.body.estado, ['Operativo', 'En mantenimiento', 'Fuera de servicio'], 'estado');
    const [result] = await pool.execute('UPDATE medacz.equipo SET nombre = ?, tipo = ?, marca = ?, modelo = ?, serie = ?, estado = ?, version = version + 1 WHERE identificador = ? AND hospital = ? AND activo = 1 AND version = ?', [...values, estado, id(req.params.id), req.usuario.hospital, id(req.body.version, 'version')]);
    if (!result.affectedRows) throw fallo(409, 'Equipo no disponible o modificado; vuelve a consultarlo');
    res.status(204).end();
  }));
  app.delete('/api/equipos/:id', rol('hospital'), asyncRoute(async (req, res) => {
    await transaccion(pool, async con => {
      const numero = id(req.params.id);
      const [rows] = await con.execute('SELECT identificador FROM medacz.equipo WHERE identificador = ? AND hospital = ? AND activo = 1 FOR UPDATE', [numero, req.usuario.hospital]);
      if (!rows.length) throw fallo(404, 'Equipo no encontrado');
      const [activas] = await con.execute("SELECT identificador FROM medacz.solicitud WHERE equipo = ? AND estado IN ('pendiente', 'en proceso') LIMIT 1", [numero]);
      if (activas.length) throw fallo(409, 'El equipo tiene solicitudes activas');
      await con.execute('UPDATE medacz.equipo SET activo = 0, version = version + 1 WHERE identificador = ?', [numero]);
    });
    res.status(204).end();
  }));
  app.use('/api', (req, res) => res.status(404).json({ error: 'Ruta no encontrada' }));
  app.get('/', (req, res) => res.redirect('/login.html'));
  app.use(express.static(path.join(__dirname, '../public'), { dotfiles: 'deny' }));
  app.use((err, req, res, next) => {
    let status = err.status || 500;
    let message = status < 500 ? err.message : 'No se pudo completar la operación';
    if (err.code === '23505') { status = 409; message = 'El registro ya existe'; }
    if (err.code === '23503') { status = 400; message = 'Referencia no válida'; }
    if (['40P01', '55P03'].includes(err.code)) { status = 409; message = 'Otra operación está modificando estos datos; vuelve a consultar'; }
    if (err.type === 'entity.parse.failed') { status = 400; message = 'JSON inválido'; }
    if (status >= 500) console.error('Error de API:', err.code || err.name);
    res.status(status).json({ error: message });
  });
  return app;
}
module.exports = { crearApp };
