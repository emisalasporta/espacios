/// <reference path="../pb_data/types.d.ts" />

/**
 * Migración inicial: toda la estructura de la plataforma de espacios.
 *
 * ── Nombres pensados para unirse después ──
 * Todas las collections propias llevan el prefijo `esp_`. Cuando esta
 * plataforma se sume al "anillo único" (una sola base para todas las áreas de
 * la Secretaría, o el Sistema DPRD), sus tablas pueden convivir con las de
 * otras herramientas sin chocar nombres. La única sin prefijo es `usuarios`,
 * porque las personas son las mismas en todas las herramientas: es la tabla
 * que se comparte o se reemplaza por la de la estructura mayor.
 *
 * Las tablas que representan cosas que existen afuera (personas, sedes,
 * espacios, instituciones) traen `id_externo`: el código que esa misma cosa
 * tenga en la estructura mayor. Hoy queda vacío.
 *
 * ── Roles ──
 *   admin        Emiliano. Todo, incluidos los usuarios.
 *   director     Fede y Enrique. Todo lo operativo, configuración, espacios,
 *                reabrir pedidos cerrados y borrar.
 *   equipo       El equipo de préstamos. Evalúa, carga, avisa, controla.
 *   responsable  Responsable de un poli o taller. Ve el calendario y los
 *                pedidos aprobados de SUS espacios y carga sus actividades fijas.
 *   autoridad    Guillermo y otras autoridades. Ve todo, no cambia nada.
 *   integracion  Cuenta de servicio para la estructura mayor. Solo lectura.
 *
 * Los permisos se aplican acá, en el servidor. La pantalla solo esconde lo
 * que de todos modos el servidor no va a dejar hacer.
 */

const GESTION =
  "(@request.auth.rol = 'admin' || @request.auth.rol = 'director' || @request.auth.rol = 'equipo')";
const DIRECCION = "(@request.auth.rol = 'admin' || @request.auth.rol = 'director')";
const LECTURA =
  "(@request.auth.rol = 'admin' || @request.auth.rol = 'director' || @request.auth.rol = 'equipo'" +
  " || @request.auth.rol = 'autoridad' || @request.auth.rol = 'integracion')";
const SESION = "@request.auth.id != ''";

// OJO: en esta versión de PocketBase, comparar una relación múltiple con
// `campo ?= x` no encuentra nada; hay que escribir `campo.id ?= x`. Está
// probado en pruebas/servidor.test.mjs (responsables y bloqueos).

const FECHA = "^\\d{4}-\\d{2}-\\d{2}$";
const HORA = "^([01]\\d|2[0-3]):[0-5]\\d$";

const fechas = () => [
  { name: "created", type: "autodate", onCreate: true, onUpdate: false },
  { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
];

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
    // ───────── usuarios ─────────
    if (!existe(app, "usuarios")) {
      const c = new Collection({
        type: "auth",
        name: "usuarios",
        listRule: SESION,
        viewRule: SESION,
        createRule: "@request.auth.rol = 'admin'",
        // Cada uno puede cambiar su propia contraseña, pero no su rol ni
        // reactivarse. Todo lo demás lo hace el administrador.
        updateRule:
          "@request.auth.rol = 'admin' || (id = @request.auth.id" +
          " && @request.body.rol:isset = false && @request.body.activo:isset = false" +
          " && @request.body.verified:isset = false && @request.body.debe_cambiar_clave:isset = false" +
          " && @request.body.email:isset = false && @request.body.id_externo:isset = false)",
        deleteRule: "@request.auth.rol = 'admin'",
        authRule: "activo = true",
        manageRule: "@request.auth.rol = 'admin'",
        fields: [
          { name: "nombre", type: "text", required: true, min: 2, max: 120, presentable: true },
          {
            name: "rol",
            type: "select",
            required: true,
            maxSelect: 1,
            values: ["admin", "director", "equipo", "responsable", "autoridad", "integracion"],
          },
          { name: "telefono", type: "text", max: 40 },
          { name: "activo", type: "bool" },
          { name: "debe_cambiar_clave", type: "bool" },
          { name: "id_externo", type: "text", max: 120 },
          ...fechas(),
        ],
        indexes: [
          "CREATE INDEX idx_usuarios_rol ON usuarios (rol)",
          "CREATE UNIQUE INDEX idx_usuarios_externo ON usuarios (id_externo) WHERE id_externo != ''",
        ],
      });
      app.save(c);
    }
    const usuarios = app.findCollectionByNameOrId("usuarios");
    // Contraseñas de 10 caracteres como mínimo y sin correo de "nuevo ingreso"
    // (no hay correo saliente). Se ajusta después de crear la tabla porque el
    // campo de la contraseña lo agrega PocketBase al guardarla.
    usuarios.fields.getByName("password").min = 10;
    usuarios.authAlert.enabled = false;
    app.save(usuarios);

    // ───────── sedes (polis, complejos) ─────────
    if (!existe(app, "esp_sedes")) {
      app.save(
        new Collection({
          type: "base",
          name: "esp_sedes",
          listRule: SESION,
          viewRule: SESION,
          createRule: DIRECCION,
          updateRule: DIRECCION,
          deleteRule: DIRECCION,
          fields: [
            { name: "nombre", type: "text", required: true, min: 2, max: 120, presentable: true },
            { name: "direccion", type: "text", max: 200 },
            { name: "telefono", type: "text", max: 40 },
            { name: "notas", type: "text", max: 1000 },
            { name: "activa", type: "bool" },
            { name: "orden", type: "number", onlyInt: true },
            { name: "id_externo", type: "text", max: 120 },
            ...fechas(),
          ],
        })
      );
    }
    const sedes = app.findCollectionByNameOrId("esp_sedes");

    // ───────── espacios ─────────
    if (!existe(app, "esp_espacios")) {
      app.save(
        new Collection({
          type: "base",
          name: "esp_espacios",
          listRule: SESION,
          viewRule: SESION,
          createRule: DIRECCION,
          updateRule: DIRECCION,
          deleteRule: DIRECCION,
          fields: [
            {
              name: "sede",
              type: "relation",
              required: true,
              maxSelect: 1,
              collectionId: sedes.id,
              cascadeDelete: false,
            },
            { name: "nombre", type: "text", required: true, min: 2, max: 120, presentable: true },
            {
              name: "tipo",
              type: "select",
              maxSelect: 1,
              values: ["cancha", "gimnasio", "sum", "pista", "pileta", "playon", "sala", "aire_libre", "otro"],
            },
            { name: "capacidad", type: "number", onlyInt: true, min: 0 },
            {
              name: "caracteristicas",
              type: "select",
              maxSelect: 12,
              values: [
                "techado", "iluminacion", "vestuarios", "banos", "escenario", "sonido",
                "enchufes", "pantalla", "gradas", "estacionamiento", "accesible", "agua",
              ],
            },
            {
              name: "responsables",
              type: "relation",
              maxSelect: 10,
              collectionId: usuarios.id,
              cascadeDelete: false,
            },
            { name: "valor_hora", type: "number", min: 0 },
            { name: "notas", type: "text", max: 1000 },
            { name: "activo", type: "bool" },
            { name: "en_formulario", type: "bool" },
            { name: "orden", type: "number", onlyInt: true },
            { name: "id_externo", type: "text", max: 120 },
            ...fechas(),
          ],
          indexes: ["CREATE INDEX idx_espacios_sede ON esp_espacios (sede)"],
        })
      );
    }
    const espacios = app.findCollectionByNameOrId("esp_espacios");

    // ───────── actividades fijas semanales ─────────
    if (!existe(app, "esp_actividades")) {
      const ESCRIBE =
        GESTION + " || (@request.auth.rol = 'responsable' && espacio.responsables.id ?= @request.auth.id)";
      app.save(
        new Collection({
          type: "base",
          name: "esp_actividades",
          listRule: SESION,
          viewRule: SESION,
          // El responsable solo puede cargar en SUS espacios: como la regla
          // no puede mirar adentro del espacio elegido, ese control lo hace
          // 10_reglas.pb.js (y también impide mudarla a un espacio ajeno).
          createRule: GESTION + " || @request.auth.rol = 'responsable'",
          updateRule: ESCRIBE,
          deleteRule: ESCRIBE,
          fields: [
            {
              name: "espacio",
              type: "relation",
              required: true,
              maxSelect: 1,
              collectionId: espacios.id,
              cascadeDelete: true,
            },
            { name: "nombre", type: "text", required: true, min: 2, max: 120, presentable: true },
            {
              name: "area",
              type: "select",
              maxSelect: 1,
              values: ["deporte_social", "taller", "escuela_deportiva", "entrenamiento", "otro"],
            },
            {
              name: "dias",
              type: "select",
              required: true,
              maxSelect: 7,
              values: ["lun", "mar", "mie", "jue", "vie", "sab", "dom"],
            },
            { name: "hora_inicio", type: "text", required: true, pattern: HORA },
            { name: "hora_fin", type: "text", required: true, pattern: HORA },
            { name: "desde", type: "text", pattern: FECHA },
            { name: "hasta", type: "text", pattern: FECHA },
            { name: "responsable_nombre", type: "text", max: 120 },
            { name: "responsable_telefono", type: "text", max: 40 },
            { name: "activa", type: "bool" },
            ...fechas(),
          ],
          indexes: ["CREATE INDEX idx_actividades_espacio ON esp_actividades (espacio)"],
        })
      );
    }

    // ───────── fechas bloqueadas ─────────
    if (!existe(app, "esp_bloqueos")) {
      app.save(
        new Collection({
          type: "base",
          name: "esp_bloqueos",
          listRule: SESION,
          viewRule: SESION,
          createRule: GESTION,
          updateRule: GESTION,
          deleteRule: GESTION,
          fields: [
            { name: "titulo", type: "text", required: true, min: 2, max: 150, presentable: true },
            {
              name: "espacios",
              type: "relation",
              required: true,
              maxSelect: 50,
              collectionId: espacios.id,
              cascadeDelete: false,
            },
            { name: "desde", type: "text", required: true, pattern: FECHA },
            { name: "hasta", type: "text", required: true, pattern: FECHA },
            { name: "hora_inicio", type: "text", pattern: HORA },
            { name: "hora_fin", type: "text", pattern: HORA },
            { name: "motivo", type: "text", max: 500 },
            {
              name: "creado_por",
              type: "relation",
              maxSelect: 1,
              collectionId: usuarios.id,
              cascadeDelete: false,
            },
            ...fechas(),
          ],
          indexes: ["CREATE INDEX idx_bloqueos_desde ON esp_bloqueos (desde)"],
        })
      );
    }

    // ───────── instituciones ─────────
    if (!existe(app, "esp_instituciones")) {
      app.save(
        new Collection({
          type: "base",
          name: "esp_instituciones",
          listRule: LECTURA,
          viewRule: LECTURA,
          createRule: GESTION,
          updateRule: GESTION,
          deleteRule: DIRECCION,
          fields: [
            { name: "nombre", type: "text", required: true, min: 2, max: 150, presentable: true },
            {
              name: "tipo",
              type: "select",
              maxSelect: 1,
              values: [
                "club", "liga_federacion", "escuela_publica", "escuela_privada", "estado",
                "municipio", "organizacion_social", "empresa", "particular", "otro",
              ],
            },
            { name: "contacto_nombre", type: "text", max: 120 },
            { name: "telefono", type: "text", max: 40 },
            { name: "email", type: "text", max: 150 },
            { name: "notas", type: "text", max: 1000 },
            { name: "clave", type: "text", max: 200, hidden: false },
            { name: "id_externo", type: "text", max: 120 },
            ...fechas(),
          ],
          indexes: ["CREATE INDEX idx_instituciones_clave ON esp_instituciones (clave)"],
        })
      );
    }
    const instituciones = app.findCollectionByNameOrId("esp_instituciones");

    // ───────── pedidos ─────────
    if (!existe(app, "esp_pedidos")) {
      const VE_RESPONSABLE =
        "(@request.auth.rol = 'responsable' && estado = 'aprobado' && espacio.responsables.id ?= @request.auth.id)";
      app.save(
        new Collection({
          type: "base",
          name: "esp_pedidos",
          listRule: LECTURA + " || " + VE_RESPONSABLE,
          viewRule: LECTURA + " || " + VE_RESPONSABLE,
          // Se crean SOLO por la ruta /api/espacios/pedidos (pública o del
          // equipo), que valida y completa todo en un solo lugar.
          createRule: null,
          updateRule: GESTION,
          deleteRule: DIRECCION,
          fields: [
            { name: "numero", type: "number", onlyInt: true, min: 0, presentable: true },
            { name: "codigo", type: "text", max: 40 },
            {
              name: "institucion",
              type: "relation",
              maxSelect: 1,
              collectionId: instituciones.id,
              cascadeDelete: false,
            },
            { name: "institucion_nombre", type: "text", max: 150 },
            { name: "solicitante_nombre", type: "text", required: true, min: 2, max: 120 },
            { name: "solicitante_telefono", type: "text", max: 40 },
            { name: "solicitante_email", type: "text", max: 150 },
            { name: "solicitante_cargo", type: "text", max: 120 },
            { name: "titulo", type: "text", required: true, min: 2, max: 150 },
            {
              name: "tipo_evento",
              type: "select",
              maxSelect: 1,
              values: ["deportivo", "escolar", "cultural", "institucional", "comunitario", "capacitacion", "otro"],
            },
            { name: "descripcion", type: "text", max: 600 },
            {
              name: "espacio",
              type: "relation",
              required: true,
              maxSelect: 1,
              collectionId: espacios.id,
              cascadeDelete: false,
            },
            { name: "fecha_desde", type: "text", required: true, pattern: FECHA },
            { name: "fecha_hasta", type: "text", required: true, pattern: FECHA },
            { name: "hora_inicio", type: "text", required: true, pattern: HORA },
            { name: "hora_fin", type: "text", required: true, pattern: HORA },
            { name: "armado", type: "bool" },
            { name: "armado_fecha", type: "text", pattern: FECHA },
            { name: "armado_hora_inicio", type: "text", pattern: HORA },
            { name: "armado_hora_fin", type: "text", pattern: HORA },
            { name: "asistentes", type: "number", onlyInt: true, min: 0 },
            { name: "cobra_entrada", type: "bool" },
            {
              name: "necesidades",
              type: "select",
              maxSelect: 12,
              values: [
                "sillas", "mesas", "sonido", "escenario", "electricidad", "pantalla",
                "iluminacion", "vestuarios", "banos", "limpieza", "seguridad", "otro",
              ],
            },
            { name: "necesidades_detalle", type: "text", max: 500 },
            { name: "origen", type: "select", maxSelect: 1, values: ["formulario", "carga_manual"] },
            { name: "pedido_por", type: "text", max: 120 },
            {
              name: "cargado_por",
              type: "relation",
              maxSelect: 1,
              collectionId: usuarios.id,
              cascadeDelete: false,
            },
            {
              name: "estado",
              type: "select",
              required: true,
              maxSelect: 1,
              values: ["pendiente", "evaluacion", "viable", "aprobado", "inviable", "cancelado"],
            },
            {
              name: "asignado_a",
              type: "relation",
              maxSelect: 1,
              collectionId: usuarios.id,
              cascadeDelete: false,
            },
            { name: "responder_antes", type: "text", pattern: FECHA },
            { name: "dias_al_entrar", type: "number", onlyInt: true },
            { name: "estado_desde", type: "date" },
            { name: "avisado", type: "bool" },
            { name: "avisado_en", type: "date" },
            {
              name: "avisado_por",
              type: "relation",
              maxSelect: 1,
              collectionId: usuarios.id,
              cascadeDelete: false,
            },
            { name: "motivo", type: "text", max: 1000 },
            { name: "alternativa", type: "text", max: 500 },
            { name: "contra_detalle", type: "text", max: 1000 },
            { name: "contra_valor", type: "number", min: 0 },
            { name: "contra_exenta", type: "bool" },
            { name: "contra_exenta_motivo", type: "text", max: 500 },
            { name: "contra_exenta_pedida_por", type: "text", max: 120 },
            { name: "convenio_vence", type: "text", pattern: FECHA },
            { name: "convenio_firmado", type: "bool" },
            { name: "convenio_firmado_en", type: "text", pattern: FECHA },
            { name: "contra_entrega_vence", type: "text", pattern: FECHA },
            { name: "contra_entregada", type: "bool" },
            { name: "contra_entregada_en", type: "text", pattern: FECHA },
            { name: "conflicto_motivo", type: "text", max: 500 },
            { name: "talleres_avisados", type: "json", maxSize: 20000 },
            { name: "notas_internas", type: "text", max: 3000 },
            ...fechas(),
          ],
          indexes: [
            "CREATE UNIQUE INDEX idx_pedidos_numero ON esp_pedidos (numero) WHERE numero > 0",
            "CREATE UNIQUE INDEX idx_pedidos_codigo ON esp_pedidos (codigo) WHERE codigo != ''",
            "CREATE INDEX idx_pedidos_estado ON esp_pedidos (estado)",
            "CREATE INDEX idx_pedidos_espacio_fecha ON esp_pedidos (espacio, fecha_desde)",
          ],
        })
      );
    }
    const pedidos = app.findCollectionByNameOrId("esp_pedidos");

    // ───────── tareas (lo que hay que preparar para cada evento) ─────────
    if (!existe(app, "esp_tareas")) {
      app.save(
        new Collection({
          type: "base",
          name: "esp_tareas",
          listRule: LECTURA,
          viewRule: LECTURA,
          createRule: GESTION,
          updateRule: GESTION,
          deleteRule: GESTION,
          fields: [
            {
              name: "pedido",
              type: "relation",
              maxSelect: 1,
              collectionId: pedidos.id,
              cascadeDelete: true,
            },
            { name: "titulo", type: "text", required: true, min: 2, max: 200, presentable: true },
            {
              name: "responsable",
              type: "relation",
              maxSelect: 1,
              collectionId: usuarios.id,
              cascadeDelete: false,
            },
            { name: "vence", type: "text", pattern: FECHA },
            {
              name: "estado",
              type: "select",
              required: true,
              maxSelect: 1,
              values: ["por_hacer", "en_proceso", "hecha"],
            },
            ...fechas(),
          ],
          indexes: ["CREATE INDEX idx_tareas_pedido ON esp_tareas (pedido)"],
        })
      );
    }

    // ───────── configuración (un solo registro) ─────────
    if (!existe(app, "esp_config")) {
      app.save(
        new Collection({
          type: "base",
          name: "esp_config",
          listRule: SESION,
          viewRule: SESION,
          createRule: null,
          updateRule: DIRECCION,
          deleteRule: null,
          fields: [
            { name: "organismo", type: "text", max: 150 },
            { name: "contacto_telefono", type: "text", max: 40 },
            { name: "contacto_email", type: "text", max: 150 },
            { name: "lugar_convenio", type: "text", max: 300 },
            { name: "dias_anticipacion", type: "number", onlyInt: true, min: 0, max: 365 },
            { name: "dias_habiles_respuesta", type: "number", onlyInt: true, min: 1, max: 60 },
            { name: "dias_firma_convenio", type: "number", onlyInt: true, min: 1, max: 90 },
            { name: "dias_entrega_antes", type: "number", onlyInt: true, min: 0, max: 90 },
            { name: "feriados", type: "json", maxSize: 20000 },
            { name: "sugerencias_contra", type: "json", maxSize: 20000 },
            ...fechas(),
          ],
        })
      );
      const cfg = new Record(app.findCollectionByNameOrId("esp_config"));
      cfg.set("organismo", "Secretaría de Deportes y Recreación");
      cfg.set("dias_anticipacion", 30);
      cfg.set("dias_habiles_respuesta", 7);
      cfg.set("dias_firma_convenio", 10);
      cfg.set("dias_entrega_antes", 2);
      cfg.set("feriados", []);
      cfg.set("sugerencias_contra", {
        escuela_publica: "Limpieza del espacio y de los baños al terminar el evento.",
      });
      app.save(cfg);
    }

    // ───────── historial (lo escribe solo el servidor) ─────────
    if (!existe(app, "esp_historial")) {
      app.save(
        new Collection({
          type: "base",
          name: "esp_historial",
          listRule: LECTURA,
          viewRule: LECTURA,
          createRule: null,
          updateRule: null,
          deleteRule: null,
          fields: [
            {
              name: "quien",
              type: "relation",
              maxSelect: 1,
              collectionId: usuarios.id,
              cascadeDelete: false,
            },
            { name: "quien_nombre", type: "text", max: 150 },
            {
              name: "accion",
              type: "select",
              maxSelect: 1,
              values: ["crear", "editar", "borrar", "ingreso", "estado"],
            },
            { name: "seccion", type: "text", max: 60 },
            { name: "registro", type: "text", max: 40 },
            {
              name: "pedido",
              type: "relation",
              maxSelect: 1,
              collectionId: pedidos.id,
              cascadeDelete: false,
            },
            { name: "resumen", type: "text", max: 500 },
            { name: "cambios", type: "json", maxSize: 200000 },
            ...fechas(),
          ],
          indexes: [
            "CREATE INDEX idx_historial_pedido ON esp_historial (pedido)",
            "CREATE INDEX idx_historial_created ON esp_historial (created)",
          ],
        })
      );
    }

    // ───────── eventos para la estructura mayor (bandeja de salida) ─────────
    if (!existe(app, "esp_eventos")) {
      app.save(
        new Collection({
          type: "base",
          name: "esp_eventos",
          listRule: "@request.auth.rol = 'admin' || @request.auth.rol = 'integracion'",
          viewRule: "@request.auth.rol = 'admin' || @request.auth.rol = 'integracion'",
          createRule: null,
          updateRule: null,
          deleteRule: null,
          fields: [
            { name: "tipo", type: "text", required: true, max: 80 },
            { name: "coleccion", type: "text", max: 60 },
            { name: "registro", type: "text", max: 40 },
            { name: "datos", type: "json", maxSize: 200000 },
            ...fechas(),
          ],
          indexes: ["CREATE INDEX idx_eventos_created ON esp_eventos (created)"],
        })
      );
    }

    // ───────── servidor: nombre, proxy y límite de intentos ─────────
    const settings = app.settings();
    settings.meta.appName = "Espacios";
    settings.trustedProxy.headers = ["X-Forwarded-For"];
    settings.trustedProxy.useLeftmostIP = false;
    settings.rateLimits.enabled = true;
    settings.rateLimits.rules = [
      { label: "*:authWithPassword", maxRequests: 8, duration: 60, audience: "" },
      // El formulario público: suficiente para una escuela que manda varios,
      // corta a quien quiera llenar la bandeja de pedidos falsos.
      { label: "POST /api/espacios/pedidos", maxRequests: 6, duration: 300, audience: "@guest" },
      { label: "POST /api/espacios/disponibilidad", maxRequests: 60, duration: 60, audience: "@guest" },
      { label: "GET /api/espacios/seguimiento/", maxRequests: 30, duration: 60, audience: "@guest" },
      { label: "*:create", maxRequests: 60, duration: 10, audience: "" },
      { label: "/api/", maxRequests: 600, duration: 10, audience: "" },
    ];
    app.save(settings);
  },
  (app) => {
    const orden = [
      "esp_eventos", "esp_historial", "esp_config", "esp_tareas", "esp_pedidos",
      "esp_instituciones", "esp_bloqueos", "esp_actividades", "esp_espacios", "esp_sedes", "usuarios",
    ];
    for (const n of orden) {
      try {
        app.delete(app.findCollectionByNameOrId(n));
      } catch (_) {
        /* ya no estaba */
      }
    }
  }
);
