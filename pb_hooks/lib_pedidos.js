/// <reference path="../pb_data/types.d.ts" />

/**
 * Reglas de los pedidos: cómo entran, qué estados pueden tomar y qué hace
 * falta para cada paso. La usan `10_pedidos.pb.js` (rutas y ganchos).
 *
 * Principio que se acordó en la charla del 3/12: el sistema ORDENA Y AVISA,
 * pero la decisión la toma el equipo. Por eso casi nada se bloquea: se exige
 * que quede escrito el porqué (un motivo, quién pidió la excepción) y queda
 * en el historial.
 */

const A = require(`${__hooks}/lib_agenda.js`);

const ROLES_GESTION = ["admin", "director", "equipo"];
const ROLES_DIRECCION = ["admin", "director"];
const ROLES_LECTURA = ["admin", "director", "equipo", "autoridad", "integracion"];

const TIPOS_INSTITUCION = [
  "club", "liga_federacion", "escuela_publica", "escuela_privada", "estado",
  "municipio", "organizacion_social", "empresa", "particular", "otro",
];
const TIPOS_EVENTO = ["deportivo", "escolar", "cultural", "institucional", "comunitario", "capacitacion", "otro"];
const NECESIDADES = [
  "sillas", "mesas", "sonido", "escenario", "electricidad", "pantalla",
  "iluminacion", "vestuarios", "banos", "limpieza", "seguridad", "otro",
];

const NOMBRE_ESTADO = {
  pendiente: "Pendiente",
  evaluacion: "En evaluación",
  viable: "Viable, falta convenio",
  aprobado: "Aprobado",
  inviable: "No se puede",
  cancelado: "Cancelado",
};

const NOMBRE_NECESIDAD = {
  sillas: "Sillas", mesas: "Mesas", sonido: "Sonido", escenario: "Escenario",
  electricidad: "Electricidad y enchufes", pantalla: "Pantalla o proyector",
  iluminacion: "Iluminación", vestuarios: "Vestuarios", banos: "Baños habilitados",
  limpieza: "Limpieza", seguridad: "Seguridad", otro: "Otros pedidos",
};

/**
 * Pasos permitidos entre estados. Volver atrás desde un estado cerrado
 * (aprobado, no se puede, cancelado) es "reabrir": solo la dirección.
 */
const PASOS = {
  pendiente: ["evaluacion", "viable", "aprobado", "inviable", "cancelado"],
  evaluacion: ["pendiente", "viable", "aprobado", "inviable", "cancelado"],
  viable: ["evaluacion", "aprobado", "inviable", "cancelado"],
  aprobado: ["evaluacion", "cancelado"],
  inviable: ["evaluacion"],
  cancelado: ["evaluacion"],
};
const REABRIR = { aprobado: ["evaluacion"], inviable: ["evaluacion"], cancelado: ["evaluacion"] };
const DECISIONES = ["viable", "aprobado", "inviable", "cancelado"];

/**
 * Error "de uso": algo que la persona tiene que corregir. Lleva una marca para
 * que las rutas lo devuelvan como mensaje (400) y no como falla del sistema.
 */
function ErrorDeUso(mensaje) {
  const e = new Error(mensaje);
  e.deUso = true;
  return e;
}

/** Rol de quien hace el pedido. El superusuario del panel técnico cuenta como admin. */
function rolDe(auth) {
  if (!auth) return "";
  let col = "";
  try {
    col = auth.collection().name;
  } catch (_) {
    return "";
  }
  if (col === "_superusers") return "admin";
  if (col !== "usuarios") return "";
  return auth.getString("rol");
}

/** Convierte un error de uso en una respuesta 400 con el mensaje; el resto sigue de largo. */
function relanzar(err) {
  if (err && err.deUso) throw new BadRequestError(err.message);
  throw err;
}

function texto(v, max) {
  if (v === null || v === undefined) return "";
  let t = String(v).replace(/\s+/g, " ").trim();
  if (max && t.length > max) t = t.slice(0, max);
  return t;
}

/** "Club Atlético  San Martín (Catamarca)" → "club atletico san martin catamarca" */
function claveDeNombre(nombre) {
  return texto(nombre)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9ñ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function config(app) {
  const r = app.findFirstRecordByFilter("esp_config", "id != ''");
  let feriados = [];
  let sugerencias = {};
  try {
    feriados = JSON.parse(toString(r.get("feriados")) || "[]") || [];
  } catch (_) {
    feriados = [];
  }
  try {
    sugerencias = JSON.parse(toString(r.get("sugerencias_contra")) || "{}") || {};
  } catch (_) {
    sugerencias = {};
  }
  return {
    registro: r,
    organismo: r.getString("organismo") || "Secretaría de Deportes y Recreación",
    contacto_telefono: r.getString("contacto_telefono"),
    contacto_email: r.getString("contacto_email"),
    lugar_convenio: r.getString("lugar_convenio"),
    dias_anticipacion: r.getInt("dias_anticipacion"),
    dias_habiles_respuesta: r.getInt("dias_habiles_respuesta") || 7,
    dias_firma_convenio: r.getInt("dias_firma_convenio") || 10,
    dias_entrega_antes: r.getInt("dias_entrega_antes"),
    feriados: Array.isArray(feriados) ? feriados.filter(A.esFecha) : [],
    sugerencias: sugerencias && typeof sugerencias === "object" ? sugerencias : {},
  };
}

/** Un registro de pedido como objeto simple, para la agenda. */
function pedidoPlano(r) {
  return {
    id: r.id,
    numero: r.getInt("numero"),
    titulo: r.getString("titulo"),
    estado: r.getString("estado"),
    institucion_nombre: r.getString("institucion_nombre"),
    espacio: r.getString("espacio"),
    fecha_desde: r.getString("fecha_desde"),
    fecha_hasta: r.getString("fecha_hasta"),
    hora_inicio: r.getString("hora_inicio"),
    hora_fin: r.getString("hora_fin"),
    armado: r.getBool("armado"),
    armado_fecha: r.getString("armado_fecha"),
    armado_hora_inicio: r.getString("armado_hora_inicio"),
    armado_hora_fin: r.getString("armado_hora_fin"),
  };
}

function actividadPlana(r) {
  return {
    id: r.id,
    nombre: r.getString("nombre"),
    titulo: r.getString("nombre"),
    area: r.getString("area"),
    espacio: r.getString("espacio"),
    dias: r.getStringSlice("dias"),
    hora_inicio: r.getString("hora_inicio"),
    hora_fin: r.getString("hora_fin"),
    desde: r.getString("desde"),
    hasta: r.getString("hasta"),
    activa: r.getBool("activa"),
    responsable_nombre: r.getString("responsable_nombre"),
    responsable_telefono: r.getString("responsable_telefono"),
  };
}

function bloqueoPlano(r) {
  return {
    id: r.id,
    titulo: r.getString("titulo"),
    espacios: r.getStringSlice("espacios"),
    desde: r.getString("desde"),
    hasta: r.getString("hasta"),
    hora_inicio: r.getString("hora_inicio"),
    hora_fin: r.getString("hora_fin"),
    motivo: r.getString("motivo"),
  };
}

/**
 * Todo lo que ocupa un espacio entre dos fechas. `desde`/`hasta` se agrandan
 * una semana para atrás y para adelante: un pedido puede tener el armado
 * hasta 7 días antes de su fecha.
 */
function ocupacionDelEspacio(app, espacioId, desde, hasta) {
  const d = A.sumarDias(desde, -8);
  const h = A.sumarDias(hasta, 8);
  const pedidos = app
    .findRecordsByFilter(
      "esp_pedidos",
      "espacio = {:e} && fecha_desde <= {:h} && fecha_hasta >= {:d} && estado != 'inviable' && estado != 'cancelado'",
      "fecha_desde",
      5000,
      0,
      { e: espacioId, d: d, h: h }
    )
    .map(pedidoPlano);
  const bloqueos = app
    .findRecordsByFilter(
      "esp_bloqueos",
      "espacios.id ?= {:e} && desde <= {:h} && hasta >= {:d}",
      "desde",
      5000,
      0,
      { e: espacioId, d: d, h: h }
    )
    .map(bloqueoPlano);
  const actividades = app
    .findRecordsByFilter("esp_actividades", "espacio = {:e} && activa = true", "", 5000, 0, { e: espacioId })
    .map(actividadPlana);
  return { pedidos: pedidos, bloqueos: bloqueos, actividades: actividades };
}

function rangoDe(p) {
  let desde = p.fecha_desde;
  if (p.armado && A.esFecha(p.armado_fecha) && p.armado_fecha < desde) desde = p.armado_fecha;
  return { desde: desde, hasta: p.fecha_hasta };
}

function disponibilidad(app, espacioId, p) {
  const r = rangoDe(p);
  return A.evaluar(p, ocupacionDelEspacio(app, espacioId, r.desde, r.hasta));
}

function siguienteNumero(app) {
  const ultimos = app.findRecordsByFilter("esp_pedidos", "numero > 0", "-numero", 1, 0);
  return ultimos.length ? ultimos[0].getInt("numero") + 1 : 1;
}

/** Código para el enlace de seguimiento: 12 letras y números sin confusiones. */
function nuevoCodigo() {
  const letras = "abcdefghjkmnpqrstuvwxyz23456789";
  let c = "";
  for (let i = 0; i < 12; i++) c += letras.charAt(Math.floor(Math.random() * letras.length));
  return c;
}

function rolTiene(rol, lista) {
  return lista.indexOf(rol) >= 0;
}

/* ───────── Entrada de un pedido (formulario público o carga del equipo) ───────── */

/**
 * Valida lo que llegó y devuelve los datos limpios. Lanza ErrorDeUso con el
 * motivo en castellano si algo no está bien.
 */
function limpiarEntrada(app, cuerpo, esEquipo) {
  const c = cuerpo || {};
  const errores = [];
  const d = {
    institucion_nombre: texto(c.institucion_nombre, 150),
    institucion_tipo: texto(c.institucion_tipo, 40),
    institucion_id: texto(c.institucion, 40),
    solicitante_nombre: texto(c.solicitante_nombre, 120),
    solicitante_telefono: texto(c.solicitante_telefono, 40),
    solicitante_email: texto(c.solicitante_email, 150).toLowerCase(),
    solicitante_cargo: texto(c.solicitante_cargo, 120),
    titulo: texto(c.titulo, 150),
    tipo_evento: texto(c.tipo_evento, 40),
    descripcion: texto(c.descripcion, 600),
    espacio: texto(c.espacio, 40),
    fecha_desde: texto(c.fecha_desde, 10),
    fecha_hasta: texto(c.fecha_hasta || c.fecha_desde, 10),
    hora_inicio: texto(c.hora_inicio, 5),
    hora_fin: texto(c.hora_fin, 5),
    armado: c.armado === true || c.armado === "true" || c.armado === "si",
    armado_fecha: texto(c.armado_fecha, 10),
    armado_hora_inicio: texto(c.armado_hora_inicio, 5),
    armado_hora_fin: texto(c.armado_hora_fin, 5),
    asistentes: 0,
    cobra_entrada: c.cobra_entrada === true || c.cobra_entrada === "true" || c.cobra_entrada === "si",
    necesidades: [],
    necesidades_detalle: texto(c.necesidades_detalle, 500),
    pedido_por: esEquipo ? texto(c.pedido_por, 120) : "",
  };
  if (!d.armado) {
    d.armado_fecha = "";
    d.armado_hora_inicio = "";
    d.armado_hora_fin = "";
  }

  if (d.institucion_id && esEquipo) {
    try {
      const inst = app.findRecordById("esp_instituciones", d.institucion_id);
      d.institucion_nombre = inst.getString("nombre");
      d.institucion_tipo = inst.getString("tipo") || d.institucion_tipo;
    } catch (_) {
      errores.push("La institución elegida ya no existe.");
    }
  } else {
    d.institucion_id = "";
  }

  if (d.institucion_nombre.length < 2) errores.push("Falta el nombre de la institución (o tu nombre, si es un pedido particular).");
  if (!rolTiene(d.institucion_tipo, TIPOS_INSTITUCION)) errores.push("Elegí qué tipo de institución es.");
  if (d.solicitante_nombre.length < 2) errores.push("Falta el nombre de quien hace el pedido.");
  const digitos = d.solicitante_telefono.replace(/\D/g, "");
  if (digitos.length < 7) errores.push("Falta un teléfono de contacto (con código de área).");
  if (d.solicitante_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.solicitante_email))
    errores.push("El correo no parece válido.");
  if (d.titulo.length < 2) errores.push("Falta el nombre del evento.");
  if (!rolTiene(d.tipo_evento, TIPOS_EVENTO)) errores.push("Elegí el tipo de evento.");

  const n = Number(c.asistentes);
  if (c.asistentes === undefined || c.asistentes === null || c.asistentes === "") {
    errores.push("Indicá cuántas personas esperan, aunque sea aproximado.");
  } else if (!isFinite(n) || n < 1 || n > 100000 || Math.floor(n) !== n) {
    errores.push("La cantidad de personas tiene que ser un número entero.");
  } else d.asistentes = n;

  const nec = Array.isArray(c.necesidades) ? c.necesidades : [];
  for (let i = 0; i < nec.length; i++) {
    const v = String(nec[i]);
    if (rolTiene(v, NECESIDADES) && d.necesidades.indexOf(v) < 0) d.necesidades.push(v);
  }

  const horario = A.validarHorario(d);
  for (let i = 0; i < horario.length; i++) errores.push(horario[i]);
  const hoy = A.hoy();
  if (A.esFecha(d.fecha_desde) && d.fecha_desde < hoy) errores.push("La fecha del evento ya pasó.");
  if (d.armado && A.esFecha(d.armado_fecha) && d.armado_fecha < hoy) errores.push("El día de armado ya pasó.");

  let espacio = null;
  if (!d.espacio) errores.push("Elegí el espacio que necesitan.");
  else {
    try {
      espacio = app.findRecordById("esp_espacios", d.espacio);
    } catch (_) {
      espacio = null;
    }
    if (!espacio || !espacio.getBool("activo") || (!esEquipo && !espacio.getBool("en_formulario"))) {
      errores.push("Ese espacio no está disponible para pedidos.");
      espacio = null;
    }
  }

  if (errores.length) throw new ErrorDeUso(errores.join(" "));
  return { datos: d, espacio: espacio };
}

/** Busca la institución por nombre (sin importar tildes ni mayúsculas) o la crea. */
function institucionPara(app, d) {
  if (d.institucion_id) return app.findRecordById("esp_instituciones", d.institucion_id);
  const clave = claveDeNombre(d.institucion_nombre);
  const existentes = app.findRecordsByFilter("esp_instituciones", "clave = {:c}", "created", 1, 0, { c: clave });
  if (existentes.length) {
    const inst = existentes[0];
    // No se pisa lo que ya está cargado: solo se completan datos que faltaban.
    let cambio = false;
    const completar = (campo, valor) => {
      if (valor && !inst.getString(campo)) {
        inst.set(campo, valor);
        cambio = true;
      }
    };
    completar("tipo", d.institucion_tipo);
    completar("contacto_nombre", d.solicitante_nombre);
    completar("telefono", d.solicitante_telefono);
    completar("email", d.solicitante_email);
    if (cambio) app.save(inst);
    return inst;
  }
  const inst = new Record(app.findCollectionByNameOrId("esp_instituciones"));
  inst.set("nombre", d.institucion_nombre);
  inst.set("tipo", d.institucion_tipo);
  inst.set("contacto_nombre", d.solicitante_nombre);
  inst.set("telefono", d.solicitante_telefono);
  inst.set("email", d.solicitante_email);
  inst.set("clave", clave);
  app.save(inst);
  return inst;
}

/**
 * Crea el pedido. Devuelve { registro, disponibilidad }.
 * `quien` es el usuario del equipo que lo carga, o null si vino del formulario.
 */
function crearPedido(app, cuerpo, quien) {
  const esEquipo = !!quien && rolTiene(rolDe(quien), ROLES_GESTION);
  const limpio = limpiarEntrada(app, cuerpo, esEquipo);
  const d = limpio.datos;
  const cfg = config(app);
  const disp = disponibilidad(app, d.espacio, d);

  if (!esEquipo && disp.estado === "bloqueada") {
    throw new ErrorDeUso(
      "Esa fecha está reservada por la Secretaría y no se puede pedir. Elegí otra fecha u otro espacio."
    );
  }

  let creado = null;
  app.runInTransaction((tx) => {
    const inst = institucionPara(tx, d);
    const r = new Record(tx.findCollectionByNameOrId("esp_pedidos"));
    r.set("numero", siguienteNumero(tx));
    r.set("codigo", nuevoCodigo());
    r.set("institucion", inst.id);
    r.set("institucion_nombre", inst.getString("nombre"));
    const campos = [
      "solicitante_nombre", "solicitante_telefono", "solicitante_email", "solicitante_cargo",
      "titulo", "tipo_evento", "descripcion", "espacio", "fecha_desde", "fecha_hasta",
      "hora_inicio", "hora_fin", "armado", "armado_fecha", "armado_hora_inicio", "armado_hora_fin",
      "asistentes", "cobra_entrada", "necesidades", "necesidades_detalle", "pedido_por",
    ];
    for (let i = 0; i < campos.length; i++) r.set(campos[i], d[campos[i]]);
    r.set("origen", esEquipo ? "carga_manual" : "formulario");
    if (esEquipo) r.set("cargado_por", quien.id);
    r.set("estado", "pendiente");
    r.set("estado_desde", new DateTime());
    const hoy = A.hoy();
    r.set("responder_antes", A.sumarDiasHabiles(hoy, cfg.dias_habiles_respuesta, cfg.feriados));
    r.set("dias_al_entrar", A.diasEntre(hoy, d.fecha_desde));
    r.set("talleres_avisados", []);
    // Sugerencia de contraprestación según el tipo de institución (se puede cambiar).
    const sug = cfg.sugerencias[inst.getString("tipo")];
    if (sug) r.set("contra_detalle", texto(sug, 1000));
    tx.save(r);
    creado = r;
  });
  return { registro: creado, disponibilidad: disp, config: cfg };
}

/* ───────── Cambios sobre un pedido ───────── */

const PROTEGIDOS = [
  "numero", "codigo", "origen", "cargado_por", "responder_antes", "dias_al_entrar",
  "estado_desde", "avisado_en", "avisado_por", "convenio_firmado_en", "contra_entregada_en",
  "institucion_nombre",
];

/**
 * Se aplica ANTES de guardar un cambio hecho desde el sistema. Corrige lo que
 * no se puede tocar a mano, completa lo que se deduce y frena lo que no
 * corresponde. Devuelve un resumen de lo que pasó (para el historial y los
 * eventos).
 */
function antesDeGuardar(app, r, quien, cuerpo) {
  const antes = r.original();
  const rol = rolDe(quien);
  const errores = [];
  const cfg = config(app);
  const hoy = A.hoy();
  const b = cuerpo || {};
  const tocado = (campo) => Object.prototype.hasOwnProperty.call(b, campo);

  // 1) Lo que nadie cambia a mano vuelve a su valor (las fechas de "cuándo se
  //    firmó / se entregó" se pueden corregir solo si vienen explícitas).
  for (let i = 0; i < PROTEGIDOS.length; i++) {
    const campo = PROTEGIDOS[i];
    if ((campo === "convenio_firmado_en" || campo === "contra_entregada_en") && tocado(campo)) continue;
    r.set(campo, antes.get(campo));
  }

  // 2) Institución: si se cambia, el nombre guardado acompaña.
  if (r.getString("institucion") !== antes.getString("institucion")) {
    if (!r.getString("institucion")) errores.push("El pedido tiene que tener una institución.");
    else {
      try {
        r.set("institucion_nombre", app.findRecordById("esp_instituciones", r.getString("institucion")).getString("nombre"));
      } catch (_) {
        errores.push("La institución elegida no existe.");
      }
    }
  }

  // 3) Horario y espacio.
  const p = pedidoPlano(r);
  const cambioAgenda =
    ["espacio", "fecha_desde", "fecha_hasta", "hora_inicio", "hora_fin", "armado", "armado_fecha", "armado_hora_inicio", "armado_hora_fin"]
      .some((c) => String(r.get(c)) !== String(antes.get(c)));
  if (!r.getBool("armado")) {
    r.set("armado_fecha", "");
    r.set("armado_hora_inicio", "");
    r.set("armado_hora_fin", "");
    p.armado_fecha = "";
  }
  if (cambioAgenda) {
    const h = A.validarHorario(p);
    for (let i = 0; i < h.length; i++) errores.push(h[i]);
    if (r.getString("espacio") !== antes.getString("espacio")) {
      try {
        const esp = app.findRecordById("esp_espacios", r.getString("espacio"));
        if (!esp.getBool("activo")) errores.push("Ese espacio está dado de baja.");
      } catch (_) {
        errores.push("El espacio elegido no existe.");
      }
    }
  }

  // 4) Excepción en la contraprestación: siempre con motivo y con quién la pidió.
  if (r.getBool("contra_exenta")) {
    if (texto(r.getString("contra_exenta_motivo")).length < 3)
      errores.push("Para no pedir contraprestación, escribí el motivo.");
    if (texto(r.getString("contra_exenta_pedida_por")).length < 2)
      errores.push("Para no pedir contraprestación, indicá quién lo decidió o lo pidió.");
  }

  // 5) Convenio y entrega: las fechas se completan solas.
  if (r.getBool("convenio_firmado") && !antes.getBool("convenio_firmado") && !A.esFecha(r.getString("convenio_firmado_en")))
    r.set("convenio_firmado_en", hoy);
  if (!r.getBool("convenio_firmado")) r.set("convenio_firmado_en", "");
  if (r.getBool("contra_entregada") && !antes.getBool("contra_entregada") && !A.esFecha(r.getString("contra_entregada_en")))
    r.set("contra_entregada_en", hoy);
  if (!r.getBool("contra_entregada")) r.set("contra_entregada_en", "");

  // 6) Estado.
  const de = antes.getString("estado");
  const a = r.getString("estado");
  let cambioEstado = false;
  if (a !== de) {
    cambioEstado = true;
    const posibles = PASOS[de] || [];
    if (posibles.indexOf(a) < 0) {
      errores.push(`No se puede pasar de «${NOMBRE_ESTADO[de]}» a «${NOMBRE_ESTADO[a] || a}».`);
    } else if (REABRIR[de] && REABRIR[de].indexOf(a) >= 0 && !rolTiene(rol, ROLES_DIRECCION)) {
      errores.push("Reabrir un pedido que ya estaba cerrado lo puede hacer solo la dirección.");
    }

    if (a === "inviable" || a === "cancelado") {
      if (texto(r.getString("motivo")).length < 3) errores.push("Escribí el motivo: es lo que se le va a contar a la institución.");
    }

    if (a === "viable") {
      if (!r.getBool("contra_exenta") && texto(r.getString("contra_detalle")).length < 3)
        errores.push("Para marcarlo viable, escribí qué contraprestación se pide (o marcá que no se pide, con el motivo).");
      if (!r.getBool("contra_exenta")) {
        if (!A.esFecha(r.getString("convenio_vence"))) {
          let vence = A.sumarDias(hoy, cfg.dias_firma_convenio);
          const tope = A.sumarDias(r.getString("fecha_desde"), -1);
          if (vence > tope) vence = tope < hoy ? hoy : tope;
          r.set("convenio_vence", vence);
        }
        if (!A.esFecha(r.getString("contra_entrega_vence"))) {
          let entrega = A.sumarDias(r.getString("fecha_desde"), -cfg.dias_entrega_antes);
          if (entrega < hoy) entrega = hoy;
          r.set("contra_entrega_vence", entrega);
        }
      }
    }

    if (a === "aprobado") {
      if (!r.getBool("contra_exenta") && !r.getBool("convenio_firmado")) {
        errores.push("Para aprobarlo falta que la institución firme el convenio (o marcar que no se pide contraprestación, con el motivo).");
      }
      if (!r.getBool("contra_exenta") && !A.esFecha(r.getString("contra_entrega_vence"))) {
        let entrega = A.sumarDias(r.getString("fecha_desde"), -cfg.dias_entrega_antes);
        if (entrega < hoy) entrega = hoy;
        r.set("contra_entrega_vence", entrega);
      }
    }

    if (a === "viable" || a === "aprobado") {
      const disp = disponibilidad(app, r.getString("espacio"), Object.assign(pedidoPlano(r), { id: r.id }));
      const frenan = A.choquesQueFrenan(disp.conflictos);
      if (frenan.length && texto(r.getString("conflicto_motivo")).length < 3) {
        const lista = frenan
          .slice(0, 3)
          .map((c) => `${c.titulo} (${c.fecha.slice(8, 10)}/${c.fecha.slice(5, 7)} ${c.desde}–${c.hasta})`)
          .join("; ");
        errores.push(
          `Se pisa con: ${lista}. Si igual va, escribí el motivo en «Por qué va igual» (queda en el historial).`
        );
      }
    }

    if (DECISIONES.indexOf(a) >= 0) {
      r.set("avisado", false);
      r.set("avisado_en", "");
      r.set("avisado_por", "");
    }
    r.set("estado_desde", new DateTime());
  }

  // 7) Aviso a la institución.
  if (r.getBool("avisado") && !antes.getBool("avisado") && !cambioEstado) {
    if (DECISIONES.indexOf(a) < 0) errores.push("Todavía no hay una respuesta para avisar.");
    r.set("avisado_en", new DateTime());
    if (quien && rolDe(quien)) r.set("avisado_por", quien.id);
  }
  if (!r.getBool("avisado")) {
    r.set("avisado_en", "");
    r.set("avisado_por", "");
  }

  // 8) Talleres avisados: solo una lista de códigos.
  let talleres = [];
  try {
    talleres = JSON.parse(toString(r.get("talleres_avisados")) || "[]");
  } catch (_) {
    talleres = [];
  }
  if (!Array.isArray(talleres)) talleres = [];
  r.set("talleres_avisados", talleres.filter((x) => typeof x === "string").slice(0, 200));

  if (errores.length) throw new ErrorDeUso(errores.join(" "));
  return { de: de, a: a, cambioEstado: cambioEstado };
}

/** Al aprobar: arma las tareas de preparación a partir de lo que pidieron. */
function crearTareas(app, r) {
  const ya = app.findRecordsByFilter("esp_tareas", "pedido = {:p}", "", 1, 0, { p: r.id });
  if (ya.length) return 0;
  const nec = r.getStringSlice("necesidades");
  const col = app.findCollectionByNameOrId("esp_tareas");
  const dia = r.getBool("armado") && A.esFecha(r.getString("armado_fecha")) ? r.getString("armado_fecha") : r.getString("fecha_desde");
  let vence = A.sumarDias(dia, -1);
  if (vence < A.hoy()) vence = A.hoy();
  let n = 0;
  const detalle = texto(r.getString("necesidades_detalle"), 120);
  const lista = nec.slice();
  if (lista.indexOf("limpieza") < 0) lista.push("limpieza");
  for (let i = 0; i < lista.length; i++) {
    const t = new Record(col);
    let titulo = `${NOMBRE_NECESIDAD[lista[i]] || lista[i]} — pedido N° ${r.getInt("numero")}`;
    if (lista[i] === "otro" && detalle) titulo = `${detalle} — pedido N° ${r.getInt("numero")}`;
    t.set("pedido", r.id);
    t.set("titulo", titulo.slice(0, 200));
    t.set("estado", "por_hacer");
    t.set("vence", vence);
    if (r.getString("asignado_a")) t.set("responsable", r.getString("asignado_a"));
    app.save(t);
    n++;
  }
  return n;
}

/* ───────── Lo que ve la institución con su enlace ───────── */

function estadoPublico(r) {
  const e = r.getString("estado");
  if (e === "pendiente") return { clave: "recibido", texto: "Recibido. Todavía no lo empezamos a evaluar." };
  if (e === "evaluacion") return { clave: "evaluacion", texto: "En evaluación." };
  if (e === "viable") {
    return r.getBool("convenio_firmado")
      ? { clave: "viable", texto: "Viable. El convenio está firmado; falta la confirmación final." }
      : { clave: "viable", texto: "Viable. Para confirmarlo falta firmar el convenio." };
  }
  if (e === "aprobado") return { clave: "aprobado", texto: "Aprobado." };
  if (e === "inviable") return { clave: "inviable", texto: "No se puede realizar en esa fecha." };
  return { clave: "cancelado", texto: "Cancelado." };
}

function seguimiento(app, codigo) {
  const c = texto(codigo, 40).toLowerCase();
  if (!/^[a-z0-9]{10,40}$/.test(c)) return null;
  let r;
  try {
    r = app.findFirstRecordByFilter("esp_pedidos", "codigo = {:c}", { c: c });
  } catch (_) {
    return null;
  }
  const cfg = config(app);
  let espacio = "";
  let sede = "";
  try {
    const esp = app.findRecordById("esp_espacios", r.getString("espacio"));
    espacio = esp.getString("nombre");
    sede = app.findRecordById("esp_sedes", esp.getString("sede")).getString("nombre");
  } catch (_) {
    /* sin datos del espacio */
  }
  const est = estadoPublico(r);
  const e = r.getString("estado");
  const res = {
    numero: r.getInt("numero"),
    titulo: r.getString("titulo"),
    institucion: r.getString("institucion_nombre"),
    espacio: espacio,
    sede: sede,
    fecha_desde: r.getString("fecha_desde"),
    fecha_hasta: r.getString("fecha_hasta"),
    hora_inicio: r.getString("hora_inicio"),
    hora_fin: r.getString("hora_fin"),
    estado: est.clave,
    estado_texto: est.texto,
    responder_antes: e === "pendiente" || e === "evaluacion" ? r.getString("responder_antes") : "",
    organismo: cfg.organismo,
    contacto_telefono: cfg.contacto_telefono,
    contacto_email: cfg.contacto_email,
  };
  if (e === "viable" || e === "aprobado") {
    if (r.getBool("contra_exenta")) res.contraprestacion = "";
    else {
      res.contraprestacion = r.getString("contra_detalle");
      res.convenio_firmado = r.getBool("convenio_firmado");
      res.convenio_vence = r.getBool("convenio_firmado") ? "" : r.getString("convenio_vence");
      res.lugar_convenio = cfg.lugar_convenio;
      res.entrega_vence = r.getBool("contra_entregada") ? "" : r.getString("contra_entrega_vence");
    }
  }
  if (e === "inviable" || e === "cancelado") {
    res.motivo = r.getString("motivo");
    res.alternativa = r.getString("alternativa");
  }
  return res;
}

/* ───────── Agenda para el calendario ───────── */

/**
 * Todo lo que pasa entre dos fechas, listo para dibujar: un renglón por cada
 * uso concreto (día y horario). Respeta lo que puede ver cada rol.
 */
function agenda(app, quien, desde, hasta, sedeId, espacioId) {
  const rol = rolDe(quien);
  if (!rol) throw new ErrorDeUso("Hace falta iniciar sesión.");
  if (!A.esFecha(desde) || !A.esFecha(hasta) || hasta < desde) throw new ErrorDeUso("Fechas no válidas.");
  if (A.diasEntre(desde, hasta) > 62) throw new ErrorDeUso("El calendario muestra hasta dos meses por vez.");

  let filtroEsp = "activo = true";
  const params = {};
  if (espacioId) {
    filtroEsp += " && id = {:e}";
    params.e = espacioId;
  } else if (sedeId) {
    filtroEsp += " && sede = {:s}";
    params.s = sedeId;
  }
  const espacios = app.findRecordsByFilter("esp_espacios", filtroEsp, "orden,nombre", 500, 0, params);
  const ids = {};
  const items = [];
  for (let i = 0; i < espacios.length; i++) ids[espacios[i].id] = espacios[i];
  const veTodo = rolTiene(rol, ROLES_LECTURA);

  for (let i = 0; i < espacios.length; i++) {
    const esp = espacios[i];
    const responsableAca = esp.getStringSlice("responsables").indexOf(quien.id) >= 0;
    const occ = ocupacionDelEspacio(app, esp.id, desde, hasta);
    for (let j = 0; j < occ.pedidos.length; j++) {
      const p = occ.pedidos[j];
      if (!veTodo && !(responsableAca && p.estado === "aprobado")) continue;
      const ocs = A.ocupacionesDePedido(p);
      for (let k = 0; k < ocs.length; k++) {
        if (ocs[k].fecha < desde || ocs[k].fecha > hasta) continue;
        items.push({
          tipo: ocs[k].parte === "armado" ? "armado" : "pedido",
          id: p.id,
          numero: p.numero,
          espacio: esp.id,
          fecha: ocs[k].fecha,
          desde: A.hhmm(ocs[k].ini),
          hasta: A.hhmm(ocs[k].fin),
          titulo: p.titulo,
          detalle: p.institucion_nombre,
          estado: p.estado,
        });
      }
    }
    for (let j = 0; j < occ.bloqueos.length; j++) {
      const b = occ.bloqueos[j];
      const ocs = A.ocurrenciasDeBloqueo(b, desde, hasta);
      for (let k = 0; k < ocs.length; k++) {
        items.push({
          tipo: "bloqueo", id: b.id, espacio: esp.id, fecha: ocs[k].fecha,
          desde: A.hhmm(ocs[k].ini), hasta: A.hhmm(ocs[k].fin), titulo: b.titulo, detalle: b.motivo, estado: "",
        });
      }
    }
    for (let j = 0; j < occ.actividades.length; j++) {
      const a = occ.actividades[j];
      const ocs = A.ocurrenciasDeActividad(a, desde, hasta);
      for (let k = 0; k < ocs.length; k++) {
        items.push({
          tipo: "actividad", id: a.id, espacio: esp.id, fecha: ocs[k].fecha,
          desde: A.hhmm(ocs[k].ini), hasta: A.hhmm(ocs[k].fin), titulo: a.nombre,
          detalle: a.responsable_nombre, estado: a.area,
        });
      }
    }
  }
  items.sort((x, y) => (x.fecha + x.desde < y.fecha + y.desde ? -1 : x.fecha + x.desde > y.fecha + y.desde ? 1 : 0));
  return {
    desde: desde,
    hasta: hasta,
    espacios: espacios.map((e) => ({ id: e.id, nombre: e.getString("nombre"), sede: e.getString("sede") })),
    items: items,
  };
}

module.exports = {
  ErrorDeUso,
  ROLES_GESTION,
  ROLES_DIRECCION,
  ROLES_LECTURA,
  TIPOS_INSTITUCION,
  TIPOS_EVENTO,
  NECESIDADES,
  NOMBRE_ESTADO,
  rolDe,
  relanzar,
  rolTiene,
  texto,
  claveDeNombre,
  config,
  pedidoPlano,
  disponibilidad,
  limpiarEntrada,
  crearPedido,
  antesDeGuardar,
  crearTareas,
  seguimiento,
  agenda,
};
