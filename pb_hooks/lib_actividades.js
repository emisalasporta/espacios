/// <reference path="../pb_data/types.d.ts" />

/**
 * Actividades fijas: lo que se hace todas las semanas en un espacio.
 *
 *  - Las de la Secretaría se cargan directo.
 *  - Las que pide una institución entran como un pedido (clase «actividad») y,
 *    al aprobarse, quedan acá solas. Esas se cambian desde su pedido: así hay
 *    un solo lugar donde corregirlas.
 */

const A = require(`${__hooks}/lib_agenda.js`);
const P = require(`${__hooks}/lib_pedidos.js`);

/** Se aplica antes de guardar una actividad cargada a mano. */
function revisar(app, r, esNueva) {
  const errores = [];
  const antes = r.original();
  let ids = r.getStringSlice("espacios");
  const uno = r.getString("espacio");
  // Quien solo manda `espacio` (como antes) sigue pudiendo cargar y mudar.
  if (!ids.length || (!esNueva && uno !== antes.getString("espacio") && ids.join() === antes.getStringSlice("espacios").join())) ids = [uno];
  ids = ids.filter((x, i, l) => x && l.indexOf(x) === i);
  const previos = esNueva ? [] : P.espaciosDe(antes);
  P.revisarEspacios(app, ids, errores, (e, id) => (!e ? "El espacio elegido no existe." : !e.getBool("activo") && previos.indexOf(id) < 0 ? "Ese espacio está dado de baja." : ""));

  const p = P.actividadPlana(r);
  p.clase = "actividad";
  p.espacios = ids;
  p.espacio = ids[0] || "";
  p.dias_semana = p.dias;
  A.ordenarSemana(p);
  A.validarSemana(p, errores);
  A.validarUsos(p, errores);
  if (A.minutos(p.hora_fin) <= A.minutos(p.hora_inicio)) errores.push("La hora de fin tiene que ser después de la de inicio.");
  if (!p.dias.length) errores.push("Elegí al menos un día de la semana.");
  if (p.desde && p.hasta && p.hasta < p.desde) errores.push("La fecha de fin tiene que ser igual o posterior a la de inicio.");
  if (errores.length) throw new BadRequestError(errores.join(" "));

  for (const c of ["espacio", "espacios", "usos", "horarios", "recesos"]) r.set(c, p[c]);
  r.set("necesidades", P.necesidadesValidas(P.listaDe(r, "necesidades"), P.config(app), P.listaDe(antes, "necesidades")));
  if (!r.getBool("cobra_entrada")) r.set("valor_entrada", 0);
}

/** La que salió de un pedido no se toca suelta. */
function soloDesdeElPedido(app, r) {
  const id = r.original().getString("pedido");
  if (!id) return;
  let cod = "";
  try {
    cod = P.codigoCorto(app.findRecordById("esp_pedidos", id).getInt("numero"));
  } catch (_) {
    return;
  }
  throw new BadRequestError(`Esta actividad salió del pedido ${cod}: se cambia desde ahí.`);
}

const COPIA_TEXTO = ["hora_inicio", "hora_fin", "institucion", "area", "disciplina", "dirigida", "contacto2_nombre", "contacto2_telefono", "necesidades_detalle", "descripcion"];
const COPIA_LISTA = ["horarios", "recesos", "usos"];

/**
 * Deja la actividad fija igual que su pedido: aparece al aprobarlo, acompaña
 * cada cambio y libera el lugar si se da de baja. Lo que ya se hizo queda.
 */
function acompanar(app, r) {
  const suyas = app.findRecordsByFilter("esp_actividades", "pedido = {:p}", "created", 10, 0, { p: r.id });
  const va = P.claseDe(r) === "actividad" && P.CONFIRMADOS.indexOf(r.getString("estado")) >= 0;
  if (!va) {
    const ayer = A.sumarDias(A.hoy(), -1);
    for (let i = 0; i < suyas.length; i++) {
      const a = suyas[i];
      if (r.getString("estado") !== "inviable" || a.getString("desde") > ayer) {
        app.delete(a);
        continue;
      }
      if (!a.getString("hasta") || a.getString("hasta") > ayer) {
        a.set("hasta", ayer);
        app.save(a);
      }
    }
    return;
  }
  const a = suyas[0] || new Record(app.findCollectionByNameOrId("esp_actividades"));
  const p = P.pedidoPlano(r);
  const foto = () =>
    JSON.stringify([
      COPIA_TEXTO.map((c) => a.getString(c)), COPIA_LISTA.map((c) => P.objetosDe(a, c)), P.listaDe(a, "necesidades"), a.getStringSlice("dias"), a.getStringSlice("espacios"),
      ["espacio", "nombre", "desde", "hasta", "responsable_nombre", "responsable_telefono", "responsable_email", "pedido"].map((c) => a.getString(c)),
      a.getInt("asistentes"), a.getBool("cobra_entrada"), a.getFloat("valor_entrada"), a.getBool("activa"),
    ]);
  const antes = foto();
  for (const c of COPIA_TEXTO) a.set(c, r.getString(c));
  for (const c of COPIA_LISTA) a.set(c, p[c]);
  a.set("necesidades", P.listaDe(r, "necesidades"));
  a.set("pedido", r.id);
  a.set("nombre", r.getString("titulo"));
  a.set("espacio", p.espacio);
  a.set("espacios", p.espacios);
  a.set("dias", p.dias_semana);
  a.set("desde", p.fecha_desde);
  a.set("hasta", p.fecha_hasta);
  a.set("responsable_nombre", r.getString("solicitante_nombre"));
  a.set("responsable_telefono", r.getString("solicitante_telefono"));
  a.set("responsable_email", r.getString("solicitante_email"));
  a.set("asistentes", r.getInt("asistentes"));
  a.set("cobra_entrada", r.getBool("cobra_entrada"));
  a.set("valor_entrada", r.getFloat("valor_entrada"));
  a.set("activa", true);
  if (!suyas.length || foto() !== antes) app.save(a);
}

/** Al borrar un espacio, las actividades que usan otros además de ese siguen. */
function soltarEspacio(app, id) {
  const l = app.findRecordsByFilter("esp_actividades", "espacios.id ?= {:e}", "", 5000, 0, { e: id });
  for (let i = 0; i < l.length; i++) {
    const quedan = P.espaciosDe(l[i]).filter((x) => x !== id);
    if (!quedan.length) continue;
    l[i].set("espacios", quedan);
    l[i].set("espacio", quedan[0]);
    l[i].set("usos", quedan.length > 1 ? P.objetosDe(l[i], "usos").filter((u) => u.espacio !== id) : []);
    app.save(l[i]);
  }
}

module.exports = { revisar, soloDesdeElPedido, acompanar, soltarEspacio };
