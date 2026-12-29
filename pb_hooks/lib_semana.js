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
        const ocs = A.ocurrenciasDeActividad(a, lunes, domingo);
        if (!ocs.length) continue;
        const suspendida = ocs.filter((o) => confirmados.concat(cerrados).some((x) => A.sePisan(o, x))).map((o) => o.fecha);
        actividades.push({
          id: a.id, nombre: a.nombre, area: a.area, espacio: esp.getString("nombre"), dias: ocs.map((o) => A.diaSemana(o.fecha)),
          desde: a.hora_inicio, hasta: a.hora_fin, responsable: a.responsable_nombre, suspendida: suspendida,
        });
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
    let t = `- ${a.nombre}: ${M.diasEnPalabras(a.dias)}, ${a.desde} a ${a.hasta}, ${a.espacio}${a.responsable ? ` (${a.responsable})` : ""}.`;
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
