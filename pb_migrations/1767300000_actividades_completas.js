/// <reference path="../pb_data/types.d.ts" />

/**
 * Un pedido puede ser de un evento o de una actividad fija (una escuelita, un
 * entrenamiento). Al aprobarse, la actividad queda sola en Actividades fijas.
 *
 *  - esp_pedidos.clase: evento o actividad.
 *  - Los dos guardan lo mismo: varios espacios, horario distinto según el día
 *    (`horarios`), recesos, disciplina, a quiénes va dirigida, otra persona de
 *    contacto, cuántas personas, qué necesitan y si se cobra.
 *  - esp_actividades.pedido: de qué pedido salió, si salió de uno.
 *
 * Suma la lista «Disciplina». Lo ya cargado queda igual y sigue valiendo.
 */

const DISCIPLINAS = [
  ["futbol", "Fútbol"], ["voley", "Vóley"], ["basquet", "Básquet"], ["handball", "Handball"], ["newcom", "Newcom"], ["hockey", "Hockey"],
  ["atletismo", "Atletismo"], ["natacion", "Natación"], ["patin", "Patín"], ["gimnasia", "Gimnasia"], ["danza", "Danza"], ["boxeo", "Boxeo"],
  ["judo", "Judo"], ["tiro", "Tiro"], ["funcional", "Funcional"], ["otra", "Otra"],
];

migrate(
  (app) => {
    const espacios = app.findCollectionByNameOrId("esp_espacios");
    const instituciones = app.findCollectionByNameOrId("esp_instituciones");
    const claves = DISCIPLINAS.map((x) => x[0]);
    const nuevos = (tabla) => {
      const hay = {};
      for (const f of tabla.fields) hay[f.name] = 1;
      return (campo) => {
        if (!hay[campo.name]) tabla.fields.add(campo);
      };
    };
    const enLosDos = (sumar) => {
      sumar(new JSONField({ name: "horarios", maxSize: 4000 }));
      sumar(new JSONField({ name: "recesos", maxSize: 6000 }));
      sumar(new SelectField({ name: "disciplina", maxSelect: 1, values: claves }));
      sumar(new TextField({ name: "dirigida", max: 200 }));
      sumar(new TextField({ name: "contacto2_nombre", max: 120 }));
      sumar(new TextField({ name: "contacto2_telefono", max: 40 }));
    };

    const actividades = app.findCollectionByNameOrId("esp_actividades");
    const a = nuevos(actividades);
    enLosDos(a);
    a(new RelationField({ name: "espacios", collectionId: espacios.id, cascadeDelete: false, minSelect: 0, maxSelect: 20 }));
    a(new JSONField({ name: "usos", maxSize: 10000 }));
    a(new RelationField({ name: "institucion", collectionId: instituciones.id, cascadeDelete: false, minSelect: 0, maxSelect: 1 }));
    a(new RelationField({ name: "pedido", collectionId: app.findCollectionByNameOrId("esp_pedidos").id, cascadeDelete: true, minSelect: 0, maxSelect: 1 }));
    a(new NumberField({ name: "asistentes", min: 0, onlyInt: true }));
    a(new TextField({ name: "responsable_email", max: 150 }));
    a(new JSONField({ name: "necesidades", maxSize: 5000 }));
    a(new TextField({ name: "necesidades_detalle", max: 500 }));
    a(new BoolField({ name: "cobra_entrada" }));
    a(new NumberField({ name: "valor_entrada", min: 0 }));
    a(new TextField({ name: "descripcion", max: 1000 }));
    // El nombre puede venir de un pedido, que admite hasta 150.
    actividades.fields.getByName("nombre").max = 150;
    app.save(actividades);

    const pedidos = app.findCollectionByNameOrId("esp_pedidos");
    const p = nuevos(pedidos);
    p(new SelectField({ name: "clase", maxSelect: 1, values: ["evento", "actividad"] }));
    enLosDos(p);
    const areas = [];
    for (const v of actividades.fields.getByName("area").values) areas.push(String(v));
    p(new SelectField({ name: "area", maxSelect: 1, values: areas }));
    app.save(pedidos);

    // El encargado puede tocarla si alguno de sus espacios es uno de los que usa
    // (que sean todos suyos lo controla 10_reglas.pb.js).
    const reglas = app.findCollectionByNameOrId("esp_actividades");
    reglas.updateRule = String(reglas.updateRule).split("espacio.responsables.id").join("espacios.responsables.id");
    reglas.deleteRule = String(reglas.deleteRule).split("espacio.responsables.id").join("espacios.responsables.id");
    app.save(reglas);

    // Sin tocar la fecha de modificación: no es un cambio de nadie.
    const sql = (t) => app.db().newQuery(t).execute();
    sql("UPDATE esp_pedidos SET clase = 'evento' WHERE clase IS NULL OR clase = ''");
    sql("UPDATE esp_actividades SET espacios = json_array(espacio) WHERE espacio != '' AND (espacios IS NULL OR espacios = '' OR espacios = '[]')");
    const vacios = [["esp_pedidos", ["horarios", "recesos"]], ["esp_actividades", ["horarios", "recesos", "usos", "necesidades"]]];
    for (let i = 0; i < vacios.length; i++)
      for (let k = 0; k < vacios[i][1].length; k++) {
        const c = vacios[i][1][k];
        sql(`UPDATE ${vacios[i][0]} SET ${c} = '[]' WHERE ${c} IS NULL OR ${c} = 'null' OR ${c} = ''`);
      }

    const cfg = app.findFirstRecordByFilter("esp_config", "id != ''");
    let listas = {};
    try {
      listas = JSON.parse(toString(cfg.get("listas")) || "{}") || {};
    } catch (_) {
      listas = {};
    }
    if (!Array.isArray(listas.disciplina)) {
      listas.disciplina = DISCIPLINAS.map((x) => ({ clave: x[0], nombre: x[1], activa: true }));
      cfg.set("listas", listas);
      app.saveNoValidate(cfg);
    }
  },
  () => {
    // Volver atrás se hace restaurando la copia de seguridad previa.
  }
);
