/// <reference path="../pb_data/types.d.ts" />

/**
 * Lo que pasa después de aprobar:
 *  - el estado avanza solo según la fecha del evento;
 *  - cuando traen la contraprestación, se descuenta de las necesidades de la
 *    sede y queda anotado qué trajeron (y se deshace si se desmarca).
 */

const A = require(`${__hooks}/lib_agenda.js`);
const P = require(`${__hooks}/lib_pedidos.js`);

/** Pasa a «en proceso» y a «finalizado» lo que corresponda por la hora. */
function avanzar(app, ahora) {
  const momento = ahora || A.ahora();
  const peds = app.findRecordsByFilter(
    "esp_pedidos", "(estado = 'aprobado' || estado = 'en_proceso') && fecha_desde <= {:h}", "", 1000, 0, { h: momento.slice(0, 10) });
  let n = 0;
  for (let i = 0; i < peds.length; i++) {
    const r = peds[i];
    const real = P.estadoPorFecha(P.pedidoPlano(r), momento);
    const de = r.getString("estado");
    if (real === de || (de === "en_proceso" && real === "aprobado")) continue;
    r.set("estado", real);
    r.set("estado_desde", new DateTime());
    app.saveNoValidate(r);
    n++;
    try {
      const H = require(`${__hooks}/lib_historial.js`);
      H.guardar(app, {
        quien_nombre: "Automático", accion: "estado", seccion: "Pedidos", registro: r.id, pedido: r.id,
        resumen: `${P.claseDe(r) === "actividad" ? "La actividad" : "El evento"} ${P.codigoCorto(r.getInt("numero"))} pasó a «${P.NOMBRE_ESTADO[real]}»`,
        cambios: { estado: { antes: P.NOMBRE_ESTADO[de], despues: P.NOMBRE_ESTADO[real] } },
      });
    } catch (err) {
      console.log("[historial] no se pudo anotar un avance — " + err);
    }
  }
  return n;
}

function ajustarNecesidad(app, id, cantidad) {
  let n = null;
  try {
    n = app.findRecordById("esp_necesidades", id);
  } catch (_) {
    return;
  }
  const recibido = Math.max(0, n.getInt("recibido") + cantidad);
  n.set("recibido", recibido);
  // Las fijas se necesitan siempre: nunca se dan por cubiertas.
  if (n.getString("clase") === "variable") {
    const cubierta = recibido >= Math.max(1, n.getInt("cantidad"));
    n.set("cubierta", cubierta);
    n.set("cubierta_en", cubierta ? n.getString("cubierta_en") || A.hoy() : "");
  }
  app.saveNoValidate(n);
}

/** Al marcar «entregada»: anota qué trajeron. Al desmarcar, lo deshace. */
function recibir(app, r) {
  const ya = app.findRecordsByFilter("esp_recibidos", "pedido = {:p}", "", 200, 0, { p: r.id });
  if (!r.getBool("contra_entregada")) {
    for (let i = 0; i < ya.length; i++) {
      if (ya[i].getString("necesidad")) ajustarNecesidad(app, ya[i].getString("necesidad"), -ya[i].getInt("cantidad"));
      app.delete(ya[i]);
    }
    return 0;
  }
  if (ya.length) return 0;
  const l = P.lugarDe(app, P.espaciosDe(r));
  let items = P.itemsLimpios(r.get("contra_items"));
  const detalle = P.texto(r.getString("contra_detalle"), 150);
  // Lo escrito a mano también se anota, junto con lo elegido de la lista.
  if (detalle) items = items.concat([{ necesidad: "", sede: l.sede_id, nombre: detalle, cantidad: 1, valor: items.length ? 0 : r.getFloat("contra_valor"), inventariable: false, codigo: "" }]);
  const col = app.findCollectionByNameOrId("esp_recibidos");
  for (let i = 0; i < items.length; i++) {
    const x = items[i];
    const n = new Record(col);
    n.set("pedido", r.id);
    n.set("necesidad", x.necesidad);
    if (x.sede) {
      try {
        app.findRecordById("esp_sedes", x.sede);
        n.set("sede", x.sede);
      } catch (_) {
        /* la sede ya no está: queda en el depósito central */
      }
    }
    n.set("nombre", x.nombre);
    n.set("cantidad", x.cantidad);
    n.set("valor", x.valor);
    n.set("inventariable", x.inventariable);
    n.set("codigo_inventario", x.codigo);
    n.set("fecha", r.getString("contra_entregada_en") || A.hoy());
    n.set("de_quien", r.getString("institucion_nombre"));
    app.save(n);
    if (x.necesidad) ajustarNecesidad(app, x.necesidad, x.cantidad);
  }
  return items.length;
}

module.exports = { avanzar, recibir };
