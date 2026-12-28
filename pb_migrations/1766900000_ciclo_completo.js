/// <reference path="../pb_data/types.d.ts" />

/**
 * Segunda etapa: el ciclo completo de un préstamo.
 *
 *  - Los estados pasan a ser: pendiente → en evaluación → aprobado → en proceso
 *    → finalizado → completado (o inviable). «En proceso» y «finalizado» los pone
 *    el sistema según la fecha del evento; «completado» lo marca una persona.
 *  - El comodato y la contraprestación se resuelven DESPUÉS de aprobar.
 *  - Lo que se puede ofrecer (sillas, sonido…) deja de ser una lista fija: la
 *    edita la dirección en Configuración.
 *  - Necesidades de cada sede (de ahí salen las contraprestaciones), registro
 *    de lo recibido y correos que manda la plataforma.
 *  - Rol nuevo: mesa de entrada (carga pedidos, no ve contraprestaciones).
 *
 * No se borra ningún dato: los pedidos «viables» pasan a «aprobado» y los
 * «cancelados» a «inviable», con la marca de que se bajó la institución.
 */

const GESTION =
  "(@request.auth.rol = 'admin' || @request.auth.rol = 'director' || @request.auth.rol = 'equipo')";
const DIRECCION = "(@request.auth.rol = 'admin' || @request.auth.rol = 'director')";
const LECTURA =
  "(@request.auth.rol = 'admin' || @request.auth.rol = 'director' || @request.auth.rol = 'equipo'" +
  " || @request.auth.rol = 'autoridad' || @request.auth.rol = 'integracion')";
const MESA = "@request.auth.rol = 'mesa'";
const FECHA = "^\\d{4}-\\d{2}-\\d{2}$";

const NECESIDADES_INICIALES = [
  { clave: "sillas", nombre: "Sillas", activa: true },
  { clave: "mesas", nombre: "Mesas", activa: true },
  { clave: "sonido", nombre: "Sonido", activa: true },
  { clave: "escenario", nombre: "Escenario", activa: true },
  { clave: "tablero", nombre: "Tablero de puntuación", activa: true },
  { clave: "electricidad", nombre: "Electricidad y enchufes", activa: true },
  { clave: "pantalla", nombre: "Pantalla o proyector", activa: true },
  { clave: "iluminacion", nombre: "Iluminación", activa: true },
  { clave: "vestuarios", nombre: "Vestuarios", activa: true },
  { clave: "banos", nombre: "Baños habilitados", activa: true },
  { clave: "limpieza", nombre: "Limpieza", activa: true },
  { clave: "seguridad", nombre: "Seguridad", activa: true },
  { clave: "otro", nombre: "Otros pedidos", activa: true },
];

const CONDICIONES = [
  "Mandar el pedido no reserva el espacio. Queda confirmado recién cuando está aprobado y firmado el comodato.",
  "El espacio se devuelve en las mismas condiciones en que se recibió. Los daños los repara quien organiza.",
  "Todo evento necesita un seguro de espectadores a cargo de quien organiza, presentado antes de la fecha.",
  "Las actividades de riesgo (acrobacia aérea, trabajo en altura, vehículos y similares) necesitan además un seguro propio.",
  "No se permiten bengalas, pirotecnia ni ningún elemento con fuego.",
  "El préstamo queda sujeto a una contraprestación que se acuerda al firmar el comodato.",
  "No se puede superar la capacidad del espacio ni usar sectores que no se hayan pedido.",
].join("\n");

const COMODATO = [
  "CONTRATO DE COMODATO DE USO DE ESPACIO",
  "",
  "Entre {organismo}, en adelante «la Secretaría», y {institucion}, representada por {responsable}, documento N° ____________________, teléfono {telefono}, en adelante «la Institución», se acuerda lo siguiente:",
  "",
  "PRIMERA. La Secretaría presta a la Institución, sin cargo de alquiler, el uso de {espacio}, en {sede}, para realizar «{evento}», {cuando}. {armado}",
  "",
  "SEGUNDA. La Institución usa el espacio solo para la actividad indicada y no puede cederlo a otros. La cantidad de personas informada es de {personas} y no puede superar la capacidad del lugar.",
  "",
  "TERCERA. La Institución recibe el espacio en buen estado y lo devuelve en las mismas condiciones, limpio y en el horario acordado. Los daños que se produzcan durante el uso los repara la Institución.",
  "",
  "CUARTA. La Institución contrata a su cargo el seguro de espectadores y los demás seguros que correspondan a la actividad, y los presenta antes del evento.",
  "",
  "QUINTA. No se permiten bengalas, pirotecnia ni ningún elemento con fuego.",
  "",
  "SEXTA. El préstamo queda sujeto a contraprestación.",
  "{inventariables}",
  "",
  "En San Fernando del Valle de Catamarca, a los ______ días del mes de ____________________ de {anio}, se firman dos ejemplares de un mismo tenor.",
].join("\n");

const fechas = () => [
  { name: "created", type: "autodate", onCreate: true, onUpdate: false },
  { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
];

/** Agrega un campo si todavía no está. */
function sumar(col, campo) {
  try {
    if (col.fields.getByName(campo.name)) return;
  } catch (_) {
    /* no estaba */
  }
  const tipos = {
    text: TextField, number: NumberField, bool: BoolField, json: JSONField, select: SelectField, file: FileField,
  };
  const datos = {};
  for (const k in campo) if (k !== "type") datos[k] = campo[k];
  col.fields.add(new tipos[campo.type](datos));
}

function existe(app, nombre) {
  try {
    app.findCollectionByNameOrId(nombre);
    return true;
  } catch (_) {
    return false;
  }
}

migrate(
  (app) => {
    /* ───────── Personas: mesa de entrada ───────── */
    const usuarios = app.findCollectionByNameOrId("usuarios");
    usuarios.fields.getByName("rol").values = [
      "admin", "director", "equipo", "mesa", "responsable", "autoridad", "integracion",
    ];
    app.save(usuarios);

    /* ───────── Sedes: a quién se le manda el resumen de la semana ───────── */
    const sedes = app.findCollectionByNameOrId("esp_sedes");
    sumar(sedes, { type: "text", name: "encargado_nombre", max: 120 });
    sumar(sedes, { type: "text", name: "encargado_telefono", max: 40 });
    sumar(sedes, { type: "text", name: "encargado_email", max: 150 });
    app.save(sedes);

    /* ───────── Actividades fijas: más áreas ───────── */
    const actividades = app.findCollectionByNameOrId("esp_actividades");
    actividades.fields.getByName("area").values = [
      "deporte_social", "deporte_adaptado", "taller", "escuela_deportiva", "instituto", "entrenamiento", "otro",
    ];
    app.save(actividades);

    /* ───────── Pedidos ───────── */
    let pedidos = app.findCollectionByNameOrId("esp_pedidos");
    const anteriores = app.findRecordsByFilter("esp_pedidos", "id != ''", "", 100000, 0).map((r) => ({
      id: r.id, necesidades: r.getStringSlice("necesidades"), estado: r.getString("estado"),
    }));

    // La lista de lo que piden pasa a texto libre controlado por la configuración.
    if (pedidos.fields.getByName("necesidades").type() !== "json") {
      pedidos.fields.removeByName("necesidades");
      app.save(pedidos);
      pedidos = app.findCollectionByNameOrId("esp_pedidos");
      pedidos.fields.add(new JSONField({ name: "necesidades", maxSize: 5000 }));
    }
    pedidos.fields.getByName("estado").values = [
      "pendiente", "evaluacion", "viable", "aprobado", "en_proceso", "finalizado", "completado", "inviable", "cancelado",
    ];
    sumar(pedidos, { type: "number", name: "valor_entrada", min: 0 });
    sumar(pedidos, { type: "bool", name: "riesgo" });
    sumar(pedidos, { type: "text", name: "requisitos_previos", max: 500 });
    sumar(pedidos, { type: "bool", name: "acepta_condiciones" });
    sumar(pedidos, {
      type: "file", name: "nota", maxSelect: 5, maxSize: 12582912, protected: true,
      mimeTypes: ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"],
    });
    sumar(pedidos, { type: "bool", name: "se_bajo" });
    sumar(pedidos, { type: "json", name: "contra_items", maxSize: 50000 });
    sumar(pedidos, { type: "text", name: "seguro_vence", pattern: FECHA });
    sumar(pedidos, { type: "bool", name: "seguro_presentado" });
    sumar(pedidos, { type: "text", name: "seguro_presentado_en", pattern: FECHA });
    sumar(pedidos, { type: "text", name: "seguro_detalle", max: 300 });
    sumar(pedidos, { type: "select", name: "devolucion", maxSelect: 1, values: ["bien", "con_danos"] });
    sumar(pedidos, { type: "text", name: "devolucion_en", pattern: FECHA });
    sumar(pedidos, { type: "text", name: "devolucion_detalle", max: 1000 });
    sumar(pedidos, { type: "text", name: "devolucion_por", max: 150 });
    sumar(pedidos, { type: "bool", name: "danos_resueltos" });

    const VISIBLE = "(estado = 'aprobado' || estado = 'en_proceso' || estado = 'finalizado' || estado = 'completado')";
    const VE_RESPONSABLE =
      "(@request.auth.rol = 'responsable' && " + VISIBLE + " && espacio.responsables.id ?= @request.auth.id)";
    pedidos.listRule = LECTURA + " || " + MESA + " || " + VE_RESPONSABLE;
    pedidos.viewRule = LECTURA + " || " + MESA + " || " + VE_RESPONSABLE;
    app.save(pedidos);

    for (let i = 0; i < anteriores.length; i++) {
      const a = anteriores[i];
      const r = app.findRecordById("esp_pedidos", a.id);
      r.set("necesidades", a.necesidades);
      if (a.estado === "viable") r.set("estado", "aprobado");
      if (a.estado === "cancelado") {
        r.set("estado", "inviable");
        r.set("se_bajo", true);
      }
      app.saveNoValidate(r);
    }
    pedidos = app.findCollectionByNameOrId("esp_pedidos");
    pedidos.fields.getByName("estado").values = [
      "pendiente", "evaluacion", "aprobado", "en_proceso", "finalizado", "completado", "inviable",
    ];
    app.save(pedidos);

    /* ───────── La mesa de entrada busca instituciones ya cargadas ───────── */
    const instituciones = app.findCollectionByNameOrId("esp_instituciones");
    instituciones.listRule = LECTURA + " || " + MESA;
    instituciones.viewRule = LECTURA + " || " + MESA;
    app.save(instituciones);

    /* ───────── Necesidades de cada sede ───────── */
    if (!existe(app, "esp_necesidades")) {
      // El responsable ve y carga solo las de sus sedes; lo controla además
      // 10_reglas.pb.js (la regla no puede mirar la sede elegida al crear).
      const SUYA =
        "(@request.auth.rol = 'responsable' && sede.esp_espacios_via_sede.responsables.id ?= @request.auth.id)";
      app.save(
        new Collection({
          type: "base",
          name: "esp_necesidades",
          listRule: LECTURA + " || " + SUYA,
          viewRule: LECTURA + " || " + SUYA,
          createRule: GESTION + " || @request.auth.rol = 'responsable'",
          updateRule: GESTION + " || " + SUYA,
          deleteRule: GESTION,
          fields: [
            // Sin sede: es para el depósito central.
            { name: "sede", type: "relation", maxSelect: 1, collectionId: sedes.id, cascadeDelete: false },
            { name: "nombre", type: "text", required: true, min: 2, max: 150, presentable: true },
            // variable = hace falta ya; fija = se consume siempre.
            { name: "clase", type: "select", required: true, maxSelect: 1, values: ["variable", "fija"] },
            { name: "prioridad", type: "select", maxSelect: 1, values: ["alta", "media", "baja"] },
            { name: "cantidad", type: "number", onlyInt: true, min: 0 },
            { name: "valor", type: "number", min: 0 },
            { name: "inventariable", type: "bool" },
            { name: "codigo_inventario", type: "text", max: 60 },
            { name: "detalle", type: "text", max: 500 },
            { name: "recibido", type: "number", onlyInt: true, min: 0 },
            { name: "cubierta", type: "bool" },
            { name: "cubierta_en", type: "text", pattern: FECHA },
            ...fechas(),
          ],
          indexes: ["CREATE INDEX idx_necesidades_sede ON esp_necesidades (sede)"],
        })
      );
    }

    /* ───────── Lo que ya trajeron (lo escribe solo el servidor) ───────── */
    if (!existe(app, "esp_recibidos")) {
      app.save(
        new Collection({
          type: "base",
          name: "esp_recibidos",
          listRule: LECTURA,
          viewRule: LECTURA,
          createRule: null,
          updateRule: null,
          deleteRule: null,
          fields: [
            { name: "pedido", type: "relation", maxSelect: 1, collectionId: pedidos.id, cascadeDelete: true },
            { name: "necesidad", type: "text", max: 40 },
            { name: "sede", type: "relation", maxSelect: 1, collectionId: sedes.id, cascadeDelete: false },
            { name: "nombre", type: "text", required: true, max: 150, presentable: true },
            { name: "cantidad", type: "number", onlyInt: true, min: 0 },
            { name: "valor", type: "number", min: 0 },
            { name: "inventariable", type: "bool" },
            { name: "codigo_inventario", type: "text", max: 60 },
            { name: "fecha", type: "text", pattern: FECHA },
            { name: "de_quien", type: "text", max: 150 },
            ...fechas(),
          ],
          indexes: ["CREATE INDEX idx_recibidos_pedido ON esp_recibidos (pedido)"],
        })
      );
    }

    /* ───────── Correos que manda la plataforma ───────── */
    if (!existe(app, "esp_correos")) {
      app.save(
        new Collection({
          type: "base",
          name: "esp_correos",
          listRule: LECTURA,
          viewRule: LECTURA,
          createRule: null,
          updateRule: null,
          deleteRule: null,
          fields: [
            { name: "pedido", type: "relation", maxSelect: 1, collectionId: pedidos.id, cascadeDelete: true },
            { name: "tipo", type: "text", max: 40 },
            { name: "para", type: "text", max: 500 },
            { name: "asunto", type: "text", max: 300 },
            { name: "texto", type: "text", max: 20000 },
            { name: "estado", type: "select", required: true, maxSelect: 1, values: ["en_cola", "enviado", "fallo"] },
            { name: "intentos", type: "number", onlyInt: true, min: 0 },
            { name: "error", type: "text", max: 500 },
            { name: "enviado_en", type: "date" },
            ...fechas(),
          ],
          indexes: [
            "CREATE INDEX idx_correos_estado ON esp_correos (estado)",
            "CREATE INDEX idx_correos_pedido ON esp_correos (pedido)",
          ],
        })
      );
    }

    /* ───────── Configuración ───────── */
    const config = app.findCollectionByNameOrId("esp_config");
    sumar(config, { type: "json", name: "necesidades", maxSize: 20000 });
    sumar(config, { type: "text", name: "condiciones", max: 6000 });
    sumar(config, { type: "text", name: "comodato_texto", max: 20000 });
    sumar(config, { type: "bool", name: "comodato_revisado" });
    sumar(config, { type: "bool", name: "comodato_inventariables" });
    sumar(config, { type: "number", name: "dias_aviso", onlyInt: true, min: 0, max: 60 });
    sumar(config, { type: "number", name: "dias_seguro_antes", onlyInt: true, min: 0, max: 60 });
    sumar(config, { type: "number", name: "porcentaje_contra", onlyInt: true, min: 0, max: 100 });
    sumar(config, { type: "text", name: "correo_avisos", max: 500 });
    sumar(config, { type: "bool", name: "resumen_semanal" });
    app.save(config);
    const cfg = app.findFirstRecordByFilter("esp_config", "id != ''");
    cfg.set("necesidades", NECESIDADES_INICIALES);
    cfg.set("condiciones", CONDICIONES);
    cfg.set("comodato_texto", COMODATO);
    cfg.set("dias_aviso", 5);
    cfg.set("dias_seguro_antes", 3);
    cfg.set("porcentaje_contra", 50);
    cfg.set("resumen_semanal", true);
    if (cfg.getInt("dias_entrega_antes") === 2) cfg.set("dias_entrega_antes", 3);
    // Feriados nacionales de 2027 fijados por la Ley 27.399 (y los trasladables
    // según su regla). Los provinciales, los puentes y el 20 de noviembre se
    // agregan desde Configuración cuando se confirmen.
    let feriados = [];
    try {
      feriados = JSON.parse(toString(cfg.get("feriados")) || "[]") || [];
    } catch (_) {
      feriados = [];
    }
    if (!feriados.length) {
      cfg.set("feriados", [
        "2027-01-01", "2027-02-08", "2027-02-09", "2027-03-24", "2027-03-26", "2027-04-02", "2027-05-01", "2027-05-25",
        "2027-06-20", "2027-06-21", "2027-07-09", "2027-08-16", "2027-10-11", "2027-12-08", "2027-12-25",
      ]);
    }
    app.saveNoValidate(cfg);
  },
  () => {
    // Volver atrás se hace restaurando la copia de seguridad previa.
  }
);
