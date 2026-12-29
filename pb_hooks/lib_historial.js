/// <reference path="../pb_data/types.d.ts" />

/**
 * Historial de cambios (lo usa 30_historial.pb.js y las rutas de pedidos).
 *
 * Cada línea dice quién, qué hizo, en qué sección, sobre qué registro y, si
 * tiene que ver con un pedido, cuál. En los cambios queda el detalle campo por
 * campo (antes → después). Nunca se anotan contraseñas.
 *
 * Si anotar falla, el cambio igual
 * se hace. El historial nunca traba el trabajo.
 */

const OCULTOS = {
  id: 1, password: 1, tokenKey: 1, created: 1, updated: 1,
  emailVisibility: 1, verified: 1, debe_cambiar_clave: 1, clave: 1, codigo: 1,
  estado_desde: 1,
};
const MAX_TEXTO = 300;
const MAX_CAMPOS = 60;

const SECCION = {
  esp_sedes: "Sedes", esp_espacios: "Espacios", esp_actividades: "Actividades fijas",
  esp_bloqueos: "Bloqueos", esp_instituciones: "Instituciones", esp_pedidos: "Pedidos",
  esp_tareas: "Tareas", esp_necesidades: "Necesidades", esp_config: "Configuración", usuarios: "Usuarios",
};

const ESTADOS = {
  pendiente: "Pendiente", evaluacion: "En evaluación", aprobado: "Aprobado", en_proceso: "En proceso",
  finalizado: "Finalizado", completado: "Completado", inviable: "Inviable",
};

function codigoDe(r) {
  return require(`${__hooks}/lib_pedidos.js`).codigoCorto(r.getInt("numero"));
}

function recortar(v) {
  if (v === null || v === undefined) return "";
  let t = typeof v === "string" ? v : JSON.stringify(v);
  if (t === undefined || t === null) t = "";
  return t.length > MAX_TEXTO ? t.slice(0, MAX_TEXTO) + "…" : t;
}

function leerJson(r, nombre) {
  try {
    const crudo = toString(r.get(nombre));
    if (!crudo) return null;
    return JSON.parse(crudo);
  } catch (_) {
    return null;
  }
}

function nombreDe(app, coleccionId, id) {
  if (!id) return "";
  try {
    const d = app.findRecordById(coleccionId, id);
    const c = d.collection().name;
    if (c === "esp_pedidos") return codigoDe(d);
    return d.getString("nombre") || d.getString("titulo") || id;
  } catch (_) {
    return id;
  }
}

/** Las fechas y los usos de un evento, como los lee una persona. */
function enPalabras(app, nombre, v) {
  if (!Array.isArray(v)) return v;
  const M = require(`${__hooks}/lib_mensajes.js`);
  if (nombre === "fechas") return v.map((x) => `${M.dia(x.fecha)} de ${x.hora_inicio} a ${x.hora_fin}`).join(", ");
  if (nombre === "sin_fechas") return v.map(M.dia).join(", ");
  if (nombre === "horarios") return v.map((x) => `${M.diasEnPalabras([x.dia])} de ${x.hora_inicio} a ${x.hora_fin}`).join(", ");
  if (nombre === "recesos") return v.map((x) => (x.desde === x.hasta ? M.dia(x.desde) : `${M.dia(x.desde)} al ${M.dia(x.hasta)}`)).join(", ");
  if (nombre === "dias_semana") return M.diasEnPalabras(v);
  if (nombre === "usos") {
    const nombres = {};
    for (let i = 0; i < v.length; i++) nombres[v[i].espacio] = nombreDe(app, "esp_espacios", v[i].espacio);
    return M.detalleEspacios({ usos: v }, nombres).join("; ");
  }
  return v;
}

function valor(app, r, campo) {
  const n = campo.name;
  const t = campo.type();
  if (t === "json") return enPalabras(app, n, leerJson(r, n));
  if (t === "bool") return r.getBool(n) ? "Sí" : "No";
  if (t === "relation") {
    const ids = r.getStringSlice(n);
    return ids.map((id) => nombreDe(app, campo.collectionId, id)).join(", ");
  }
  if (t === "select") {
    const v = r.getStringSlice(n);
    if (n === "estado" && v.length === 1) return ESTADOS[v[0]] || v[0];
    return v.join(", ");
  }
  return r.getString(n);
}

function iguales(a, b) {
  return JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);
}

function diferencias(app, r) {
  const antes = r.original();
  const cambios = {};
  let n = 0;
  for (const campo of r.collection().fields) {
    const nombre = campo.name;
    if (OCULTOS[nombre] || campo.hidden) continue;
    // Es el primero de `espacios`: no se anota dos veces.
    if (nombre === "espacio" && (r.collection().name === "esp_pedidos" || r.collection().name === "esp_actividades")) continue;
    const a = valor(app, antes, campo);
    const d = valor(app, r, campo);
    if (iguales(a, d)) continue;
    if (n >= MAX_CAMPOS) break;
    cambios[nombre] = { antes: recortar(a), despues: recortar(d) };
    n++;
  }
  return cambios;
}

function autor(auth) {
  if (!auth) return { id: "", nombre: "Formulario público" };
  try {
    if (auth.collection().name !== "usuarios") return { id: "", nombre: "Soporte (panel técnico)" };
  } catch (_) {
    return { id: "", nombre: "Sistema" };
  }
  return { id: auth.id, nombre: auth.getString("nombre") };
}

function pedidoDe(r) {
  const c = r.collection().name;
  if (c === "esp_pedidos") return r.id;
  if (c === "esp_tareas") return r.getString("pedido");
  return "";
}

function resumen(app, accion, r, cambios, cuerpo) {
  const c = r.collection().name;
  const tres = (v) => v[{ crear: 0, editar: 1, borrar: 2 }[accion]] || "";
  const nom = r.getString("nombre") || r.getString("titulo");
  switch (c) {
    case "esp_pedidos": {
      const num = codigoDe(r);
      const q = require(`${__hooks}/lib_pedidos.js`).comoSeDice(r.getString("clase"));
      if (accion === "estado") return `Pasó ${q.el} ${num} a «${ESTADOS[r.getString("estado")] || r.getString("estado")}»`;
      if (accion === "editar" && cambios && cambios.avisado && r.getBool("avisado"))
        return r.getString("estado") === "inviable" ? `Marcó que llamó por ${q.el} ${num}` : `Marcó que avisó a la institución ${q.del} ${num}`;
      if (accion === "editar" && cambios) {
        const hizo = [];
        if (cambios.convenio_firmado && r.getBool("convenio_firmado")) hizo.push("comodato firmado");
        if (cambios.seguro_presentado && r.getBool("seguro_presentado")) hizo.push("seguro presentado");
        if (cambios.contra_entregada && r.getBool("contra_entregada")) hizo.push("contraprestación recibida");
        if (cambios.devolucion && r.getString("devolucion")) hizo.push(r.getString("devolucion") === "bien" ? "espacio devuelto en condiciones" : "espacio devuelto con daños");
        if (hizo.length) return `${r.getString("clase") === "actividad" ? "Actividad" : "Evento"} ${num}: ${hizo.join(", ")}`;
      }
      return tres([`Cargó ${q.el} ${num} (${nom})`, `Editó ${q.el} ${num}`, `Borró ${q.el} ${num} (${nom})`]);
    }
    case "esp_tareas":
      if (accion === "editar" && r.getString("estado") === "hecha" && cambios && cambios.estado) return `Terminó la tarea «${nom}»`;
      return tres([`Creó la tarea «${nom}»`, `Editó la tarea «${nom}»`, `Borró la tarea «${nom}»`]);
    case "esp_sedes":
      return tres([`Dio de alta la sede ${nom}`, `Editó la sede ${nom}`, `Borró la sede ${nom}`]);
    case "esp_espacios":
      return tres([`Dio de alta el espacio ${nom}`, `Editó el espacio ${nom}`, `Borró el espacio ${nom}`]);
    case "esp_actividades":
      return tres([`Cargó la actividad fija ${nom}`, `Editó la actividad fija ${nom}`, `Borró la actividad fija ${nom}`]);
    case "esp_bloqueos":
      return tres([`Bloqueó fechas: ${nom}`, `Editó el bloqueo ${nom}`, `Quitó el bloqueo ${nom}`]);
    case "esp_instituciones":
      return tres([`Dio de alta la institución ${nom}`, `Editó la institución ${nom}`, `Borró la institución ${nom}`]);
    case "esp_necesidades":
      if (accion === "editar" && cambios && cambios.cubierta && r.getBool("cubierta")) return `Dio por cubierta la necesidad «${nom}»`;
      return tres([`Cargó la necesidad «${nom}»`, `Editó la necesidad «${nom}»`, `Borró la necesidad «${nom}»`]);
    case "esp_config":
      return "Cambió la configuración";
    case "usuarios":
      if (accion === "editar" && cuerpo && cuerpo.password) return `Cambió la contraseña de ${nom}`;
      return tres([`Creó el usuario de ${nom}`, `Editó el usuario de ${nom}`, `Borró el usuario de ${nom}`]);
  }
  return tres(["Creó un registro", "Editó un registro", "Borró un registro"]);
}

function guardar(app, datos) {
  const linea = new Record(app.findCollectionByNameOrId("esp_historial"));
  for (const k in datos) {
    if (datos[k] === null || datos[k] === undefined || datos[k] === "") continue;
    linea.set(k, datos[k]);
  }
  app.save(linea);
}

/** Arma la línea sin guardarla (para borrados: después ya no se puede leer). */
function preparar(app, auth, accion, r, cambios, cuerpo) {
  const quien = autor(auth);
  let detalle = cambios;
  if (r.collection().name === "usuarios" && cuerpo && cuerpo.password) {
    detalle = detalle || {};
    detalle["contraseña"] = { antes: "", despues: "(se cambió)" };
  }
  if (detalle && !Object.keys(detalle).length) detalle = null;
  let acc = accion;
  if (accion === "editar" && r.collection().name === "esp_pedidos" && cambios && cambios.estado) acc = "estado";
  return {
    quien: quien.id,
    quien_nombre: quien.nombre,
    accion: acc,
    seccion: SECCION[r.collection().name] || r.collection().name,
    registro: r.id,
    pedido: accion === "borrar" && r.collection().name === "esp_pedidos" ? "" : pedidoDe(r),
    resumen: resumen(app, acc, r, cambios, cuerpo),
    cambios: detalle,
  };
}

function anotar(app, auth, accion, r, cambios, cuerpo) {
  guardar(app, preparar(app, auth, accion, r, cambios, cuerpo));
}

function anotarIngreso(app, r) {
  guardar(app, {
    quien: r.id,
    quien_nombre: r.getString("nombre"),
    accion: "ingreso",
    seccion: "Usuarios",
    registro: r.id,
    resumen: "Entró al sistema",
  });
}

module.exports = { diferencias, preparar, guardar, anotar, anotarIngreso, SECCION };
