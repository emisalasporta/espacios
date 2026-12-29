/// <reference path="../pb_data/types.d.ts" />

/**
 * Reglas que se cumplen en el servidor, se haga el cambio desde donde se haga.
 * Corre ANTES que el historial (por eso el número en el nombre del archivo):
 * así el historial anota lo que de verdad queda guardado.
 */

/* ───────── Usuarios ───────── */

onRecordCreateRequest((e) => {
  const cuerpo = e.requestInfo().body || {};
  // La contraseña la pone otro: la persona elige la suya al entrar.
  e.record.set("debe_cambiar_clave", true);
  if (cuerpo.activo === undefined) e.record.set("activo", true);
  e.record.set("verified", true);
  e.record.set("email", String(e.record.getString("email")).trim().toLowerCase());
  e.next();
}, "usuarios");

onRecordUpdateRequest((e) => {
  const cuerpo = e.requestInfo().body || {};
  const r = e.record;
  const antes = r.original();
  const quien = e.auth;
  if (cuerpo.password) {
    let propia = false;
    try {
      propia = !!quien && quien.collection().name === "usuarios" && quien.id === r.id;
    } catch (_) {
      propia = false;
    }
    r.set("debe_cambiar_clave", !propia);
  }
  if (cuerpo.email !== undefined) r.set("email", String(r.getString("email")).trim().toLowerCase());

  // Nunca quedarse sin un administrador activo.
  const eraAdmin = antes.getString("rol") === "admin" && antes.getBool("activo");
  const sigueAdmin = r.getString("rol") === "admin" && r.getBool("activo");
  if (eraAdmin && !sigueAdmin) {
    const otros = e.app.findRecordsByFilter(
      "usuarios", "rol = 'admin' && activo = true && id != {:id}", "", 1, 0, { id: r.id });
    if (!otros.length) throw new BadRequestError("Tiene que quedar al menos un administrador activo.");
  }
  e.next();
}, "usuarios");

onRecordDeleteRequest((e) => {
  const r = e.record;
  if (e.auth && e.auth.id === r.id) throw new BadRequestError("No podés borrar tu propio usuario.");
  if (r.getString("rol") === "admin") {
    const otros = e.app.findRecordsByFilter(
      "usuarios", "rol = 'admin' && activo = true && id != {:id}", "", 1, 0, { id: r.id });
    if (!otros.length) throw new BadRequestError("Tiene que quedar al menos un administrador activo.");
  }
  e.next();
}, "usuarios");

/* ───────── Sedes, espacios, instituciones: no borrar lo que está en uso ───────── */

onRecordDeleteRequest((e) => {
  const hay = e.app.findRecordsByFilter("esp_espacios", "sede = {:id}", "", 1, 0, { id: e.record.id });
  if (hay.length) throw new BadRequestError("La sede tiene espacios cargados. Desactivala en vez de borrarla.");
  const nec = e.app.findRecordsByFilter("esp_necesidades", "sede = {:id}", "", 1, 0, { id: e.record.id });
  if (nec.length) throw new BadRequestError("La sede tiene necesidades cargadas. Desactivala en vez de borrarla.");
  e.next();
}, "esp_sedes");

onRecordDeleteRequest((e) => {
  const hay = e.app.findRecordsByFilter("esp_pedidos", "espacios.id ?= {:id}", "", 1, 0, { id: e.record.id });
  if (hay.length) throw new BadRequestError("El espacio tiene eventos cargados. Desactivalo en vez de borrarlo.");
  require(`${__hooks}/lib_actividades.js`).soltarEspacio(e.app, e.record.id);
  e.next();
}, "esp_espacios");

onRecordCreateRequest((e) => {
  const P = require(`${__hooks}/lib_pedidos.js`);
  const clave = P.claveDeNombre(e.record.getString("nombre"));
  if (!clave) throw new BadRequestError("Falta el nombre de la institución.");
  const hay = e.app.findRecordsByFilter("esp_instituciones", "clave = {:c}", "", 1, 0, { c: clave });
  if (hay.length) throw new BadRequestError("Ya existe una institución con ese nombre.");
  e.record.set("clave", clave);
  e.next();
}, "esp_instituciones");

onRecordUpdateRequest((e) => {
  const P = require(`${__hooks}/lib_pedidos.js`);
  const clave = P.claveDeNombre(e.record.getString("nombre"));
  if (!clave) throw new BadRequestError("Falta el nombre de la institución.");
  const hay = e.app.findRecordsByFilter(
    "esp_instituciones", "clave = {:c} && id != {:id}", "", 1, 0, { c: clave, id: e.record.id });
  if (hay.length) throw new BadRequestError("Ya existe otra institución con ese nombre.");
  e.record.set("clave", clave);
  e.next();
  // El nombre guardado en los pedidos acompaña el cambio.
  if (e.record.original().getString("nombre") !== e.record.getString("nombre")) {
    try {
      const peds = e.app.findRecordsByFilter("esp_pedidos", "institucion = {:id}", "", 5000, 0, { id: e.record.id });
      for (let i = 0; i < peds.length; i++) {
        peds[i].set("institucion_nombre", e.record.getString("nombre"));
        e.app.saveNoValidate(peds[i]);
      }
    } catch (err) {
      console.log("[reglas] no se pudo actualizar el nombre en los pedidos — " + err);
    }
  }
}, "esp_instituciones");

onRecordDeleteRequest((e) => {
  const hay = e.app.findRecordsByFilter("esp_pedidos", "institucion = {:id}", "", 1, 0, { id: e.record.id });
  if (hay.length) throw new BadRequestError("La institución tiene eventos cargados: no se puede borrar.");
  e.next();
}, "esp_instituciones");

/* ───────── Actividades fijas y bloqueos: horarios coherentes ───────── */

onRecordCreateRequest((e) => {
  const R = require(`${__hooks}/lib_reglas.js`);
  const F = require(`${__hooks}/lib_actividades.js`);
  e.record.set("pedido", "");
  F.revisar(e.app, e.record, true);
  R.actividadDelResponsable(e.app, e.auth, e.record);
  e.next();
}, "esp_actividades");
onRecordUpdateRequest((e) => {
  const R = require(`${__hooks}/lib_reglas.js`);
  const F = require(`${__hooks}/lib_actividades.js`);
  F.soloDesdeElPedido(e.app, e.record);
  e.record.set("pedido", "");
  F.revisar(e.app, e.record, false);
  R.actividadDelResponsable(e.app, e.auth, e.record);
  e.next();
}, "esp_actividades");
onRecordDeleteRequest((e) => {
  require(`${__hooks}/lib_actividades.js`).soloDesdeElPedido(e.app, e.record);
  e.next();
}, "esp_actividades");

/**
 * Una actividad que pidió una institución aparece sola en Actividades fijas al
 * aprobarse. Va en la misma operación que el cambio del pedido: o se guardan
 * los dos o ninguno.
 */
onRecordUpdate((e) => {
  e.next();
  require(`${__hooks}/lib_actividades.js`).acompanar(e.app, e.record);
}, "esp_pedidos");

onRecordCreateRequest((e) => {
  require(`${__hooks}/lib_reglas.js`).bloqueo(e.record);
  if (e.auth) {
    try {
      if (e.auth.collection().name === "usuarios") e.record.set("creado_por", e.auth.id);
    } catch (_) {}
  }
  e.next();
}, "esp_bloqueos");
onRecordUpdateRequest((e) => {
  require(`${__hooks}/lib_reglas.js`).bloqueo(e.record);
  e.record.set("creado_por", e.record.original().getString("creado_por"));
  e.next();
}, "esp_bloqueos");

/* ───────── Configuración ───────── */

onRecordUpdateRequest((e) => {
  require(`${__hooks}/lib_reglas.js`).config(e.app, e.record);
  e.next();
}, "esp_config");

/* ───────── Pedidos ───────── */

onRecordUpdateRequest((e) => {
  const P = require(`${__hooks}/lib_pedidos.js`);
  let info = null;
  try {
    info = P.antesDeGuardar(e.app, e.record, e.auth, e.requestInfo().body || {});
  } catch (err) {
    P.relanzar(err);
  }
  e.next();
  if (!info) return;
  if (info.cambioEstado && info.a === "aprobado") {
    try {
      P.crearTareas(e.app, e.record);
    } catch (err) {
      console.log("[pedidos] no se pudieron crear las tareas — " + err);
    }
  }
  if (info.movido || (info.cambioEstado && info.a === "inviable")) {
    try {
      if (info.movido) P.moverTareas(e.app, e.record, info.diaAntes);
      else P.soltarTareas(e.app, e.record);
    } catch (err) {
      console.log("[pedidos] no se pudieron acomodar las tareas — " + err);
    }
  }
  if (info.entrego) {
    try {
      require(`${__hooks}/lib_ciclo.js`).recibir(e.app, e.record);
    } catch (err) {
      console.log("[ciclo] no se pudo anotar lo recibido — " + err);
    }
  }
  if (info.movido || (info.cambioEstado && (info.a === "evaluacion" || info.a === "aprobado") && info.de !== "aprobado")) {
    try {
      require(`${__hooks}/lib_correos.js`).avisarInstitucion(e.app, e.record, info.movido);
    } catch (err) {
      console.log("[correo] no se pudo preparar el aviso — " + err);
    }
  }
}, "esp_pedidos");

/** Lo que cada rol no tiene que ver de un pedido, aunque pueda abrirlo. */
onRecordEnrich((e) => {
  e.next();
  const auth = e.requestInfo && e.requestInfo.auth;
  let rol = "";
  try {
    rol = auth && auth.collection().name === "usuarios" ? auth.getString("rol") : "";
  } catch (_) {
    rol = "";
  }
  if (rol !== "mesa" && rol !== "responsable") return;
  const ocultos = {
    esp_pedidos: ["notas_internas", "motivo", "alternativa", "conflicto_motivo", "contra_valor", "contra_exenta_motivo", "contra_exenta_pedida_por"],
    esp_instituciones: ["notas"],
    esp_espacios: ["valor_hora", "notas"],
    esp_sedes: ["notas"],
  }[e.record.collection().name] || [];
  for (let i = 0; i < ocultos.length; i++) e.record.hide(ocultos[i]);
  if (rol === "mesa" && e.record.collection().name === "esp_pedidos")
    e.record.hide("contra_detalle", "contra_items", "contra_exenta", "contra_entregada", "contra_entregada_en", "contra_entrega_vence");
}, "esp_pedidos", "esp_instituciones", "esp_espacios", "esp_sedes");

/* ───────── Necesidades ───────── */

onRecordCreateRequest((e) => {
  require(`${__hooks}/lib_reglas.js`).necesidad(e.app, e.auth, e.record);
  e.next();
}, "esp_necesidades");
onRecordUpdateRequest((e) => {
  require(`${__hooks}/lib_reglas.js`).necesidad(e.app, e.auth, e.record);
  e.next();
}, "esp_necesidades");

/* ───────── Lo recibido: solo se completa el número de inventario ───────── */

onRecordUpdateRequest((e) => {
  const antes = e.record.original();
  const fijos = ["pedido", "necesidad", "sede", "nombre", "cantidad", "valor", "fecha", "de_quien"];
  for (let i = 0; i < fijos.length; i++) e.record.set(fijos[i], antes.get(fijos[i]));
  if (e.record.getString("codigo_inventario")) e.record.set("inventariable", true);
  e.next();
}, "esp_recibidos");

/* ───────── Tareas ───────── */

onRecordCreateRequest((e) => {
  if (!e.record.getString("estado")) e.record.set("estado", "por_hacer");
  e.next();
}, "esp_tareas");
