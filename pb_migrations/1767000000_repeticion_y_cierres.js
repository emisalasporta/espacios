/// <reference path="../pb_data/types.d.ts" />

/**
 * - Pedidos que se repiten cada semana (qué días, entre dos fechas).
 * - La fecha en que llegó la nota: de ahí corren los plazos.
 * - Daños con fecha para resolverlos.
 * - Seguro que no corresponde, para no trabar el cierre.
 * - Porcentaje de contraprestación según quién pide.
 * - El número de un pedido no se repite aunque se borre el último.
 * - El número de inventario se puede poner cuando el bien ya llegó.
 */

const FECHA = "^(\\d{4}-\\d{2}-\\d{2})?$";
const GESTION =
  "@request.auth.id != '' && @request.auth.activo = true && (@request.auth.rol = 'admin' || @request.auth.rol = 'director' || @request.auth.rol = 'equipo')";

function sumar(col, tipo, datos) {
  try {
    if (col.fields.getByName(datos.name)) return;
  } catch (_) {
    /* no estaba */
  }
  col.fields.add(new tipo(datos));
}

migrate(
  (app) => {
    const pedidos = app.findCollectionByNameOrId("esp_pedidos");
    sumar(pedidos, JSONField, { name: "dias_semana", maxSize: 200 });
    sumar(pedidos, TextField, { name: "recibido_el", pattern: FECHA });
    sumar(pedidos, TextField, { name: "danos_vence", pattern: FECHA });
    sumar(pedidos, BoolField, { name: "seguro_no_va" });
    app.save(pedidos);

    const recibidos = app.findCollectionByNameOrId("esp_recibidos");
    recibidos.updateRule = GESTION;
    app.save(recibidos);

    const config = app.findCollectionByNameOrId("esp_config");
    sumar(config, JSONField, { name: "porcentajes_contra", maxSize: 2000 });
    sumar(config, NumberField, { name: "dias_danos", onlyInt: true, min: 0, max: 90 });
    sumar(config, NumberField, { name: "ultimo_numero", onlyInt: true, min: 0 });
    app.save(config);

    const cfg = app.findFirstRecordByFilter("esp_config", "id != ''");
    cfg.set("porcentajes_contra", {});
    cfg.set("dias_danos", 3);
    // Los bienes con número de inventario tienen que quedar registrados.
    cfg.set("comodato_inventariables", true);
    let c = cfg.getString("condiciones");
    c = c.replace(
      "El préstamo queda sujeto a una contraprestación que se acuerda al firmar el comodato.",
      "El préstamo queda sujeto a una contraprestación, que se acuerda al firmar el comodato y se cumple antes del evento."
    );
    if (c.indexOf("no se va a hacer") < 0)
      c += "\nSi el evento no se va a hacer, hay que avisarlo apenas se sepa: el espacio queda libre para otra institución.";
    cfg.set("condiciones", c);
    app.saveNoValidate(cfg);
  },
  () => {
    // Volver atrás se hace restaurando la copia de seguridad previa.
  }
);
