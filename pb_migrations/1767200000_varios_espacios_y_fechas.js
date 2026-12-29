/// <reference path="../pb_data/types.d.ts" />

/**
 * Un evento puede usar varios espacios de la misma sede y tener días sueltos.
 *
 *  - `espacios`: todos los que usa. `espacio` sigue siendo el primero, para
 *    quien ya lee ese dato (la integración).
 *  - `usos`: qué se hace en cada espacio y su horario, si es distinto.
 *  - `fechas`: días sueltos, cada uno con su horario.
 *  - `sin_fechas`: los días que no van en algo corrido o semanal (un feriado).
 *
 * Lo ya cargado queda igual: cada evento con su único espacio.
 */

migrate(
  (app) => {
    const pedidos = app.findCollectionByNameOrId("esp_pedidos");
    const hay = {};
    for (const f of pedidos.fields) hay[f.name] = 1;
    if (!hay.espacios)
      pedidos.fields.add(new RelationField({ name: "espacios", collectionId: app.findCollectionByNameOrId("esp_espacios").id, cascadeDelete: false, minSelect: 0, maxSelect: 20 }));
    if (!hay.usos) pedidos.fields.add(new JSONField({ name: "usos", maxSize: 10000 }));
    if (!hay.fechas) pedidos.fields.add(new JSONField({ name: "fechas", maxSize: 10000 }));
    if (!hay.sin_fechas) pedidos.fields.add(new JSONField({ name: "sin_fechas", maxSize: 6000 }));
    app.save(pedidos);

    // El responsable ve el evento si usa cualquiera de sus espacios.
    const nuevas = app.findCollectionByNameOrId("esp_pedidos");
    nuevas.listRule = String(nuevas.listRule).split("espacio.responsables.id").join("espacios.responsables.id");
    nuevas.viewRule = String(nuevas.viewRule).split("espacio.responsables.id").join("espacios.responsables.id");
    app.save(nuevas);

    // De a uno y sin tocar la fecha de modificación: no es un cambio de nadie.
    app.db().newQuery("UPDATE esp_pedidos SET espacios = json_array(espacio) WHERE espacio != '' AND (espacios IS NULL OR espacios = '' OR espacios = '[]')").execute();
    app.db().newQuery("UPDATE esp_pedidos SET usos = '[]' WHERE usos IS NULL OR usos = 'null' OR usos = ''").execute();
    app.db().newQuery("UPDATE esp_pedidos SET fechas = '[]' WHERE fechas IS NULL OR fechas = 'null' OR fechas = ''").execute();
    app.db().newQuery("UPDATE esp_pedidos SET sin_fechas = '[]' WHERE sin_fechas IS NULL OR sin_fechas = 'null' OR sin_fechas = ''").execute();
  },
  () => {
    // Volver atrás se hace restaurando la copia de seguridad previa.
  }
);
