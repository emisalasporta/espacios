/// <reference path="../pb_data/types.d.ts" />

/**
 * Reglas de los pedidos: cómo entran, qué estados pueden tomar y qué hace
 * falta para cada paso.
 *
 * Principio: el sistema ORDENA Y AVISA,
 * pero la decisión la toma el equipo. Por eso casi nada se bloquea: se exige
 * que quede escrito el porqué (un motivo, quién pidió la excepción) y queda
 * en el historial.
 */

const A = require(`${__hooks}/lib_agenda.js`);
const L = require(`${__hooks}/lib_listas.js`);
const M = require(`${__hooks}/lib_mensajes.js`);

const ROLES_GESTION = ["admin", "director", "equipo"];
/** Quiénes cargan pedidos que llegan por nota, teléfono o en persona. */
const ROLES_CARGA = ["admin", "director", "equipo", "mesa"];
const ROLES_DIRECCION = ["admin", "director"];
const ROLES_LECTURA = ["admin", "director", "equipo", "autoridad", "integracion"];

const NOMBRE_ESTADO = {
  pendiente: "Pendiente",
  evaluacion: "En evaluación",
  aprobado: "Aprobado",
  en_proceso: "En proceso",
  finalizado: "Finalizado",
  completado: "Completado",
  inviable: "Inviable",
};

/**
 * Pasos que puede dar una persona. «En proceso» y «finalizado» no se eligen:
 * los pone el sistema según la fecha del evento (ver estadoPorFecha).
 * Volver atrás desde un estado cerrado es "reabrir": solo la dirección.
 */
const PASOS = {
  pendiente: ["evaluacion", "aprobado", "inviable"],
  evaluacion: ["pendiente", "aprobado", "inviable"],
  aprobado: ["evaluacion", "inviable"],
  en_proceso: ["inviable"],
  finalizado: ["completado", "inviable"],
  completado: ["finalizado"],
  inviable: ["evaluacion"],
};
const REABRIR = { aprobado: ["evaluacion"], inviable: ["evaluacion"], completado: ["finalizado"] };
const DECISIONES = ["aprobado", "inviable"];
/** Estados en que el evento está confirmado (ocupa el calendario de todos). */
const CONFIRMADOS = ["aprobado", "en_proceso", "finalizado", "completado"];

/** «E-012»: el código corto con el que se nombra y se busca un pedido. */
function codigoCorto(numero) {
  const n = String(numero || 0);
  return "E-" + (n.length < 3 ? ("000" + n).slice(-3) : n);
}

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

function siNo(v) {
  return v === true || v === "true" || v === "si";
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
  let necesidades = [];
  try {
    necesidades = JSON.parse(toString(r.get("necesidades")) || "[]") || [];
  } catch (_) {
    necesidades = [];
  }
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
    necesidades: Array.isArray(necesidades) ? necesidades.filter((n) => n && n.clave && n.nombre) : [],
    listas: L.leer(r),
    condiciones: r.getString("condiciones"),
    dias_aviso: r.getInt("dias_aviso"),
    dias_seguro_antes: r.getInt("dias_seguro_antes"),
    porcentaje_contra: r.getInt("porcentaje_contra"),
    dias_danos: r.getInt("dias_danos"),
    comodato_inventariables: r.getBool("comodato_inventariables"),
    correo_avisos: r.getString("correo_avisos"),
    resumen_semanal: r.getBool("resumen_semanal"),
  };
}

/** Un campo de lista guardado como texto estructurado. */
function listaDe(r, campo) {
  try {
    const l = JSON.parse(toString(r.get(campo)) || "[]");
    return Array.isArray(l) ? l.map((x) => String(x)) : [];
  } catch (_) {
    return [];
  }
}

/** Un campo de lista de objetos. */
function objetosDe(r, campo) {
  try {
    const l = JSON.parse(toString(r.get(campo)) || "[]");
    return Array.isArray(l) ? l.filter((x) => x && typeof x === "object") : [];
  } catch (_) {
    return [];
  }
}

function nombreDe(auth) {
  try {
    return auth.collection().name === "usuarios" ? auth.getString("nombre") : "Soporte";
  } catch (_) {
    return "";
  }
}

/** Los espacios de un pedido guardado. */
function espaciosDe(r) {
  const l = r.getStringSlice("espacios");
  return l.length ? l : [r.getString("espacio")].filter((x) => x);
}

/** Qué se pide: un evento o una actividad de todas las semanas. */
function claseDe(r) {
  return r.getString("clase") === "actividad" ? "actividad" : "evento";
}

/** Para nombrarlo en una frase: «el evento», «de la actividad». */
function comoSeDice(clase) {
  return clase === "actividad" ? { el: "la actividad", del: "de la actividad", un: "una actividad", o: "a" } : { el: "el evento", del: "del evento", un: "un evento", o: "o" };
}

/** Un registro de pedido como objeto simple, para la agenda. */
function pedidoPlano(r) {
  return {
    id: r.id,
    clase: claseDe(r),
    numero: r.getInt("numero"),
    titulo: r.getString("titulo"),
    estado: r.getString("estado"),
    institucion_nombre: r.getString("institucion_nombre"),
    espacio: r.getString("espacio"),
    espacios: espaciosDe(r),
    usos: objetosDe(r, "usos"),
    fecha_desde: r.getString("fecha_desde"),
    fecha_hasta: r.getString("fecha_hasta"),
    dias_semana: listaDe(r, "dias_semana"),
    fechas: objetosDe(r, "fechas"),
    sin_fechas: listaDe(r, "sin_fechas"),
    horarios: objetosDe(r, "horarios"),
    recesos: objetosDe(r, "recesos"),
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
    espacios: espaciosDe(r),
    usos: objetosDe(r, "usos"),
    horarios: objetosDe(r, "horarios"),
    recesos: objetosDe(r, "recesos"),
    pedido: r.getString("pedido"),
    institucion: r.getString("institucion"),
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
  // Una actividad aprobada ya está en Actividades fijas: no se cuenta dos veces.
  const d = A.sumarDias(desde, -8);
  const h = A.sumarDias(hasta, 8);
  const pedidos = app
    .findRecordsByFilter(
      "esp_pedidos",
      "espacios.id ?= {:e} && fecha_desde <= {:h} && fecha_hasta >= {:d} && estado != 'inviable' && (clase != 'actividad' || estado = 'pendiente' || estado = 'evaluacion')",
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
    .findRecordsByFilter("esp_actividades", "espacios.id ?= {:e} && activa = true", "", 5000, 0, { e: espacioId })
    .map(actividadPlana);
  return { pedidos: pedidos, bloqueos: bloqueos, actividades: actividades };
}

function rangoDe(p) {
  let desde = p.fecha_desde;
  if (p.armado && A.esFecha(p.armado_fecha) && p.armado_fecha < desde) desde = p.armado_fecha;
  return { desde: desde, hasta: p.fecha_hasta };
}

/** Mira cada espacio del pedido por separado y junta lo que encuentra. */
function disponibilidad(app, p) {
  const r = rangoDe(p);
  const espacios = A.espaciosDePedido(p);
  const peso = { libre: 0, condicionada: 1, bloqueada: 2 };
  const res = { estado: "libre", conflictos: [], por_espacio: [] };
  for (let i = 0; i < espacios.length; i++) {
    const uno = A.evaluar(Object.assign({}, p, { espacio: espacios[i], espacios: [espacios[i]] }), ocupacionDelEspacio(app, espacios[i], r.desde, r.hasta));
    if (peso[uno.estado] > peso[res.estado]) res.estado = uno.estado;
    res.conflictos = res.conflictos.concat(uno.conflictos);
    if (uno.estado === "libre") continue;
    const fechas = uno.conflictos.filter((c) => uno.estado !== "bloqueada" || c.tipo === "bloqueo").map((c) => c.fecha);
    res.por_espacio.push({
      espacio: espacios[i], nombre: lugarDe(app, espacios[i]).espacio, estado: uno.estado,
      fechas: fechas.filter((f, k) => fechas.indexOf(f) === k).sort(),
    });
  }
  res.conflictos.sort((a, b) => (a.fecha + a.desde < b.fecha + b.desde ? -1 : a.fecha + a.desde > b.fecha + b.desde ? 1 : 0));
  return res;
}

/** ¿Hace falta decir cuál se pisa? Solo si hay más de un espacio o de un día. */
function cualesSePisan(p, disp) {
  if (A.espaciosDePedido(p).length < 2 && A.fechasDePedido(p).length < 2) return [];
  return disp.por_espacio;
}

/** El número que sigue. Se recuerda el último: borrar un pedido no libera su código. */
function siguienteNumero(app) {
  const ultimos = app.findRecordsByFilter("esp_pedidos", "numero > 0", "-numero", 1, 0);
  const cfg = app.findFirstRecordByFilter("esp_config", "id != ''");
  const n = Math.max(ultimos.length ? ultimos[0].getInt("numero") : 0, cfg.getInt("ultimo_numero")) + 1;
  cfg.set("ultimo_numero", n);
  app.saveNoValidate(cfg);
  return n;
}

/** Los días de la semana de un pedido que se repite, en orden y sin repetir. */
function diasSemana(v) {
  const l = Array.isArray(v) ? v.map(String) : [];
  return ["lun", "mar", "mie", "jue", "vie", "sab", "dom"].filter((d) => l.indexOf(d) >= 0);
}

/** Código para el enlace de seguimiento: 12 letras y números sin confusiones. */
function nuevoCodigo() {
  const letras = "abcdefghjkmnpqrstuvwxyz23456789";
  let c = "";
  for (let i = 0; i < 12; i++) c += letras.charAt(Math.floor(Math.random() * letras.length));
  return c;
}

/** Los espacios que llegan de una pantalla: la lista nueva o el campo de siempre. */
function espaciosPedidos(c) {
  const l = (Array.isArray(c.espacios) ? c.espacios : [c.espacio]).map((x) => texto(x, 40)).filter((x) => x);
  return l.filter((x, i) => l.indexOf(x) === i);
}

/** Reglas de los espacios de un pedido. Agrega a `errores` lo que esté mal. */
function revisarEspacios(app, ids, errores, vale) {
  if (!ids.length) errores.push("Elegí el espacio que necesitan.");
  if (ids.length > 20) errores.push("Se pueden elegir hasta 20 espacios.");
  let sede = "";
  for (let i = 0; i < ids.length && i < 20; i++) {
    let e = null;
    try {
      e = app.findRecordById("esp_espacios", ids[i]);
    } catch (_) {
      e = null;
    }
    const mal = vale(e, ids[i]);
    if (mal) {
      if (errores.indexOf(mal) < 0) errores.push(mal);
      continue;
    }
    if (sede && e.getString("sede") !== sede) {
      errores.push("Los espacios tienen que ser de la misma sede.");
      return;
    }
    sede = e.getString("sede");
  }
}

function rolTiene(rol, lista) {
  return lista.indexOf(rol) >= 0;
}

/* ───────── Entrada de un pedido (formulario público o carga del equipo) ───────── */

/**
 * Valida lo que llegó y devuelve los datos limpios. Lanza ErrorDeUso con el
 * motivo en castellano si algo no está bien.
 */
function limpiarEntrada(app, cuerpo, esEquipo, cfg) {
  const c = cuerpo || {};
  const errores = [];
  const fija = c.clase === "actividad";
  const d = {
    clase: fija ? "actividad" : "evento",
    institucion_nombre: texto(c.institucion_nombre, 150),
    institucion_tipo: texto(c.institucion_tipo, 40),
    institucion_id: texto(c.institucion, 40),
    solicitante_nombre: texto(c.solicitante_nombre, 120),
    solicitante_telefono: texto(c.solicitante_telefono, 40),
    solicitante_email: texto(c.solicitante_email, 150).toLowerCase(),
    solicitante_cargo: texto(c.solicitante_cargo, 120),
    titulo: texto(c.titulo, 150),
    tipo_evento: fija ? "" : texto(c.tipo_evento, 40),
    area: fija ? texto(c.area, 40) : "",
    disciplina: fija ? texto(c.disciplina, 40) : "",
    dirigida: fija ? texto(c.dirigida, 200) : "",
    contacto2_nombre: fija ? texto(c.contacto2_nombre, 120) : "",
    contacto2_telefono: fija ? texto(c.contacto2_telefono, 40) : "",
    horarios: Array.isArray(c.horarios) ? c.horarios : [],
    recesos: Array.isArray(c.recesos) ? c.recesos : [],
    descripcion: texto(c.descripcion, 600),
    espacios: espaciosPedidos(c),
    usos: Array.isArray(c.usos) ? c.usos : [],
    fechas: !fija && Array.isArray(c.fechas) ? c.fechas : [],
    sin_fechas: !fija && Array.isArray(c.sin_fechas) ? c.sin_fechas : [],
    fecha_desde: texto(c.fecha_desde, 10),
    fecha_hasta: texto(c.fecha_hasta || (fija ? "" : c.fecha_desde), 10),
    dias_semana: diasSemana(c.dias_semana),
    hora_inicio: texto(c.hora_inicio, 5),
    hora_fin: texto(c.hora_fin, 5),
    armado: !fija && (c.armado === true || c.armado === "true" || c.armado === "si"),
    armado_fecha: texto(c.armado_fecha, 10),
    armado_hora_inicio: texto(c.armado_hora_inicio, 5),
    armado_hora_fin: texto(c.armado_hora_fin, 5),
    asistentes: 0,
    cobra_entrada: siNo(c.cobra_entrada),
    valor_entrada: 0,
    riesgo: siNo(c.riesgo),
    requisitos_previos: fija ? "" : texto(c.requisitos_previos, 500),
    acepta_condiciones: siNo(c.acepta_condiciones),
    necesidades: [],
    necesidades_detalle: texto(c.necesidades_detalle, 500),
    pedido_por: esEquipo ? texto(c.pedido_por, 120) : "",
    recibido_el: esEquipo ? texto(c.recibido_el, 10) : "",
  };
  d.espacio = d.espacios[0] || "";
  A.ordenarFechas(d);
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
  if (!L.vale(cfg.listas.tipo_institucion, d.institucion_tipo)) errores.push("Elegí qué tipo de institución es.");
  if (d.solicitante_nombre.length < 2) errores.push("Falta el nombre de quien hace el pedido.");
  const digitos = d.solicitante_telefono.replace(/\D/g, "");
  if (digitos.length < 7) errores.push("Falta un teléfono de contacto (con código de área).");
  if (d.solicitante_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.solicitante_email))
    errores.push("El correo no parece válido.");
  if (!d.acepta_condiciones && !esEquipo) errores.push("Falta aceptar las condiciones de uso.");
  if (d.titulo.length < 2) errores.push(`Falta el nombre ${comoSeDice(d.clase).del}.`);
  if (!fija && !L.vale(cfg.listas.tipo_evento, d.tipo_evento)) errores.push("Elegí el tipo de evento.");
  if (fija && !L.vale(cfg.listas.disciplina, d.disciplina)) errores.push("Elegí la disciplina.");
  if (d.area && !L.vale(cfg.listas.area, d.area)) errores.push("Elegí el área de la lista.");

  const n = Number(c.asistentes);
  if (c.asistentes === undefined || c.asistentes === null || c.asistentes === "") {
    errores.push("Indicá cuántas personas esperan, aunque sea aproximado.");
  } else if (!isFinite(n) || n < 1 || n > 100000 || Math.floor(n) !== n) {
    errores.push("La cantidad de personas tiene que ser un número entero.");
  } else d.asistentes = n;

  if (d.cobra_entrada && c.valor_entrada !== undefined && c.valor_entrada !== null && c.valor_entrada !== "") {
    const v = Number(c.valor_entrada);
    if (!isFinite(v) || v < 0 || v > 100000000) errores.push(`El valor de la ${fija ? "cuota" : "entrada"} tiene que ser un número.`);
    else d.valor_entrada = v;
  }

  d.necesidades = necesidadesValidas(c.necesidades, cfg, []);

  if (!fija && siNo(c.se_repite) && !d.dias_semana.length) errores.push("Elegí qué días de la semana se repite.");
  const horario = A.validarHorario(d);
  for (let i = 0; i < horario.length; i++) errores.push(horario[i]);
  const hoy = A.hoy();
  if (A.esFecha(d.fecha_desde) && d.fecha_desde < hoy) errores.push(fija ? "El día en que empieza ya pasó." : "La fecha del evento ya pasó.");
  if (d.armado && A.esFecha(d.armado_fecha) && d.armado_fecha < hoy) errores.push("El día de armado ya pasó.");

  if (d.recibido_el && (!A.esFecha(d.recibido_el) || d.recibido_el > hoy || A.diasEntre(d.recibido_el, hoy) > 366))
    errores.push("La fecha en que llegó la nota no es válida.");
  if (!d.recibido_el) d.recibido_el = hoy;

  revisarEspacios(app, d.espacios, errores, (e) =>
    !e || !e.getBool("activo") || (!esEquipo && !e.getBool("en_formulario")) ? "Ese espacio no está disponible para pedidos." : ""
  );

  if (errores.length) throw new ErrorDeUso(errores.join(" "));
  return { datos: d };
}

/** Deja solo lo que existe en la lista que editó la dirección (o lo que el pedido ya tenía). */
function necesidadesValidas(lista, cfg, yaTenia) {
  const claves = {};
  for (let i = 0; i < cfg.necesidades.length; i++) claves[cfg.necesidades[i].clave] = 1;
  for (let i = 0; i < yaTenia.length; i++) claves[yaTenia[i]] = 1;
  const salida = [];
  const l = Array.isArray(lista) ? lista : [];
  for (let i = 0; i < l.length; i++) {
    const v = String(l[i]);
    if (claves[v] && salida.indexOf(v) < 0) salida.push(v);
  }
  return salida;
}

function nombreNecesidad(cfg, clave) {
  for (let i = 0; i < cfg.necesidades.length; i++) if (cfg.necesidades[i].clave === clave) return cfg.necesidades[i].nombre;
  return clave;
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
  const esEquipo = !!quien && rolTiene(rolDe(quien), ROLES_CARGA);
  const cfg = config(app);
  const limpio = limpiarEntrada(app, cuerpo, esEquipo, cfg);
  const d = limpio.datos;
  const disp = disponibilidad(app, d);

  if (!esEquipo && disp.estado === "bloqueada") {
    const cuales = cualesSePisan(d, disp).filter((x) => x.estado === "bloqueada").map((x) => `${x.nombre}: ${M.enLista(x.fechas.map(M.dia))}.`);
    throw new ErrorDeUso(
      ["Esa fecha está reservada por la Secretaría y no se puede pedir. Elegí otra fecha u otro espacio."].concat(cuales).join(" ")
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
      "clase", "titulo", "tipo_evento", "area", "disciplina", "dirigida", "contacto2_nombre", "contacto2_telefono", "horarios", "recesos", "descripcion", "espacio", "espacios", "usos", "fecha_desde", "fecha_hasta", "dias_semana", "fechas", "sin_fechas", "recibido_el",
      "hora_inicio", "hora_fin", "armado", "armado_fecha", "armado_hora_inicio", "armado_hora_fin",
      "asistentes", "cobra_entrada", "valor_entrada", "riesgo", "requisitos_previos", "acepta_condiciones",
      "necesidades", "necesidades_detalle", "pedido_por",
    ];
    for (let i = 0; i < campos.length; i++) r.set(campos[i], d[campos[i]]);
    r.set("origen", esEquipo ? "carga_manual" : "formulario");
    if (esEquipo) r.set("cargado_por", quien.id);
    r.set("estado", "pendiente");
    r.set("estado_desde", new DateTime());
    const hoy = A.hoy();
    // Los plazos corren desde que llegó la nota, no desde que se cargó.
    r.set("responder_antes", A.sumarDiasHabiles(d.recibido_el, cfg.dias_habiles_respuesta, cfg.feriados));
    r.set("dias_al_entrar", A.diasEntre(d.recibido_el, d.fecha_desde));
    r.set("talleres_avisados", []);
    r.set("contra_items", []);
    r.set("seguro_vence", plazoAntes(d.fecha_desde, cfg.dias_seguro_antes, hoy));
    // Sugerencia de contraprestación según el tipo de institución (se puede cambiar).
    const sug = cfg.sugerencias[inst.getString("tipo")];
    if (sug) r.set("contra_detalle", texto(sug, 1000));
    tx.save(r);
    creado = r;
  });
  return { registro: creado, disponibilidad: disp, config: cfg };
}

/* ───────── Cambios sobre un pedido ───────── */

/** La fecha que cae `dias` antes del evento, sin quedar en el pasado. */
function plazoAntes(fechaEvento, dias, hoy) {
  const f = A.sumarDias(fechaEvento, -dias);
  return f < hoy ? hoy : f;
}

/** En qué estado tiene que estar un pedido confirmado según la hora que es. */
function estadoPorFecha(p, ahora) {
  const l = A.limitesDePedido(p);
  if (ahora < l.inicio) return "aprobado";
  if (ahora < l.fin) return "en_proceso";
  return "finalizado";
}

/** Lo que se pide a cambio, elegido de las necesidades: lista limpia. */
function itemsLimpios(v) {
  // Un campo estructurado llega como texto en bytes: siempre se lee así.
  let l = [];
  try {
    l = JSON.parse(toString(v) || "[]");
  } catch (_) {
    l = [];
  }
  if (!Array.isArray(l)) return [];
  const salida = [];
  for (let i = 0; i < l.length && salida.length < 40; i++) {
    const x = l[i] || {};
    const nombre = texto(x.nombre, 150);
    if (nombre.length < 2) continue;
    let cantidad = Math.floor(Number(x.cantidad) || 1);
    if (cantidad < 1) cantidad = 1;
    if (cantidad > 100000) cantidad = 100000;
    const valor = Number(x.valor);
    salida.push({
      necesidad: texto(x.necesidad, 40),
      sede: texto(x.sede, 40),
      nombre: nombre,
      cantidad: cantidad,
      valor: isFinite(valor) && valor > 0 ? valor : 0,
      inventariable: !!x.inventariable,
      codigo: texto(x.codigo, 60),
    });
  }
  return salida;
}

/** ¿Está dicho qué se pide a cambio (o que no se pide nada)? */
function contraDefinida(r) {
  return r.getBool("contra_exenta") || texto(r.getString("contra_detalle")).length >= 3 || itemsLimpios(r.get("contra_items")).length > 0;
}

const PROTEGIDOS = [
  "numero", "codigo", "origen", "cargado_por", "responder_antes", "dias_al_entrar",
  "estado_desde", "avisado_en", "avisado_por", "convenio_firmado_en", "contra_entregada_en",
  "institucion_nombre", "seguro_presentado_en", "devolucion_en", "devolucion_por", "acepta_condiciones", "nota", "recibido_el",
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
    if ((campo === "convenio_firmado_en" || campo === "contra_entregada_en" || campo === "seguro_presentado_en") && tocado(campo)) continue;
    r.set(campo, antes.get(campo));
  }

  // 2) Institución: si se cambia, el nombre guardado acompaña.
  if (r.getString("institucion") !== antes.getString("institucion")) {
    if (!r.getString("institucion")) errores.push("Falta la institución que lo pide.");
    else {
      try {
        r.set("institucion_nombre", app.findRecordById("esp_instituciones", r.getString("institucion")).getString("nombre"));
      } catch (_) {
        errores.push("La institución elegida no existe.");
      }
    }
  }

  // 3) Horario y espacios.
  const p = pedidoPlano(r);
  const previo = pedidoPlano(antes);
  if (p.clase !== previo.clase && ["pendiente", "evaluacion"].indexOf(antes.getString("estado")) < 0)
    errores.push("Si es un evento o una actividad se cambia antes de decidir.");
  r.set("clase", p.clase);
  if (p.clase === "actividad") {
    p.fechas = [];
    p.sin_fechas = [];
    p.armado = false;
    r.set("armado", false);
    r.set("tipo_evento", "");
  } else for (const c of ["area", "disciplina", "dirigida", "contacto2_nombre", "contacto2_telefono"]) r.set(c, "");
  // `espacio` es siempre el primero de la lista; si cambian solo ese, es el único.
  if (!tocado("espacios") && tocado("espacio") && p.espacio !== previo.espacio) p.espacios = [p.espacio];
  p.espacios = p.espacios.filter((x, i, l) => x && l.indexOf(x) === i);
  p.espacio = p.espacios[0] || "";
  p.dias_semana = diasSemana(p.dias_semana);
  A.ordenarFechas(p);
  if (!p.armado) p.armado_fecha = p.armado_hora_inicio = p.armado_hora_fin = "";
  for (const c of ["armado_fecha", "armado_hora_inicio", "armado_hora_fin", "espacio", "espacios", "usos", "fecha_desde", "fecha_hasta", "hora_inicio", "hora_fin", "dias_semana", "fechas", "sin_fechas", "horarios", "recesos"]) r.set(c, p[c]);
  // Qué se hace en cada espacio se puede corregir sin que cuente como moverlo.
  const agendaDe = (x) =>
    JSON.stringify([
      x.clase, x.horarios, x.recesos, x.espacios, x.fecha_desde, x.fecha_hasta, x.hora_inicio, x.hora_fin, x.dias_semana, x.sin_fechas, x.armado, x.armado_fecha, x.armado_hora_inicio, x.armado_hora_fin,
      x.fechas.map((f) => [f.fecha, f.hora_inicio, f.hora_fin]), x.usos.filter((u) => u.hora_inicio).map((u) => [u.espacio, u.hora_inicio, u.hora_fin]),
    ]);
  const cambioAgenda = agendaDe(p) !== agendaDe(previo);
  if (cambioAgenda) {
    const h = A.validarHorario(p);
    for (let i = 0; i < h.length; i++) errores.push(h[i]);
    if (p.espacios.join() !== previo.espacios.join())
      revisarEspacios(app, p.espacios, errores, (e, id) =>
        !e ? "El espacio elegido no existe." : !e.getBool("activo") && previo.espacios.indexOf(id) < 0 ? "Ese espacio está dado de baja." : ""
      );
  }

  // 4) Excepción en la contraprestación: siempre con motivo y con quién la pidió.
  if (r.getBool("contra_exenta")) {
    if (texto(r.getString("contra_exenta_motivo")).length < 3)
      errores.push("Para no pedir contraprestación, escribí el motivo.");
    if (texto(r.getString("contra_exenta_pedida_por")).length < 2)
      errores.push("Para no pedir contraprestación, indicá quién lo decidió o lo pidió.");
  }

  // 5) Lo que pidieron y lo que se les pide: siempre listas limpias.
  if (tocado("necesidades")) {
    r.set("necesidades", necesidadesValidas(listaDe(r, "necesidades"), cfg, listaDe(antes, "necesidades")));
  }
  r.set("contra_items", itemsLimpios(r.get("contra_items")));
  if (antes.getBool("contra_entregada") && r.getBool("contra_entregada")) {
    const igual = (c) => r.getString(c) === antes.getString(c);
    if (JSON.stringify(itemsLimpios(r.get("contra_items"))) !== JSON.stringify(itemsLimpios(antes.get("contra_items"))) ||
        !igual("contra_detalle") || r.getBool("contra_exenta") !== antes.getBool("contra_exenta"))
      errores.push("Ya figura como recibida. Para cambiar qué se pidió, primero destildá «Contraprestación recibida».");
  }
  if (!r.getBool("cobra_entrada")) r.set("valor_entrada", 0);

  // 6) Comodato, seguro, entrega y devolución: las fechas se completan solas.
  const marca = (campo, campoFecha) => {
    if (r.getBool(campo) && !antes.getBool(campo) && !A.esFecha(r.getString(campoFecha))) r.set(campoFecha, hoy);
    if (!r.getBool(campo)) r.set(campoFecha, "");
  };
  marca("convenio_firmado", "convenio_firmado_en");
  marca("seguro_presentado", "seguro_presentado_en");
  marca("contra_entregada", "contra_entregada_en");
  if (r.getBool("contra_entregada") && !antes.getBool("contra_entregada") && !contraDefinida(r))
    errores.push("Primero anotá qué se le pidió a cambio.");
  if (r.getString("devolucion") !== antes.getString("devolucion")) {
    if (r.getString("devolucion")) {
      if (r.getString("fecha_desde") > hoy) errores.push("Todavía no empezó: no se puede anotar cómo quedó el espacio.");
      r.set("devolucion_en", hoy);
      r.set("devolucion_por", quien && rolDe(quien) ? nombreDe(quien) : "");
    } else {
      r.set("devolucion_en", "");
      r.set("devolucion_por", "");
    }
  }
  if (r.getString("devolucion") !== "con_danos") {
    r.set("danos_resueltos", false);
    r.set("danos_vence", "");
  }
  if (r.getBool("seguro_presentado")) r.set("seguro_no_va", false);
  if (r.getString("devolucion") === "con_danos" && texto(r.getString("devolucion_detalle")).length < 3)
    errores.push("Contá qué daños hubo.");

  /** Pisar algo confirmado no frena, pero hay que escribir por qué va igual. */
  const revisarChoques = (conMotivo) => {
    if (conMotivo) return;
    const plano = Object.assign(pedidoPlano(r), { id: r.id });
    const disp = disponibilidad(app, plano);
    const frenan = A.choquesQueFrenan(disp.conflictos);
    if (!frenan.length) return;
    const lista = frenan
      .slice(0, 3)
      .map((c) => `${c.titulo} (${plano.espacios.length > 1 ? lugarDe(app, c.espacio).espacio + ", " : ""}${c.fecha.slice(8, 10)}/${c.fecha.slice(5, 7)} ${c.desde} a ${c.hasta})`)
      .join("; ");
    errores.push(`Se pisa con: ${lista}. Si igual va, escribí el motivo en «Por qué va igual» (queda en el historial).`);
  };

  // 7) Estado.
  const de = antes.getString("estado");
  let a = r.getString("estado");
  let cambioEstado = false;
  if (a !== de) {
    cambioEstado = true;
    const posibles = PASOS[de] || [];
    if (posibles.indexOf(a) < 0) {
      errores.push(`No se puede pasar de «${NOMBRE_ESTADO[de] || de}» a «${NOMBRE_ESTADO[a] || a}».`);
    } else if (REABRIR[de] && REABRIR[de].indexOf(a) >= 0 && !rolTiene(rol, ROLES_DIRECCION)) {
      errores.push("Reabrir algo que ya estaba cerrado lo puede hacer solo la dirección.");
    }

    if (a === "inviable") {
      if (texto(r.getString("motivo")).length < 3) errores.push("Escribí el motivo: queda solo para el equipo.");
    } else r.set("se_bajo", false);

    if (a === "aprobado") {
      revisarChoques(texto(r.getString("conflicto_motivo")).length >= 3);
      const evento = r.getString("fecha_desde");
      if (!A.esFecha(r.getString("convenio_vence"))) {
        let vence = A.sumarDias(hoy, cfg.dias_firma_convenio);
        const tope = A.sumarDias(evento, -1);
        if (vence > tope) vence = tope < hoy ? hoy : tope;
        r.set("convenio_vence", vence);
      }
      if (!A.esFecha(r.getString("contra_entrega_vence")))
        r.set("contra_entrega_vence", plazoAntes(evento, cfg.dias_entrega_antes, hoy));
      if (!A.esFecha(r.getString("seguro_vence"))) r.set("seguro_vence", plazoAntes(evento, cfg.dias_seguro_antes, hoy));
    }

    if (a === "completado") {
      if (!r.getBool("convenio_firmado")) errores.push("Para completarlo falta marcar el comodato firmado.");
      if (!r.getBool("seguro_presentado") && !r.getBool("seguro_no_va")) errores.push("Para completarlo falta marcar el seguro (o que no corresponde).");
      if (!r.getBool("contra_exenta") && !r.getBool("contra_entregada"))
        errores.push("Para completarlo falta marcar que entregaron la contraprestación (o que no se pide, con el motivo).");
      if (!r.getString("devolucion")) errores.push("Para completarlo falta anotar cómo devolvieron el espacio.");
      if (r.getString("devolucion") === "con_danos" && !r.getBool("danos_resueltos"))
        errores.push("Para completarlo falta marcar que los daños quedaron resueltos.");
    }

    if (DECISIONES.indexOf(a) >= 0) {
      r.set("avisado", false);
      r.set("avisado_en", "");
      r.set("avisado_por", "");
    }
    r.set("estado_desde", new DateTime());
  }

  // Si cambian las fechas de algo ya confirmado, los plazos que no se tocaron
  // a mano acompañan, y el estado se vuelve a calcular.
  if (cambioAgenda && !errores.length) {
    const evento = r.getString("fecha_desde");
    const acompaña = (campo, dias) => {
      const viejo = antes.getString(campo);
      if (!A.esFecha(viejo) || tocado(campo)) return;
      if (viejo === A.sumarDias(antes.getString("fecha_desde"), -dias)) r.set(campo, plazoAntes(evento, dias, hoy));
    };
    acompaña("seguro_vence", cfg.dias_seguro_antes);
    acompaña("contra_entrega_vence", cfg.dias_entrega_antes);
  }
  // Mover algo ya aprobado es otra decisión: se revisa con qué se pisa, y hay
  // que volver a avisar a la institución y a los profes.
  const movido = cambioAgenda && !cambioEstado && a === "aprobado" && !errores.length;
  if (movido) {
    revisarChoques(tocado("conflicto_motivo") && texto(r.getString("conflicto_motivo")).length >= 3);
    r.set("avisado", false);
    r.set("talleres_avisados", []);
    const tope = A.sumarDias(r.getString("fecha_desde"), -1);
    if (r.getString("convenio_vence") > tope && !r.getBool("convenio_firmado")) r.set("convenio_vence", tope < hoy ? hoy : tope);
  }
  if (["aprobado", "en_proceso", "finalizado"].indexOf(a) >= 0 && (cambioEstado || cambioAgenda) && !errores.length) {
    const real = estadoPorFecha(pedidoPlano(r), A.ahora());
    if (real !== a) {
      // Recién aprobado algo que ya pasó, o corrido de fecha.
      r.set("estado", real);
      if (!cambioEstado) r.set("estado_desde", new DateTime());
    }
  }

  // 8) Aviso a la institución.
  if (r.getBool("avisado") && !antes.getBool("avisado") && !cambioEstado) {
    if (a === "pendiente" || a === "evaluacion") errores.push("Todavía no hay una respuesta para avisar.");
    r.set("avisado_en", new DateTime());
    if (quien && rolDe(quien)) r.set("avisado_por", quien.id);
  }
  if (!r.getBool("avisado")) {
    r.set("avisado_en", "");
    r.set("avisado_por", "");
  }

  // 9) Talleres avisados: solo una lista de códigos.
  let talleres = [];
  try {
    talleres = JSON.parse(toString(r.get("talleres_avisados")) || "[]");
  } catch (_) {
    talleres = [];
  }
  if (!Array.isArray(talleres)) talleres = [];
  r.set("talleres_avisados", talleres.filter((x) => typeof x === "string").slice(0, 200));

  if (errores.length) throw new ErrorDeUso(errores.join(" "));
  return { de: de, a: a, cambioEstado: cambioEstado, movido: movido, diaAntes: diaDePreparar(antes), entrego: r.getBool("contra_entregada") !== antes.getBool("contra_entregada") };
}

/** El primer día que tiene que estar todo listo (el del armado, si hay). */
function diaDePreparar(r) {
  return r.getBool("armado") && A.esFecha(r.getString("armado_fecha")) ? r.getString("armado_fecha") : r.getString("fecha_desde");
}

/** Si el evento se corre, las tareas que faltan se corren igual. */
function moverTareas(app, r, diaAntes) {
  const corrio = A.diasEntre(diaAntes, diaDePreparar(r));
  if (!corrio) return;
  const l = app.findRecordsByFilter("esp_tareas", "pedido = {:p} && estado != 'hecha' && vence != ''", "", 200, 0, { p: r.id });
  for (let i = 0; i < l.length; i++) {
    const v = A.sumarDias(l[i].getString("vence"), corrio);
    l[i].set("vence", v < A.hoy() ? A.hoy() : v);
    app.save(l[i]);
  }
}

/** El evento no se hace: lo que faltaba preparar ya no hace falta. */
function soltarTareas(app, r) {
  const l = app.findRecordsByFilter("esp_tareas", "pedido = {:p} && estado != 'hecha'", "", 200, 0, { p: r.id });
  for (let i = 0; i < l.length; i++) app.delete(l[i]);
}

/** Al aprobar: arma las tareas de preparación a partir de lo que pidieron. */
function crearTareas(app, r) {
  const ya = app.findRecordsByFilter("esp_tareas", "pedido = {:p}", "", 200, 0, { p: r.id }).map((t) => t.getString("titulo"));
  const nec = listaDe(r, "necesidades");
  const cfg = config(app);
  const cod = codigoCorto(r.getInt("numero"));
  const col = app.findCollectionByNameOrId("esp_tareas");
  let vence = A.sumarDias(diaDePreparar(r), -1);
  if (vence < A.hoy()) vence = A.hoy();
  let n = 0;
  const detalle = texto(r.getString("necesidades_detalle"), 120);
  const lista = nec.slice();
  const lugares = espaciosDe(r);
  // La limpieza de una actividad de todas las semanas es la de siempre.
  if (claseDe(r) === "evento" && lista.indexOf("limpieza") < 0) lista.push("limpieza");
  for (let i = 0; i < lista.length; i++) {
    const t = new Record(col);
    let titulo = `${nombreNecesidad(cfg, lista[i])} (${cod})`;
    if (lista[i] === "otro" && detalle) titulo = `${detalle} (${cod})`;
    if (lista[i] === "limpieza" && lugares.length > 1) titulo = `${nombreNecesidad(cfg, lista[i])}: ${lugarDe(app, lugares).espacio}`.slice(0, 185) + ` (${cod})`;
    if (ya.indexOf(titulo.slice(0, 200)) >= 0) continue;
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

/**
 * Nunca se escribe un «no» ni qué se pide a cambio: las malas noticias se
 * dan por teléfono y la contraprestación se conversa al firmar.
 */
function estadoPublico(r) {
  const e = r.getString("estado");
  const fija = claseDe(r) === "actividad";
  if (e === "pendiente") return { clave: "recibido", texto: "Lo recibimos." };
  if (e === "evaluacion") return { clave: "evaluacion", texto: "Lo estamos evaluando." };
  if (e === "aprobado") {
    return r.getBool("convenio_firmado")
      ? { clave: "aprobado", texto: "Está aprobado y el comodato está firmado." }
      : { clave: "aprobado", texto: "Está aprobado. Falta firmar el comodato." };
  }
  if (e === "en_proceso") return { clave: "en_proceso", texto: fija ? "La actividad está en curso." : "El evento está en curso." };
  if (e === "finalizado") return { clave: "finalizado", texto: fija ? "La actividad ya terminó." : "El evento ya se hizo." };
  if (e === "completado") return { clave: "completado", texto: "Todo cumplido. ¡Gracias!" };
  return {
    clave: "telefono",
    texto: r.getBool("avisado")
      ? "Ya hablamos con vos por este pedido. Si te quedó alguna duda, comunicate con nosotros."
      : "Te vamos a llamar por teléfono para conversar sobre este pedido.",
  };
}

/** Uno o varios espacios (de la misma sede), en palabras: "Cancha y Pista". */
function lugarDe(app, ids) {
  const res = { espacio: "", sede: "", direccion: "", sede_id: "", nombres: {} };
  const l = Array.isArray(ids) ? ids : [ids];
  const nombres = [];
  for (let i = 0; i < l.length; i++) {
    try {
      const esp = app.findRecordById("esp_espacios", l[i]);
      nombres.push(esp.getString("nombre"));
      res.nombres[l[i]] = esp.getString("nombre");
      if (res.sede_id) continue;
      const s = app.findRecordById("esp_sedes", esp.getString("sede"));
      res.sede = s.getString("nombre");
      res.direccion = s.getString("direccion");
      res.sede_id = s.id;
    } catch (_) {
      /* dado de baja: se sigue con los demás */
    }
  }
  res.espacio = M.enLista(nombres);
  return res;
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
  const plano = pedidoPlano(r);
  const l = lugarDe(app, plano.espacios);
  const est = estadoPublico(r);
  const e = r.getString("estado");
  const res = {
    codigo: codigoCorto(r.getInt("numero")),
    clase: plano.clase,
    titulo: r.getString("titulo"),
    institucion: r.getString("institucion_nombre"),
    espacio: l.espacio,
    sede: l.sede,
    direccion: l.direccion,
    fecha_desde: r.getString("fecha_desde"),
    fecha_hasta: r.getString("fecha_hasta"),
    hora_inicio: r.getString("hora_inicio"),
    hora_fin: r.getString("hora_fin"),
    dias_semana: plano.dias_semana,
    fechas: plano.fechas,
    sin_fechas: plano.sin_fechas,
    horarios: plano.horarios,
    recesos: plano.recesos,
    detalle: M.detalleEspacios(plano, l.nombres),
    estado: est.clave,
    estado_texto: est.texto,
    responder_antes: e === "pendiente" || e === "evaluacion" ? r.getString("responder_antes") : "",
    organismo: cfg.organismo,
    contacto_telefono: cfg.contacto_telefono,
    contacto_email: cfg.contacto_email,
  };
  if (e === "aprobado" || e === "en_proceso" || e === "finalizado") {
    res.falta = [];
    if (!r.getBool("convenio_firmado"))
      res.falta.push({ que: "Firmar el comodato", hasta: r.getString("convenio_vence"), donde: cfg.lugar_convenio });
    if (!r.getBool("seguro_presentado") && !r.getBool("seguro_no_va") && e === "aprobado") res.falta.push({ que: "Presentar el seguro", hasta: r.getString("seguro_vence"), donde: "" });
    if (!r.getBool("contra_exenta") && !r.getBool("contra_entregada"))
      res.falta.push({ que: "Cumplir la contraprestación acordada", hasta: r.getString("contra_entrega_vence"), donde: "" });
  }
  return res;
}

/* ───────── Antecedentes: ¿quien pide debe algo de antes? ───────── */

/**
 * Otros pedidos de la misma institución, el mismo teléfono o el mismo correo
 * con algo sin cumplir. Se muestra al evaluar un pedido nuevo.
 */
function antecedentes(app, q) {
  const tel = String(q.telefono || "").replace(/\D/g, "").slice(-10);
  const mail = texto(q.email, 150).toLowerCase();
  const inst = texto(q.institucion, 40);
  const hoy = A.hoy();
  const peds = app.findRecordsByFilter("esp_pedidos", "estado != 'pendiente' && estado != 'evaluacion'", "-fecha_desde", 5000, 0);
  const res = { cumplidos: 0, deudas: [] };
  for (let i = 0; i < peds.length; i++) {
    const r = peds[i];
    if (r.id === q.id) continue;
    const suTel = r.getString("solicitante_telefono").replace(/\D/g, "").slice(-10);
    const mismo =
      (inst && r.getString("institucion") === inst) ||
      (tel.length >= 7 && suTel === tel) ||
      (mail && r.getString("solicitante_email").toLowerCase() === mail);
    if (!mismo) continue;
    const e = r.getString("estado");
    if (e === "completado") {
      res.cumplidos++;
      continue;
    }
    if (e === "inviable") continue;
    const debe = [];
    const vencida = A.esFecha(r.getString("contra_entrega_vence")) && r.getString("contra_entrega_vence") < hoy;
    if (!r.getBool("contra_exenta") && !r.getBool("contra_entregada") && (e === "finalizado" || vencida)) debe.push("la contraprestación");
    if (r.getString("devolucion") === "con_danos" && !r.getBool("danos_resueltos")) debe.push("los daños del espacio");
    if (debe.length) {
      res.deudas.push({
        id: r.id, codigo: codigoCorto(r.getInt("numero")), titulo: r.getString("titulo"),
        institucion: r.getString("institucion_nombre"), fecha: r.getString("fecha_desde"), debe: debe.join(" y "),
      });
    }
  }
  return res;
}

/* ───────── Agenda para el calendario ───────── */

function nombreInstitucion(app, id) {
  if (!id) return "";
  try {
    return app.findRecordById("esp_instituciones", id).getString("nombre");
  } catch (_) {
    return "";
  }
}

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
  const items = [];
  const veTodo = rolTiene(rol, ROLES_LECTURA) || rol === "mesa";

  for (let i = 0; i < espacios.length; i++) {
    const esp = espacios[i];
    const occ = ocupacionDelEspacio(app, esp.id, desde, hasta);
    for (let j = 0; j < occ.pedidos.length; j++) {
      const p = occ.pedidos[j];
      // Lo confirmado lo ven todos; lo que falta decidir, solo el equipo.
      const confirmado = CONFIRMADOS.indexOf(p.estado) >= 0;
      if (!confirmado && !veTodo) continue;
      const ocs = A.ocupacionesDePedido(p).filter((o) => o.espacio === esp.id);
      const uso = p.usos.filter((u) => u.espacio === esp.id && u.que)[0];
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
          clase: p.clase,
          titulo: p.titulo,
          detalle: p.institucion_nombre,
          que: uso ? uso.que : "",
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
      const ocs = A.ocurrenciasDeActividad(a, desde, hasta).filter((o) => o.espacio === esp.id);
      const uso = a.usos.filter((u) => u.espacio === esp.id && u.que)[0];
      for (let k = 0; k < ocs.length; k++) {
        items.push({
          tipo: "actividad", id: a.id, pedido: a.pedido, que: uso ? uso.que : "", espacio: esp.id, fecha: ocs[k].fecha,
          desde: A.hhmm(ocs[k].ini), hasta: A.hhmm(ocs[k].fin), titulo: a.nombre,
          detalle: [nombreInstitucion(app, a.institucion), a.responsable_nombre].filter((x) => x).join(" · "), estado: a.area,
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
  ROLES_CARGA,
  ROLES_DIRECCION,
  ROLES_LECTURA,
  NOMBRE_ESTADO,
  PASOS,
  CONFIRMADOS,
  codigoCorto,
  claseDe,
  comoSeDice,
  necesidadesValidas,
  nombreInstitucion,
  revisarEspacios,
  estadoPorFecha,
  itemsLimpios,
  listaDe,
  objetosDe,
  espaciosDe,
  espaciosPedidos,
  cualesSePisan,
  nombreDe,
  nombreNecesidad,
  lugarDe,
  antecedentes,
  rolDe,
  relanzar,
  rolTiene,
  texto,
  claveDeNombre,
  config,
  pedidoPlano,
  actividadPlana,
  disponibilidad,
  disponibilidadCruda: ocupacionDelEspacio,
  limpiarEntrada,
  crearPedido,
  antesDeGuardar,
  crearTareas,
  moverTareas,
  soltarTareas,
  seguimiento,
  agenda,
};
