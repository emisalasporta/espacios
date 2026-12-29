/// <reference path="../pb_data/types.d.ts" />

/**
 * El resumen de la semana de cada sede: qué eventos hay y qué actividades
 * fijas se suspenden o siguen. Lo usan la pantalla «Semana» (para copiar al
 * grupo de WhatsApp o imprimir) y el correo de los lunes a cada encargado.
 */

const A = require(`${__hooks}/lib_agenda.js`);
const M = require(`${__hooks}/lib_mensajes.js`);
const P = require(`${__hooks}/lib_pedidos.js`);
const C = require(`${__hooks}/lib_correos.js`);

function armar(app, desde) {
  const lunes = A.lunesDe(A.esFecha(desde) ? desde : A.hoy());
  const domingo = A.sumarDias(lunes, 6);
  const cfg = P.config(app);
  const sedes = app.findRecordsByFilter("esp_sedes", "activa = true", "orden,nombre", 500, 0);
  const salida = [];
  for (let i = 0; i < sedes.length; i++) {
    const s = sedes[i];
    const espacios = app.findRecordsByFilter("esp_espacios", "activo = true && sede = {:s}", "orden,nombre", 200, 0, { s: s.id });
    const eventos = [];
    const actividades = [];
    const bloqueos = [];
    for (let j = 0; j < espacios.length; j++) {
      const esp = espacios[j];
      const occ = P.disponibilidadCruda(app, esp.id, lunes, domingo);
      const confirmados = [];
      for (let k = 0; k < occ.pedidos.length; k++) {
        const p = occ.pedidos[k];
        if (P.CONFIRMADOS.indexOf(p.estado) < 0) continue;
        const ocs = A.ocupacionesDePedido(p).filter((o) => o.espacio === esp.id && o.fecha >= lunes && o.fecha <= domingo);
        for (let n = 0; n < ocs.length; n++) {
          confirmados.push(ocs[n]);
          // El mismo evento a la misma hora en varios espacios es un solo renglón.
          const igual = eventos.filter(
            (x) => x.id === p.id && x.fecha === ocs[n].fecha && x.desde === A.hhmm(ocs[n].ini) && x.hasta === A.hhmm(ocs[n].fin) && x.armado === (ocs[n].parte === "armado")
          )[0];
          if (igual) {
            igual.lugares.push(esp.getString("nombre"));
            igual.espacio = M.enLista(igual.lugares);
            continue;
          }
          eventos.push({
            id: p.id, codigo: P.codigoCorto(p.numero), fecha: ocs[n].fecha, desde: A.hhmm(ocs[n].ini), hasta: A.hhmm(ocs[n].fin),
            espacio: esp.getString("nombre"), lugares: [esp.getString("nombre")], titulo: p.titulo, institucion: p.institucion_nombre, armado: ocs[n].parte === "armado",
          });
        }
      }
      const cerrados = [];
      for (let k = 0; k < occ.bloqueos.length; k++) {
        const b = occ.bloqueos[k];
        const ocs = A.ocurrenciasDeBloqueo(b, lunes, domingo);
        for (let n = 0; n < ocs.length; n++) cerrados.push(ocs[n]);
        if (ocs.length)
          bloqueos.push({
            id: b.id, titulo: b.titulo, espacio: esp.getString("nombre"), desde: ocs[0].fecha, hasta: ocs[ocs.length - 1].fecha,
            horas: b.hora_inicio ? `de ${b.hora_inicio} a ${b.hora_fin}` : "todo el día",
          });
      }
      for (let k = 0; k < occ.actividades.length; k++) {
        const a = occ.actividades[k];
        const suyas = (x) => A.ocurrenciasDeActividad(x, lunes, domingo).filter((o) => o.espacio === esp.id);
        const ocs = suyas(a);
        // Los días que no se hace por receso también se dicen: el lugar está libre.
        const receso = a.recesos.length ? suyas(Object.assign({}, a, { recesos: [] })).map((o) => o.fecha).filter((f) => A.enReceso(a, f)) : [];
        if (!ocs.length && !receso.length) continue;
        // Un renglón por horario: puede ser distinto según el día.
        const grupos = [];
        for (let n = 0; n < ocs.length; n++) {
          const desde = A.hhmm(ocs[n].ini);
          const hasta = A.hhmm(ocs[n].fin);
          let g = grupos.filter((x) => x.desde === desde && x.hasta === hasta)[0];
          if (!g) grupos.push((g = { desde: desde, hasta: hasta, fechas: [], suspendida: [] }));
          g.fechas.push(ocs[n].fecha);
          if (confirmados.concat(cerrados).some((x) => A.sePisan(ocs[n], x))) g.suspendida.push(ocs[n].fecha);
        }
        if (!grupos.length) grupos.push({ desde: "", hasta: "", fechas: [], suspendida: [] });
        for (let n = 0; n < grupos.length; n++) {
          const g = grupos[n];
          const igual = actividades.filter((x) => x.id === a.id && x.desde === g.desde && x.hasta === g.hasta && x.fechas.join() === g.fechas.join() && x.suspendida.join() === g.suspendida.join())[0];
          if (igual) {
            igual.lugares.push(esp.getString("nombre"));
            igual.espacio = M.enLista(igual.lugares);
            continue;
          }
          actividades.push(Object.assign({
            id: a.id, pedido: a.pedido, nombre: a.nombre, area: a.area, espacio: esp.getString("nombre"), lugares: [esp.getString("nombre")],
            fechas: g.fechas, dias: g.fechas.map(A.diaSemana), desde: g.desde, hasta: g.hasta, suspendida: g.suspendida,
            receso: n === 0 ? receso : [], responsable: a.responsable_nombre,
          }, datosPara(app, a.id, cfg)));
        }
      }
    }
    eventos.sort((x, y) => (x.fecha + x.desde < y.fecha + y.desde ? -1 : 1));
    actividades.sort((x, y) => (x.espacio + x.desde < y.espacio + y.desde ? -1 : 1));
    const item = {
      id: s.id, nombre: s.getString("nombre"), encargado_nombre: s.getString("encargado_nombre"),
      encargado_telefono: s.getString("encargado_telefono"), encargado_email: s.getString("encargado_email"),
      espacios: espacios.length, eventos: eventos, actividades: actividades, bloqueos: bloqueos,
    };
    item.texto_eventos = textoEventos(item);
    item.texto_actividades = textoActividades(item);
    salida.push(item);
  }
  return {
    desde: lunes, hasta: domingo, titulo: `Semana del ${M.dia(lunes)} al ${M.dia(domingo)}`, organismo: cfg.organismo,
    sedes: salida, texto: textoCompleto(lunes, domingo, salida),
  };
}

/** Lo que le sirve saber al encargado de la sede. */
function datosPara(app, id, cfg) {
  const r = app.findRecordById("esp_actividades", id);
  const necesitan = P.listaDe(r, "necesidades").map((n) => P.nombreNecesidad(cfg, n));
  const detalle = r.getString("necesidades_detalle");
  return {
    institucion: P.nombreInstitucion(app, r.getString("institucion")),
    telefono: r.getString("responsable_telefono"),
    contacto2: [r.getString("contacto2_nombre"), r.getString("contacto2_telefono")].filter((x) => x).join(", "),
    personas: r.getInt("asistentes"),
    dirigida: r.getString("dirigida"),
    necesitan: necesitan.join(", ") + (necesitan.length && detalle ? " (" + detalle + ")" : detalle),
    observaciones: r.getString("descripcion"),
  };
}

function textoEventos(s) {
  const l = [];
  for (let i = 0; i < s.eventos.length; i++) {
    const e = s.eventos[i];
    l.push(`- ${M.dia(e.fecha)}, ${e.desde} a ${e.hasta}: ${e.armado ? "armado de " : ""}${e.titulo} (${e.institucion}), ${e.espacio}. ${e.codigo}`);
  }
  for (let i = 0; i < s.bloqueos.length; i++) {
    const b = s.bloqueos[i];
    l.push(`- ${b.desde === b.hasta ? M.dia(b.desde) : `${M.dia(b.desde)} al ${M.dia(b.hasta)}`}, ${b.horas}: ${b.espacio} no disponible (${b.titulo}).`);
  }
  return l.length ? l.join("\n") : "Sin eventos esta semana.";
}

function textoActividades(s) {
  const l = [];
  for (let i = 0; i < s.actividades.length; i++) {
    const a = s.actividades[i];
    const quien = [a.institucion, a.responsable].filter((x) => x).join(", ");
    let t = `- ${a.nombre}: ${a.dias.length ? `${M.diasEnPalabras(a.dias)}, ${a.desde} a ${a.hasta}, ` : ""}${a.espacio}${quien ? ` (${quien})` : ""}.`;
    if (a.personas) t += ` Van ${a.personas} personas.`;
    if (a.necesitan) t += ` Necesitan: ${a.necesitan}.`;
    if (a.receso.length) t += ` No se hace por receso: ${a.receso.map(M.dia).join(", ")}.`;
    if (a.suspendida.length) t += ` Se suspende: ${a.suspendida.map(M.dia).join(", ")}.`;
    l.push(t);
  }
  return l.length ? l.join("\n") : "Sin actividades fijas cargadas.";
}

/** Para el grupo de encargados: todas las sedes, solo lo que cambia la semana. */
function textoCompleto(lunes, domingo, sedes) {
  const partes = [`*Espacios, semana del ${M.dia(lunes)} al ${M.dia(domingo)}*`];
  for (let i = 0; i < sedes.length; i++) {
    const s = sedes[i];
    let t = `*${s.nombre}*\n${s.texto_eventos}`;
    const susp = s.actividades.filter((a) => a.suspendida.length);
    if (susp.length) t += "\n" + susp.map((a) => `- Se suspende ${a.nombre}: ${a.suspendida.map(M.dia).join(", ")}.`).join("\n");
    partes.push(t);
  }
  return partes.join("\n\n");
}

/** Los correos del lunes: uno con los eventos y otro con las actividades fijas. */
function mandar(app) {
  const cfg = P.config(app);
  if (!cfg.resumen_semanal || !C.activo(app)) return 0;
  const sem = armar(app, A.hoy());
  const rango = `${M.dia(sem.desde)} al ${M.dia(sem.hasta)}`;
  let n = 0;
  const poner = (para, asunto, texto) => {
    if (C.encolar(app, { tipo: "semana", para: para, asunto: asunto, texto: texto })) n++;
  };
  for (let i = 0; i < sem.sedes.length; i++) {
    const s = sem.sedes[i];
    if (!s.encargado_email) continue;
    const hola = `Hola${s.encargado_nombre ? " " + s.encargado_nombre.split(/\s+/)[0] : ""}:`;
    poner(s.encargado_email, `${s.nombre}: eventos de la semana (${rango})`, `${hola}\n\nEstos son los eventos de la semana en ${s.nombre}.\n\n${s.texto_eventos}\n\n${sem.organismo}`);
    if (s.actividades.length)
      poner(s.encargado_email, `${s.nombre}: actividades fijas de la semana (${rango})`, `${hola}\n\nEstas son las actividades fijas de la semana en ${s.nombre}.\n\n${s.texto_actividades}\n\n${sem.organismo}`);
  }
  if (cfg.correo_avisos) {
    const todo = sem.sedes.map((s) => `${s.nombre}\n${s.texto_eventos}`).join("\n\n");
    poner(cfg.correo_avisos, `Eventos de la semana en todas las sedes (${rango})`, `${sem.titulo}\n\n${todo || "Todavía no hay sedes cargadas."}\n\n${sem.organismo}`);
  }
  return n;
}

module.exports = { armar, mandar };
