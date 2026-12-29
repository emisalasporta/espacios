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
 *   GET  /api/espacios/sistema                 ¿está configurado el correo automático?
 *   GET  /api/espacios/pedidos/{id}/ayuda      mensaje listo, antecedentes y correos de un pedido
 *   POST /api/espacios/pedidos/{id}/nota       adjuntar la nota escaneada o la foto
 *   POST /api/espacios/pedidos/{id}/devolucion cómo quedó el espacio (también el responsable)
 *   POST /api/espacios/antecedentes            ¿quien pide debe algo de antes?
 *   GET  /api/espacios/semana?desde            resumen de la semana por sede
 *   POST /api/espacios/correo-prueba           mandarse un correo de prueba (dirección)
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
  // Un espacio cerrado hoy por varios días se muestra con la fecha en que vuelve.
  const hoy = require(`${__hooks}/lib_agenda.js`).hoy();
  const cerrados = {};
  e.app.findRecordsByFilter("esp_bloqueos", "desde <= {:h} && hasta >= {:h} && hora_inicio = ''", "", 500, 0, { h: hoy }).forEach((b) => {
    b.getStringSlice("espacios").forEach((id) => {
      if (!cerrados[id] || cerrados[id] < b.getString("hasta")) cerrados[id] = b.getString("hasta");
    });
  });
  for (let i = 0; i < espacios.length; i++) usadas[espacios[i].getString("sede")] = true;
  return e.json(200, {
    organismo: cfg.organismo,
    dias_anticipacion: cfg.dias_anticipacion,
    dias_habiles_respuesta: cfg.dias_habiles_respuesta,
    contacto_telefono: cfg.contacto_telefono,
    contacto_email: cfg.contacto_email,
    condiciones: cfg.condiciones,
    // Solo se prometen correos si la cuenta está conectada.
    correo: require(`${__hooks}/lib_correos.js`).activo(e.app),
    necesidades: cfg.necesidades.filter((n) => n.activa !== false).map((n) => ({ clave: n.clave, nombre: n.nombre })),
    listas: {
      tipo_evento: cfg.listas.tipo_evento.filter((x) => x.activa !== false),
      tipo_institucion: cfg.listas.tipo_institucion.filter((x) => x.activa !== false),
      disciplina: cfg.listas.disciplina.filter((x) => x.activa !== false),
      tipo_espacio: cfg.listas.tipo_espacio,
      caracteristicas: cfg.listas.caracteristicas,
    },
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
      cerrado_hasta: cerrados[x.id] || "",
    })),
  });
});

routerAdd("POST", "/api/espacios/disponibilidad", (e) => {
  const P = require(`${__hooks}/lib_pedidos.js`);
  const A = require(`${__hooks}/lib_agenda.js`);
  const b = e.requestInfo().body || {};
  const gestion = P.rolTiene(P.rolDe(e.auth), P.ROLES_CARGA.concat(["autoridad"]));
  const fija = b.clase === "actividad";
  const s = {
    clase: fija ? "actividad" : "evento",
    horarios: Array.isArray(b.horarios) ? b.horarios.slice(0, 7) : [],
    recesos: Array.isArray(b.recesos) ? b.recesos.slice(0, 40) : [],
    id: gestion ? P.texto(b.id, 40) : "",
    espacios: P.espaciosPedidos(b),
    usos: Array.isArray(b.usos) ? b.usos : [],
    fechas: Array.isArray(b.fechas) ? b.fechas.slice(0, 100) : [],
    sin_fechas: Array.isArray(b.sin_fechas) ? b.sin_fechas.slice(0, 400) : [],
    fecha_desde: P.texto(b.fecha_desde, 10),
    fecha_hasta: P.texto(b.fecha_hasta || b.fecha_desde, 10),
    dias_semana: Array.isArray(b.dias_semana) ? b.dias_semana.map(String).slice(0, 7) : [],
    hora_inicio: P.texto(b.hora_inicio, 5),
    hora_fin: P.texto(b.hora_fin, 5),
    armado: b.armado === true || b.armado === "true" || b.armado === "si",
    armado_fecha: P.texto(b.armado_fecha, 10),
    armado_hora_inicio: P.texto(b.armado_hora_inicio, 5),
    armado_hora_fin: P.texto(b.armado_hora_fin, 5),
  };
  s.espacio = s.espacios[0] || "";
  A.ordenarFechas(s);
  if (!s.espacios.length || s.espacios.length > 20) throw new BadRequestError("Elegí el espacio que necesitan.");
  for (let i = 0; i < s.espacios.length; i++) {
    let esp = null;
    try {
      esp = e.app.findRecordById("esp_espacios", s.espacios[i]);
    } catch (_) {
      esp = null;
    }
    if (!esp || !esp.getBool("activo") || (!gestion && !esp.getBool("en_formulario")))
      throw new BadRequestError("Ese espacio no está disponible para pedidos.");
  }
  const errores = A.validarHorario(s);
  if (errores.length) throw new BadRequestError(errores.join(" "));

  const cfg = P.config(e.app);
  const disp = P.disponibilidad(e.app, s);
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
    cuales: P.cualesSePisan(s, disp).map((x) => ({ espacio: x.espacio, nombre: x.nombre, estado: x.estado, fechas: x.fechas })),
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
        x = { pedido: a.getString("pedido"), responsable_nombre: a.getString("responsable_nombre"), responsable_telefono: a.getString("responsable_telefono"), area: a.getString("area") };
      } else if (c.tipo === "pedido") {
        const p = e.app.findRecordById("esp_pedidos", c.id);
        x = { clase: P.claseDe(p), numero: p.getInt("numero"), institucion: p.getString("institucion_nombre"), recibido: p.getString("recibido_el") };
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
  const quien = P.rolTiene(P.rolDe(e.auth), P.ROLES_CARGA) ? e.auth : null;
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
  const C = require(`${__hooks}/lib_correos.js`);
  let correo = null;
  try {
    correo = C.avisarInstitucion(e.app, r);
    if (!quien || P.rolDe(quien) === "mesa") C.avisarEquipo(e.app, r);
  } catch (err) {
    console.log("[correo] no se pudo preparar el aviso — " + err);
  }
  const faltan = A.diasEntre(A.hoy(), r.getString("fecha_desde"));
  const salida = {
    numero: r.getInt("numero"),
    codigo_corto: P.codigoCorto(r.getInt("numero")),
    correo: !!correo,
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

routerAdd("GET", "/api/espacios/sistema", (e) => {
  const C = require(`${__hooks}/lib_correos.js`);
  const s = e.app.settings();
  return e.json(200, { correo: C.activo(e.app), remitente: C.activo(e.app) ? s.meta.senderAddress : "" });
}, $apis.requireAuth("usuarios", "_superusers"));

routerAdd("GET", "/api/espacios/pedidos/{id}/ayuda", (e) => {
  const P = require(`${__hooks}/lib_pedidos.js`);
  const C = require(`${__hooks}/lib_correos.js`);
  const M = require(`${__hooks}/lib_mensajes.js`);
  const rol = P.rolDe(e.auth);
  if (!P.rolTiene(rol, P.ROLES_LECTURA.concat(["mesa"]))) throw new ForbiddenError("Tu usuario no puede ver este evento.");
  let r = null;
  try {
    r = e.app.findRecordById("esp_pedidos", e.request.pathValue("id"));
  } catch (_) {
    throw new NotFoundError("Ese evento no existe.");
  }
  const cfg = P.config(e.app);
  const datos = C.datosDePedido(r);
  const ctx = C.contexto(e.app, r, cfg);
  const recordar = {};
  if (r.getString("estado") === "aprobado" || r.getString("estado") === "en_proceso" || r.getString("estado") === "finalizado") {
    if (!r.getBool("convenio_firmado")) recordar.convenio = M.recordatorio(datos, ctx, "convenio");
    if (!r.getBool("seguro_presentado") && !r.getBool("seguro_no_va") && r.getString("estado") === "aprobado") recordar.seguro = M.recordatorio(datos, ctx, "seguro");
    if (rol !== "mesa" && !r.getBool("contra_exenta") && !r.getBool("contra_entregada")) recordar.entrega = M.recordatorio(datos, ctx, "entrega");
  }
  const correos = e.app.findRecordsByFilter("esp_correos", "pedido = {:p} && tipo != 'equipo'", "-created", 20, 0, { p: r.id }).map((c) => ({
    tipo: c.getString("tipo"), para: c.getString("para"), asunto: c.getString("asunto"), estado: c.getString("estado"), created: c.getString("created"),
  }));
  let tipo = "";
  try {
    tipo = e.app.findRecordById("esp_instituciones", r.getString("institucion")).getString("tipo");
  } catch (_) {
    tipo = "";
  }
  // Los bienes con número de inventario van en el comodato: los necesita quien lo imprime.
  const bienes = cfg.comodato_inventariables ? P.itemsLimpios(r.get("contra_items")).filter((i) => i.inventariable) : [];
  return e.json(200, {
    institucion_tipo: tipo,
    inventariables: bienes.map((i) => `${i.cantidad} ${i.nombre}`),
    mensaje: M.institucion(datos, ctx),
    recordar: recordar,
    seguimiento: ctx.seguimiento,
    correo_activo: C.activo(e.app),
    correos: correos,
    antecedentes: rol === "mesa" ? { cumplidos: 0, deudas: [] } : P.antecedentes(e.app, {
      id: r.id, institucion: r.getString("institucion"), telefono: r.getString("solicitante_telefono"), email: r.getString("solicitante_email"),
    }),
  });
}, $apis.requireAuth("usuarios", "_superusers"));

routerAdd("POST", "/api/espacios/pedidos/{id}/nota", (e) => {
  const P = require(`${__hooks}/lib_pedidos.js`);
  const H = require(`${__hooks}/lib_historial.js`);
  if (!P.rolTiene(P.rolDe(e.auth), P.ROLES_CARGA)) throw new ForbiddenError("Tu usuario no puede adjuntar notas.");
  let r = null;
  try {
    r = e.app.findRecordById("esp_pedidos", e.request.pathValue("id"));
  } catch (_) {
    throw new NotFoundError("Ese evento no existe.");
  }
  let archivos = [];
  try {
    archivos = e.findUploadedFiles("nota");
  } catch (_) {
    archivos = [];
  }
  if (!archivos.length) throw new BadRequestError("Elegí una foto o un PDF.");
  if (r.getStringSlice("nota").length + archivos.length > 5) throw new BadRequestError("Se pueden adjuntar hasta 5 archivos por evento.");
  r.set("nota+", archivos);
  try {
    e.app.save(r);
  } catch (err) {
    throw new BadRequestError("No se pudo guardar el archivo. Tiene que ser una foto o un PDF de hasta 12 megas.");
  }
  try {
    H.guardar(e.app, {
      quien: e.auth.id, quien_nombre: P.nombreDe(e.auth), accion: "editar", seccion: "Pedidos", registro: r.id, pedido: r.id,
      resumen: `Adjuntó la nota en ${P.comoSeDice(P.claseDe(r)).el} ${P.codigoCorto(r.getInt("numero"))}`,
    });
  } catch (err) {
    console.log("[historial] no se pudo anotar un adjunto — " + err);
  }
  return e.json(200, { nota: r.getStringSlice("nota") });
}, $apis.requireAuth("usuarios"), $apis.bodyLimit(64 * 1024 * 1024));

routerAdd("POST", "/api/espacios/pedidos/{id}/devolucion", (e) => {
  const P = require(`${__hooks}/lib_pedidos.js`);
  const A = require(`${__hooks}/lib_agenda.js`);
  const H = require(`${__hooks}/lib_historial.js`);
  const rol = P.rolDe(e.auth);
  let r = null;
  try {
    r = e.app.findRecordById("esp_pedidos", e.request.pathValue("id"));
  } catch (_) {
    throw new NotFoundError("Ese evento no existe.");
  }
  let puede = P.rolTiene(rol, P.ROLES_GESTION);
  if (rol === "responsable") {
    try {
      puede = P.espaciosDe(r).some((id) => e.app.findRecordById("esp_espacios", id).getStringSlice("responsables").indexOf(e.auth.id) >= 0);
    } catch (_) {
      puede = false;
    }
  }
  if (!puede) throw new ForbiddenError("Lo puede anotar el equipo o el responsable de uno de sus espacios.");
  const b = e.requestInfo().body || {};
  const como = P.texto(b.devolucion, 20);
  const detalle = P.texto(b.devolucion_detalle, 1000);
  if (["bien", "con_danos"].indexOf(como) < 0) throw new BadRequestError("Elegí cómo quedó el espacio.");
  if (como === "con_danos" && detalle.length < 3) throw new BadRequestError("Contá qué daños hubo.");
  if (["en_proceso", "finalizado"].indexOf(r.getString("estado")) < 0) throw new BadRequestError("Se anota cuando el evento ya empezó o terminó.");
  r.set("devolucion", como);
  r.set("devolucion_detalle", detalle);
  r.set("devolucion_en", A.hoy());
  r.set("devolucion_por", P.nombreDe(e.auth));
  r.set("danos_resueltos", false);
  // Los daños tienen fecha para resolverse: si no la ponen, la de la configuración.
  const limite = P.texto(b.danos_vence, 10);
  r.set("danos_vence", como === "con_danos" ? (A.esFecha(limite) ? limite : A.sumarDias(A.hoy(), P.config(e.app).dias_danos)) : "");
  e.app.saveNoValidate(r);
  try {
    H.guardar(e.app, {
      quien: e.auth.id, quien_nombre: P.nombreDe(e.auth), accion: "editar", seccion: "Pedidos", registro: r.id, pedido: r.id,
      resumen: `Anotó cómo quedó el espacio en ${P.comoSeDice(P.claseDe(r)).el} ${P.codigoCorto(r.getInt("numero"))}: ${como === "bien" ? "bien" : "con daños"}`,
    });
  } catch (err) {
    console.log("[historial] no se pudo anotar la devolución — " + err);
  }
  return e.json(200, { devolucion: como });
}, $apis.requireAuth("usuarios"));

routerAdd("POST", "/api/espacios/antecedentes", (e) => {
  const P = require(`${__hooks}/lib_pedidos.js`);
  if (!P.rolTiene(P.rolDe(e.auth), P.ROLES_LECTURA)) throw new ForbiddenError("Tu usuario no puede ver los antecedentes.");
  const b = e.requestInfo().body || {};
  return e.json(200, P.antecedentes(e.app, { id: P.texto(b.id, 40), institucion: P.texto(b.institucion, 40), telefono: b.telefono, email: b.email }));
}, $apis.requireAuth("usuarios", "_superusers"));

routerAdd("GET", "/api/espacios/semana", (e) => {
  return e.json(200, require(`${__hooks}/lib_semana.js`).armar(e.app, String(e.request.url.query().get("desde") || "")));
}, $apis.requireAuth("usuarios", "_superusers"));

routerAdd("POST", "/api/espacios/correo-prueba", (e) => {
  const P = require(`${__hooks}/lib_pedidos.js`);
  const C = require(`${__hooks}/lib_correos.js`);
  if (!P.rolTiene(P.rolDe(e.auth), P.ROLES_DIRECCION)) throw new ForbiddenError("Solo la dirección.");
  if (!C.activo(e.app)) throw new BadRequestError("El correo automático todavía no está configurado en el servidor.");
  C.encolar(e.app, {
    tipo: "prueba", para: e.auth.getString("email"), asunto: "Prueba de correo de Espacios",
    texto: "Si te llegó este correo, los avisos automáticos de Espacios funcionan.\n\n" + P.config(e.app).organismo,
  });
  return e.json(200, { para: e.auth.getString("email") });
}, $apis.requireAuth("usuarios"));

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
