/// <reference path="../pb_data/types.d.ts" />

/**
 * Rutas propias de la plataforma.
 *
 * Públicas (sin sesión): lo que necesita el formulario y el seguimiento.
 *   GET  /api/espacios/publico                 datos para el formulario
 *   POST /api/espacios/disponibilidad          ¿está libre ese horario?
 *   POST /api/espacios/pedidos                 mandar un pedido
 *   GET  /api/espacios/seguimiento/{codigo}    cómo va mi pedido
 *   GET  /api/espacios/info                    qué es esta plataforma (para integrarla)
 *
 * Con sesión:
 *   GET  /api/espacios/agenda?desde&hasta[&sede|&espacio]   calendario
 *   GET  /api/espacios/exportar[?desde=fecha]               todo en JSON (admin, dirección, integración)
 *
 * Cada archivo .pb.js se ejecuta aislado: lo compartido vive en los lib_*.js
 * y se carga con require() ADENTRO de cada ruta.
 */

routerAdd("GET", "/api/espacios/publico", (e) => {
  const P = require(`${__hooks}/lib_pedidos.js`);
  const cfg = P.config(e.app);
  const sedes = e.app.findRecordsByFilter("esp_sedes", "activa = true", "orden,nombre", 500, 0);
  const activas = {};
  for (let i = 0; i < sedes.length; i++) activas[sedes[i].id] = true;
  const espacios = e.app
    .findRecordsByFilter("esp_espacios", "activo = true && en_formulario = true", "orden,nombre", 1000, 0)
    .filter((x) => activas[x.getString("sede")]);
  const usadas = {};
  for (let i = 0; i < espacios.length; i++) usadas[espacios[i].getString("sede")] = true;
  return e.json(200, {
    organismo: cfg.organismo,
    dias_anticipacion: cfg.dias_anticipacion,
    dias_habiles_respuesta: cfg.dias_habiles_respuesta,
    contacto_telefono: cfg.contacto_telefono,
    contacto_email: cfg.contacto_email,
    hoy: require(`${__hooks}/lib_agenda.js`).hoy(),
    sedes: sedes.filter((s) => usadas[s.id]).map((s) => ({
      id: s.id, nombre: s.getString("nombre"), direccion: s.getString("direccion"),
    })),
    espacios: espacios.map((x) => ({
      id: x.id,
      nombre: x.getString("nombre"),
      sede: x.getString("sede"),
      tipo: x.getString("tipo"),
      capacidad: x.getInt("capacidad"),
      caracteristicas: x.getStringSlice("caracteristicas"),
    })),
  });
});

routerAdd("POST", "/api/espacios/disponibilidad", (e) => {
  const P = require(`${__hooks}/lib_pedidos.js`);
  const A = require(`${__hooks}/lib_agenda.js`);
  const b = e.requestInfo().body || {};
  const gestion = P.rolTiene(P.rolDe(e.auth), P.ROLES_GESTION);
  const s = {
    id: gestion ? P.texto(b.id, 40) : "",
    espacio: P.texto(b.espacio, 40),
    fecha_desde: P.texto(b.fecha_desde, 10),
    fecha_hasta: P.texto(b.fecha_hasta || b.fecha_desde, 10),
    hora_inicio: P.texto(b.hora_inicio, 5),
    hora_fin: P.texto(b.hora_fin, 5),
    armado: b.armado === true || b.armado === "true" || b.armado === "si",
    armado_fecha: P.texto(b.armado_fecha, 10),
    armado_hora_inicio: P.texto(b.armado_hora_inicio, 5),
    armado_hora_fin: P.texto(b.armado_hora_fin, 5),
  };
  let esp = null;
  try {
    esp = e.app.findRecordById("esp_espacios", s.espacio);
  } catch (_) {
    esp = null;
  }
  if (!esp || !esp.getBool("activo") || (!gestion && !esp.getBool("en_formulario")))
    throw new BadRequestError("Ese espacio no está disponible para pedidos.");
  const errores = A.validarHorario(s);
  if (errores.length) throw new BadRequestError(errores.join(" "));

  const cfg = P.config(e.app);
  const disp = P.disponibilidad(e.app, s.espacio, s);
  const faltan = A.diasEntre(A.hoy(), s.fecha_desde);
  const mensajes = {
    libre: "Ese horario figura libre. Igual queda sujeto a la evaluación del equipo.",
    condicionada: "En ese horario ya hay actividades u otros pedidos. Podés pedirlo igual: el equipo lo evalúa y te responde.",
    bloqueada: "Esa fecha está reservada por la Secretaría. Probá otra fecha u otro espacio.",
  };
  const res = {
    estado: disp.estado,
    mensaje: mensajes[disp.estado],
    dias_faltan: faltan,
    anticipacion_ok: faltan >= cfg.dias_anticipacion,
    dias_anticipacion: cfg.dias_anticipacion,
  };
  if (!gestion) return e.json(200, res);

  // Para el equipo: el detalle de con qué se pisa, con el contacto de cada taller.
  const extras = {};
  for (let i = 0; i < disp.conflictos.length; i++) {
    const c = disp.conflictos[i];
    if (extras[c.tipo + c.id]) {
      c.extra = extras[c.tipo + c.id];
      continue;
    }
    let x = {};
    try {
      if (c.tipo === "actividad") {
        const a = e.app.findRecordById("esp_actividades", c.id);
        x = { responsable_nombre: a.getString("responsable_nombre"), responsable_telefono: a.getString("responsable_telefono"), area: a.getString("area") };
      } else if (c.tipo === "pedido") {
        const p = e.app.findRecordById("esp_pedidos", c.id);
        x = { numero: p.getInt("numero"), institucion: p.getString("institucion_nombre") };
      } else if (c.tipo === "bloqueo") {
        const bl = e.app.findRecordById("esp_bloqueos", c.id);
        x = { motivo: bl.getString("motivo") };
      }
    } catch (_) {
      x = {};
    }
    extras[c.tipo + c.id] = x;
    c.extra = x;
  }
  res.conflictos = disp.conflictos;
  res.frenan = A.choquesQueFrenan(disp.conflictos).length;
  return e.json(200, res);
});

routerAdd("POST", "/api/espacios/pedidos", (e) => {
  const P = require(`${__hooks}/lib_pedidos.js`);
  const H = require(`${__hooks}/lib_historial.js`);
  const A = require(`${__hooks}/lib_agenda.js`);
  const b = e.requestInfo().body || {};
  // Campo trampa: invisible para las personas; los robots lo llenan.
  if (P.texto(b.sitio_web)) throw new BadRequestError("No se pudo mandar el pedido.");
  const quien = P.rolTiene(P.rolDe(e.auth), P.ROLES_GESTION) ? e.auth : null;
  let res = null;
  try {
    res = P.crearPedido(e.app, b, quien);
  } catch (err) {
    if (err && err.deUso) throw new BadRequestError(err.message);
    console.log("[pedidos] falla al crear un pedido — " + err);
    throw new BadRequestError("No se pudo guardar el pedido. Revisá los datos y probá de nuevo.");
  }
  const r = res.registro;
  try {
    H.anotar(e.app, quien, "crear", r, null, null);
  } catch (err) {
    console.log("[historial] no se pudo anotar un pedido nuevo — " + err);
  }
  const faltan = A.diasEntre(A.hoy(), r.getString("fecha_desde"));
  const salida = {
    numero: r.getInt("numero"),
    codigo: r.getString("codigo"),
    responder_antes: r.getString("responder_antes"),
    disponibilidad: res.disponibilidad.estado,
    poca_anticipacion: faltan < res.config.dias_anticipacion,
    dias_anticipacion: res.config.dias_anticipacion,
  };
  if (quien) salida.id = r.id;
  return e.json(200, salida);
});

routerAdd("GET", "/api/espacios/seguimiento/{codigo}", (e) => {
  const P = require(`${__hooks}/lib_pedidos.js`);
  const s = P.seguimiento(e.app, e.request.pathValue("codigo"));
  if (!s) throw new NotFoundError("No encontramos ese pedido. Revisá el enlace.");
  return e.json(200, s);
});

routerAdd("GET", "/api/espacios/agenda", (e) => {
  const P = require(`${__hooks}/lib_pedidos.js`);
  const q = e.request.url.query();
  try {
    return e.json(200, P.agenda(e.app, e.auth, q.get("desde"), q.get("hasta"), q.get("sede"), q.get("espacio")));
  } catch (err) {
    P.relanzar(err);
  }
}, $apis.requireAuth("usuarios", "_superusers"));

routerAdd("GET", "/api/espacios/info", (e) => {
  return e.json(200, require(`${__hooks}/lib_integracion.js`).info(e.app));
});

routerAdd("GET", "/api/espacios/exportar", (e) => {
  const P = require(`${__hooks}/lib_pedidos.js`);
  const rol = P.rolDe(e.auth);
  if (["admin", "director", "integracion"].indexOf(rol) < 0)
    throw new ForbiddenError("Solo la dirección o la cuenta de integración pueden exportar.");
  const desde = String(e.request.url.query().get("desde") || "").trim();
  if (desde && !/^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z?)?$/.test(desde))
    throw new BadRequestError("«desde» tiene que ser una fecha (año-mes-día, con hora opcional).");
  return e.json(200, require(`${__hooks}/lib_integracion.js`).exportar(e.app, desde));
}, $apis.requireAuth("usuarios", "_superusers"));
