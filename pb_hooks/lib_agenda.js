/// <reference path="../pb_data/types.d.ts" />

/**
 * Agenda: la lógica de fechas, días hábiles y choques entre usos de un espacio.
 *
 * Son funciones PURAS (no tocan la base de datos): reciben datos y devuelven
 * datos. Por eso se pueden probar solas, con Node, fuera de PocketBase
 * (`pruebas/agenda.test.mjs`), y por eso este mismo archivo lo usan el
 * formulario público, la ficha del pedido y el calendario: hay UNA sola
 * manera de decidir si dos cosas se pisan.
 *
 * Formatos (siempre texto, nunca objetos Date guardados):
 *   fecha  "2026-12-14"
 *   hora   "18:30"   (de 00:00 a 23:59; un evento no cruza la medianoche)
 *
 * ¿Por qué texto? Una fecha de evento es un día del calendario de Catamarca,
 * no un instante del planeta. Guardándola como texto no hay husos horarios
 * que la corran un día para atrás.
 */

const DIAS = ["dom", "lun", "mar", "mie", "jue", "vie", "sab"];

/** Tope de días que puede abarcar un pedido o un bloqueo al expandirlo. */
const MAX_DIAS = 400;

function esFecha(t) {
  if (typeof t !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(t)) return false;
  const p = t.split("-").map(Number);
  const d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  return d.getUTCFullYear() === p[0] && d.getUTCMonth() === p[1] - 1 && d.getUTCDate() === p[2];
}

function esHora(t) {
  return typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
}

/** "18:30" → 1110 (minutos desde la medianoche). */
function minutos(h) {
  const p = String(h).split(":");
  return Number(p[0]) * 60 + Number(p[1]);
}

function aUTC(f) {
  const p = f.split("-").map(Number);
  return Date.UTC(p[0], p[1] - 1, p[2]);
}

function deUTC(ms) {
  const d = new Date(ms);
  const dos = (n) => (n < 10 ? "0" : "") + n;
  return d.getUTCFullYear() + "-" + dos(d.getUTCMonth() + 1) + "-" + dos(d.getUTCDate());
}

function sumarDias(f, n) {
  return deUTC(aUTC(f) + n * 86400000);
}

/** Días corridos de `a` a `b` (b − a). */
function diasEntre(a, b) {
  return Math.round((aUTC(b) - aUTC(a)) / 86400000);
}

/** "2026-12-14" → "lun". */
function diaSemana(f) {
  return DIAS[new Date(aUTC(f)).getUTCDay()];
}

/** Todas las fechas de `desde` a `hasta`, inclusive (con tope de seguridad). */
function fechasDelRango(desde, hasta) {
  const lista = [];
  if (!esFecha(desde) || !esFecha(hasta) || hasta < desde) return lista;
  let f = desde;
  while (f <= hasta && lista.length < MAX_DIAS) {
    lista.push(f);
    f = sumarDias(f, 1);
  }
  return lista;
}

function esHabil(f, feriados) {
  const d = diaSemana(f);
  if (d === "sab" || d === "dom") return false;
  return !(feriados && feriados.indexOf(f) >= 0);
}

/**
 * La fecha que cae `n` días hábiles después de `f` (sin contar `f`).
 * Se saltean sábados, domingos y los feriados cargados en la configuración.
 */
function sumarDiasHabiles(f, n, feriados) {
  let actual = f;
  let cuenta = 0;
  let vueltas = 0;
  while (cuenta < n && vueltas < 1000) {
    actual = sumarDias(actual, 1);
    if (esHabil(actual, feriados)) cuenta++;
    vueltas++;
  }
  return actual;
}

/** Hoy en Catamarca (UTC−3 todo el año), sin depender del reloj del servidor. */
function hoy(ahoraMs) {
  const ms = typeof ahoraMs === "number" ? ahoraMs : Date.now();
  return deUTC(ms - 3 * 3600000);
}

/** Este momento en Catamarca: "2026-12-14 18:30". */
function ahora(ahoraMs) {
  const ms = typeof ahoraMs === "number" ? ahoraMs : Date.now();
  const d = new Date(ms - 3 * 3600000);
  const dos = (n) => (n < 10 ? "0" : "") + n;
  return deUTC(ms - 3 * 3600000) + " " + dos(d.getUTCHours()) + ":" + dos(d.getUTCMinutes());
}

/** El lunes de la semana que contiene la fecha dada. */
function lunesDe(f) {
  return sumarDias(f, -((new Date(aUTC(f)).getUTCDay() + 6) % 7));
}

/* ───────── Ocupaciones: cada uso concreto de un espacio en un día ───────── */

/** Los días de un pedido: todos los corridos, o solo los de la semana elegidos. */
function fechasDePedido(p) {
  const todas = fechasDelRango(p.fecha_desde, p.fecha_hasta);
  const dias = Array.isArray(p.dias_semana) ? p.dias_semana : [];
  return dias.length ? todas.filter((f) => dias.indexOf(diaSemana(f)) >= 0) : todas;
}

/**
 * Un pedido ocupa su espacio cada día de fecha_desde a fecha_hasta (o solo
 * los días de la semana elegidos, si se repite), en el mismo horario. Si
 * tiene día de armado, ese día también cuenta.
 */
function ocupacionesDePedido(p) {
  const res = [];
  if (!p || !esHora(p.hora_inicio) || !esHora(p.hora_fin)) return res;
  const dias = fechasDePedido(p);
  for (let i = 0; i < dias.length; i++) {
    res.push({ fecha: dias[i], ini: minutos(p.hora_inicio), fin: minutos(p.hora_fin), parte: "evento" });
  }
  if (p.armado && esFecha(p.armado_fecha)) {
    const hi = esHora(p.armado_hora_inicio) ? p.armado_hora_inicio : "08:00";
    const hf = esHora(p.armado_hora_fin) ? p.armado_hora_fin : "20:00";
    // El armado se cuenta como otra franja ocupada (puede ser el mismo día del
    // evento, a otra hora, o días antes).
    res.push({ fecha: p.armado_fecha, ini: minutos(hi), fin: minutos(hf), parte: "armado" });
  }
  return res;
}

/** Las veces que una actividad semanal ocurre entre dos fechas. */
function ocurrenciasDeActividad(a, desde, hasta) {
  const res = [];
  if (!a || a.activa === false || !esHora(a.hora_inicio) || !esHora(a.hora_fin)) return res;
  const dias = Array.isArray(a.dias) ? a.dias : [a.dias];
  let ini = desde;
  let fin = hasta;
  if (esFecha(a.desde) && a.desde > ini) ini = a.desde;
  if (esFecha(a.hasta) && a.hasta < fin) fin = a.hasta;
  const fechas = fechasDelRango(ini, fin);
  for (let i = 0; i < fechas.length; i++) {
    if (dias.indexOf(diaSemana(fechas[i])) >= 0) {
      res.push({ fecha: fechas[i], ini: minutos(a.hora_inicio), fin: minutos(a.hora_fin), parte: "actividad" });
    }
  }
  return res;
}

/** Un bloqueo sin horario ocupa el día entero. */
function ocurrenciasDeBloqueo(b, desde, hasta) {
  const res = [];
  if (!b) return res;
  let ini = b.desde > desde ? b.desde : desde;
  let fin = b.hasta < hasta ? b.hasta : hasta;
  const todoElDia = !esHora(b.hora_inicio) || !esHora(b.hora_fin);
  const fechas = fechasDelRango(ini, fin);
  for (let i = 0; i < fechas.length; i++) {
    res.push({
      fecha: fechas[i],
      ini: todoElDia ? 0 : minutos(b.hora_inicio),
      fin: todoElDia ? 24 * 60 : minutos(b.hora_fin),
      parte: "bloqueo",
    });
  }
  return res;
}

/** ¿Se pisan dos franjas del mismo día? Tocarse en el borde no es pisarse. */
function sePisan(a, b) {
  return a.fecha === b.fecha && a.ini < b.fin && b.ini < a.fin;
}

function hhmm(m) {
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return (h < 10 ? "0" : "") + h + ":" + (mm < 10 ? "0" : "") + mm;
}

/**
 * Valida los datos de fecha y hora de un pedido. Devuelve una lista de
 * problemas en castellano (vacía si está todo bien).
 */
function validarHorario(p) {
  const errores = [];
  if (!esFecha(p.fecha_desde)) errores.push("Falta la fecha del evento o no es válida.");
  if (!esFecha(p.fecha_hasta)) errores.push("Falta la fecha de finalización o no es válida.");
  if (esFecha(p.fecha_desde) && esFecha(p.fecha_hasta)) {
    if (p.fecha_hasta < p.fecha_desde) errores.push("La fecha de finalización es anterior a la de inicio.");
    else if (Array.isArray(p.dias_semana) && p.dias_semana.length) {
      if (p.dias_semana.some((d) => DIAS.indexOf(d) < 0)) errores.push("Los días de la semana no son válidos.");
      else if (p.dias_semana.indexOf(diaSemana(p.fecha_desde)) < 0) errores.push("El primer día tiene que caer en uno de los días de la semana elegidos.");
      else if (p.fecha_hasta === p.fecha_desde) errores.push("Si se repite cada semana, indicá hasta qué día.");
      else if (diasEntre(p.fecha_desde, p.fecha_hasta) > 366) errores.push("Un pedido que se repite puede durar hasta un año.");
    } else if (diasEntre(p.fecha_desde, p.fecha_hasta) > 60)
      errores.push("Un pedido no puede abarcar más de 60 días seguidos. Si es algunos días por semana, marcá «Se repite cada semana».");
  }
  if (!esHora(p.hora_inicio)) errores.push("Falta la hora de inicio.");
  if (!esHora(p.hora_fin)) errores.push("Falta la hora de finalización.");
  if (esHora(p.hora_inicio) && esHora(p.hora_fin) && minutos(p.hora_fin) <= minutos(p.hora_inicio)) {
    errores.push("La hora de finalización tiene que ser posterior a la de inicio (si termina después de medianoche, poné 23:59).");
  }
  if (p.armado) {
    if (!esFecha(p.armado_fecha)) errores.push("Marcaste que necesitan armar antes: falta el día de armado.");
    else if (esFecha(p.fecha_desde) && p.armado_fecha > p.fecha_desde)
      errores.push("El armado tiene que ser antes del evento o el mismo día.");
    else if (esFecha(p.fecha_desde) && diasEntre(p.armado_fecha, p.fecha_desde) > 7)
      errores.push("El armado puede ser hasta 7 días antes del evento.");
    const hi = p.armado_hora_inicio;
    const hf = p.armado_hora_fin;
    if ((hi && !esHora(hi)) || (hf && !esHora(hf))) errores.push("El horario de armado no es válido.");
    else if (esHora(hi) && esHora(hf) && minutos(hf) <= minutos(hi))
      errores.push("En el armado, la hora de finalización tiene que ser posterior a la de inicio.");
  }
  return errores;
}

/**
 * ¿Está libre el espacio para lo que se pide?
 *
 *   solicitud  { fecha_desde, fecha_hasta, hora_inicio, hora_fin, armado, armado_* , id? }
 *   ocupado    { pedidos: [...], bloqueos: [...], actividades: [...] }
 *              (solo los del MISMO espacio; los pedidos traen su estado)
 *
 * Devuelve:
 *   estado "bloqueada"   → pisa una fecha bloqueada (Poncho, Juegos Evita…)
 *          "condicionada"→ pisa un pedido aprobado o en trámite, o una actividad fija
 *          "libre"
 *   conflictos [{ tipo, id, titulo, estado?, fecha, desde, hasta }]
 *
 * Los pedidos inviables no ocupan nada. El propio pedido (mismo
 * id) no choca consigo mismo.
 */
function evaluar(solicitud, ocupado) {
  const mias = ocupacionesDePedido(solicitud);
  const conflictos = [];
  const visto = {};
  const anotar = (tipo, item, oc) => {
    const clave = tipo + ":" + item.id + ":" + oc.fecha;
    if (visto[clave]) return;
    visto[clave] = 1;
    conflictos.push({
      tipo: tipo,
      id: item.id,
      titulo: item.titulo || item.nombre || "",
      estado: item.estado || "",
      fecha: oc.fecha,
      desde: hhmm(oc.ini),
      hasta: hhmm(oc.fin),
    });
  };

  if (!mias.length) return { estado: "libre", conflictos: conflictos };
  let desde = mias[0].fecha;
  let hasta = mias[0].fecha;
  for (let i = 1; i < mias.length; i++) {
    if (mias[i].fecha < desde) desde = mias[i].fecha;
    if (mias[i].fecha > hasta) hasta = mias[i].fecha;
  }

  const bloqueos = (ocupado && ocupado.bloqueos) || [];
  for (let i = 0; i < bloqueos.length; i++) {
    const ocs = ocurrenciasDeBloqueo(bloqueos[i], desde, hasta);
    for (let j = 0; j < ocs.length; j++) {
      for (let k = 0; k < mias.length; k++) if (sePisan(ocs[j], mias[k])) anotar("bloqueo", bloqueos[i], ocs[j]);
    }
  }

  const pedidos = (ocupado && ocupado.pedidos) || [];
  for (let i = 0; i < pedidos.length; i++) {
    const p = pedidos[i];
    if (solicitud.id && p.id === solicitud.id) continue;
    if (p.estado === "inviable") continue;
    const ocs = ocupacionesDePedido(p);
    for (let j = 0; j < ocs.length; j++) {
      for (let k = 0; k < mias.length; k++) if (sePisan(ocs[j], mias[k])) anotar("pedido", p, ocs[j]);
    }
  }

  const actividades = (ocupado && ocupado.actividades) || [];
  for (let i = 0; i < actividades.length; i++) {
    const ocs = ocurrenciasDeActividad(actividades[i], desde, hasta);
    for (let j = 0; j < ocs.length; j++) {
      for (let k = 0; k < mias.length; k++) if (sePisan(ocs[j], mias[k])) anotar("actividad", actividades[i], ocs[j]);
    }
  }

  let estado = "libre";
  if (conflictos.length) estado = "condicionada";
  for (let i = 0; i < conflictos.length; i++) if (conflictos[i].tipo === "bloqueo") estado = "bloqueada";
  conflictos.sort((a, b) => (a.fecha + a.desde < b.fecha + b.desde ? -1 : a.fecha + a.desde > b.fecha + b.desde ? 1 : 0));
  return { estado: estado, conflictos: conflictos };
}

/**
 * Los choques importantes: con fechas bloqueadas o con otro evento ya
 * confirmado. No impiden aprobar, pero hay que escribir por qué va igual.
 * (Un pedido sin decidir o una actividad fija solo se avisan.)
 */
function choquesQueFrenan(conflictos) {
  const res = [];
  const confirmado = { aprobado: 1, en_proceso: 1, finalizado: 1, completado: 1 };
  for (let i = 0; i < conflictos.length; i++) {
    const c = conflictos[i];
    if (c.tipo === "bloqueo" || (c.tipo === "pedido" && confirmado[c.estado])) res.push(c);
  }
  return res;
}

module.exports = {
  DIAS,
  esFecha,
  esHora,
  minutos,
  hhmm,
  sumarDias,
  diasEntre,
  diaSemana,
  fechasDelRango,
  esHabil,
  sumarDiasHabiles,
  hoy,
  ahora,
  lunesDe,
  fechasDePedido,
  ocupacionesDePedido,
  ocurrenciasDeActividad,
  ocurrenciasDeBloqueo,
  sePisan,
  validarHorario,
  evaluar,
  choquesQueFrenan,
};
