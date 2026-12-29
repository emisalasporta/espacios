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

/** Los días que tocarían sin sacar ninguno: corridos, o los de la semana elegidos. */
function fechasSinSacar(p) {
  const todas = fechasDelRango(p.fecha_desde, p.fecha_hasta);
  const dias = Array.isArray(p.dias_semana) ? p.dias_semana : [];
  return dias.length ? todas.filter((f) => dias.indexOf(diaSemana(f)) >= 0) : todas;
}

/**
 * Los días de un pedido. Hay cuatro formas y una sola a la vez:
 * un día, varios corridos, todas las semanas, o días sueltos (`fechas`).
 * En las corridas y semanales se pueden sacar días (`sin_fechas`).
 */
function fechasDePedido(p) {
  if (Array.isArray(p.fechas) && p.fechas.length) return p.fechas.map((x) => x.fecha);
  const sin = Array.isArray(p.sin_fechas) ? p.sin_fechas : [];
  return fechasSinSacar(p).filter((f) => sin.indexOf(f) < 0 && !enReceso(p, f));
}

/** ¿Ese día cae en un receso? (`recesos`: tramos en que una actividad no se hace) */
function enReceso(p, fecha) {
  return (Array.isArray(p.recesos) ? p.recesos : []).some((r) => fecha >= r.desde && fecha <= r.hasta);
}

/** Los espacios de un pedido (el primero también está en `espacio`). */
function espaciosDePedido(p) {
  return Array.isArray(p.espacios) && p.espacios.length ? p.espacios : [p.espacio];
}

/**
 * El horario un día y en un espacio: el del espacio, el de esa fecha, el de
 * ese día de la semana (`horarios`) o el general.
 */
function horarioEn(p, fecha, espacio) {
  const usos = Array.isArray(p.usos) ? p.usos : [];
  for (let i = 0; i < usos.length; i++)
    if (usos[i].espacio === espacio && esHora(usos[i].hora_inicio) && esHora(usos[i].hora_fin))
      return { desde: usos[i].hora_inicio, hasta: usos[i].hora_fin };
  const fechas = Array.isArray(p.fechas) ? p.fechas : [];
  for (let i = 0; i < fechas.length; i++)
    if (fechas[i].fecha === fecha && esHora(fechas[i].hora_inicio) && esHora(fechas[i].hora_fin))
      return { desde: fechas[i].hora_inicio, hasta: fechas[i].hora_fin };
  const horarios = Array.isArray(p.horarios) ? p.horarios : [];
  if (horarios.length) {
    const d = diaSemana(fecha);
    for (let i = 0; i < horarios.length; i++)
      if (horarios[i].dia === d && esHora(horarios[i].hora_inicio) && esHora(horarios[i].hora_fin))
        return { desde: horarios[i].hora_inicio, hasta: horarios[i].hora_fin };
  }
  return { desde: p.hora_inicio, hasta: p.hora_fin };
}

/**
 * Un pedido ocupa cada uno de sus espacios cada uno de sus días. Si tiene día
 * de armado, ese día también cuenta, en todos los espacios.
 */
function ocupacionesDePedido(p) {
  const res = [];
  if (!p || !esHora(p.hora_inicio) || !esHora(p.hora_fin)) return res;
  const dias = fechasDePedido(p);
  const espacios = espaciosDePedido(p);
  for (let e = 0; e < espacios.length; e++) {
    for (let i = 0; i < dias.length; i++) {
      const h = horarioEn(p, dias[i], espacios[e]);
      res.push({ fecha: dias[i], ini: minutos(h.desde), fin: minutos(h.hasta), parte: "evento", espacio: espacios[e] });
    }
    if (p.armado && esFecha(p.armado_fecha)) {
      const hi = esHora(p.armado_hora_inicio) ? p.armado_hora_inicio : "08:00";
      const hf = esHora(p.armado_hora_fin) ? p.armado_hora_fin : "20:00";
      // El armado se cuenta como otra franja ocupada (puede ser el mismo día del
      // evento, a otra hora, o días antes).
      res.push({ fecha: p.armado_fecha, ini: minutos(hi), fin: minutos(hf), parte: "armado", espacio: espacios[e] });
    }
  }
  return res;
}

/** Cuándo empieza y cuándo termina todo: "2026-12-14 18:30". */
function limitesDePedido(p) {
  const ocs = ocupacionesDePedido(p).filter((o) => o.parte === "evento");
  let inicio = "";
  let fin = "";
  for (let i = 0; i < ocs.length; i++) {
    const a = ocs[i].fecha + " " + hhmm(ocs[i].ini);
    const b = ocs[i].fecha + " " + hhmm(ocs[i].fin);
    if (!inicio || a < inicio) inicio = a;
    if (!fin || b > fin) fin = b;
  }
  return { inicio: inicio, fin: fin };
}

/**
 * Deja las fechas y los espacios de una sola manera (cambia el objeto):
 * días sueltos en orden y con `fecha_desde`, `fecha_hasta` y el horario
 * general sacados de ellos; días sacados solo si tocaban.
 */
function ordenarFechas(p) {
  const texto = (v) => String(v === null || v === undefined ? "" : v).trim();
  let fechas = (Array.isArray(p.fechas) ? p.fechas : [])
    .filter((x) => x && typeof x === "object")
    .map((x) => ({ fecha: texto(x.fecha).slice(0, 10), hora_inicio: texto(x.hora_inicio).slice(0, 5), hora_fin: texto(x.hora_fin).slice(0, 5) }))
    .sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));
  p.sin_fechas = (Array.isArray(p.sin_fechas) ? p.sin_fechas : []).map(texto).filter(esFecha).sort().filter((f, i, l) => l[i - 1] !== f);
  if (fechas.length) {
    p.fecha_desde = fechas[0].fecha;
    p.fecha_hasta = fechas[fechas.length - 1].fecha;
    p.hora_inicio = fechas[0].hora_inicio;
    p.hora_fin = fechas[0].hora_fin;
    p.dias_semana = [];
    p.sin_fechas = [];
    if (fechas.length === 1) fechas = [];
  } else if (p.sin_fechas.length) {
    const tocan = fechasSinSacar(p);
    p.sin_fechas = p.sin_fechas.filter((f) => tocan.indexOf(f) >= 0);
    const quedan = tocan.filter((f) => p.sin_fechas.indexOf(f) < 0);
    if (quedan.length && p.sin_fechas.length) {
      // Sacar la primera o la última es empezar después o terminar antes.
      if (tocan[0] !== quedan[0]) p.fecha_desde = quedan[0];
      if (tocan[tocan.length - 1] !== quedan[quedan.length - 1]) p.fecha_hasta = quedan[quedan.length - 1];
      p.sin_fechas = p.sin_fechas.filter((f) => f > p.fecha_desde && f < p.fecha_hasta);
      if (p.fecha_desde === p.fecha_hasta) p.dias_semana = [];
    }
  }
  p.fechas = fechas;
  if (p.clase === "actividad") ajustarBordes(p);
  return ordenarSemana(p);
}

/** Una actividad empieza y termina en un día que se hace: «a partir del 1» puede ser el miércoles 3. */
function ajustarBordes(p) {
  if (!esFecha(p.fecha_desde) || !esFecha(p.fecha_hasta) || diasEntre(p.fecha_desde, p.fecha_hasta) >= MAX_DIAS) return;
  const tocan = fechasSinSacar(p);
  if (!tocan.length) return;
  p.fecha_desde = tocan[0];
  p.fecha_hasta = tocan[tocan.length - 1];
}

const SEMANA = ["lun", "mar", "mie", "jue", "vie", "sab", "dom"];

/**
 * Lo que comparten un pedido y una actividad fija: qué se hace en cada espacio
 * (`usos`), los días con otro horario (`horarios`) y los recesos. Deja una
 * sola manera de escribirlo y saca lo que ya no corresponde.
 */
function ordenarSemana(p) {
  const texto = (v) => String(v === null || v === undefined ? "" : v).trim();
  const lista = (v) => (Array.isArray(v) ? v : []).filter((x) => x && typeof x === "object");
  const dias = Array.isArray(p.dias_semana) ? p.dias_semana : [];
  const fija = p.clase === "actividad";
  const espacios = espaciosDePedido(p);
  p.horarios = (fija ? lista(p.horarios) : [])
    .map((x) => ({ dia: texto(x.dia), hora_inicio: texto(x.hora_inicio).slice(0, 5), hora_fin: texto(x.hora_fin).slice(0, 5) }))
    .filter((x, i, l) => dias.indexOf(x.dia) >= 0 && l.findIndex((y) => y.dia === x.dia) === i)
    .filter((x) => x.hora_inicio !== p.hora_inicio || x.hora_fin !== p.hora_fin)
    .sort((a, b) => SEMANA.indexOf(a.dia) - SEMANA.indexOf(b.dia));
  p.recesos = (fija ? lista(p.recesos) : [])
    .map((x) => ({ desde: texto(x.desde).slice(0, 10), hasta: texto(x.hasta || x.desde).slice(0, 10) }))
    .filter((x) => x.desde || x.hasta)
    .sort((a, b) => (a.desde < b.desde ? -1 : a.desde > b.desde ? 1 : 0));
  p.usos = (espacios.length > 1 && Array.isArray(p.usos) ? p.usos : [])
    .filter((u, i, l) => u && espacios.indexOf(u.espacio) >= 0 && l.findIndex((x) => x && x.espacio === u.espacio) === i)
    .map((u) => ({ espacio: u.espacio, que: texto(u.que).replace(/\s+/g, " ").slice(0, 120), hora_inicio: texto(u.hora_inicio).slice(0, 5), hora_fin: texto(u.hora_fin).slice(0, 5) }))
    .filter((u) => u.que || u.hora_inicio || u.hora_fin);
  return p;
}

/** Las veces que una actividad semanal ocurre entre dos fechas, en cada uno de sus espacios. */
function ocurrenciasDeActividad(a, desde, hasta) {
  const res = [];
  if (!a || a.activa === false || !esHora(a.hora_inicio) || !esHora(a.hora_fin)) return res;
  const espacios = espaciosDePedido(a);
  const dias = Array.isArray(a.dias) ? a.dias : [a.dias];
  let ini = desde;
  let fin = hasta;
  if (esFecha(a.desde) && a.desde > ini) ini = a.desde;
  if (esFecha(a.hasta) && a.hasta < fin) fin = a.hasta;
  const fechas = fechasDelRango(ini, fin);
  for (let i = 0; i < fechas.length; i++) {
    if (dias.indexOf(diaSemana(fechas[i])) < 0 || enReceso(a, fechas[i])) continue;
    for (let e = 0; e < espacios.length; e++) {
      const h = horarioEn(a, fechas[i], espacios[e]);
      res.push({ fecha: fechas[i], ini: minutos(h.desde), fin: minutos(h.hasta), parte: "actividad", espacio: espacios[e] });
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

/** ¿Se pisan dos franjas del mismo día y el mismo espacio? Tocarse en el borde no es pisarse. */
function sePisan(a, b) {
  if (a.espacio && b.espacio && a.espacio !== b.espacio) return false;
  return a.fecha === b.fecha && a.ini < b.fin && b.ini < a.fin;
}

function hhmm(m) {
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return (h < 10 ? "0" : "") + h + ":" + (mm < 10 ? "0" : "") + mm;
}

/** El horario propio de cada espacio, si lo tiene. */
function validarUsos(p, errores) {
  const usos = Array.isArray(p.usos) ? p.usos : [];
  for (let i = 0; i < usos.length; i++) {
    const u = usos[i];
    if (!u.hora_inicio && !u.hora_fin) continue;
    if (!esHora(u.hora_inicio) || !esHora(u.hora_fin) || minutos(u.hora_fin) <= minutos(u.hora_inicio)) {
      errores.push("Revisá el horario propio de cada espacio: la hora de finalización tiene que ser posterior a la de inicio.");
      break;
    }
  }
}

/** Los días con otro horario y los recesos de una actividad. */
function validarSemana(p, errores) {
  if ((p.horarios || []).some((x) => !esHora(x.hora_inicio) || !esHora(x.hora_fin) || minutos(x.hora_fin) <= minutos(x.hora_inicio)))
    errores.push("Revisá el horario de cada día: la hora de finalización tiene que ser posterior a la de inicio.");
  if ((p.recesos || []).some((x) => !esFecha(x.desde) || !esFecha(x.hasta) || x.hasta < x.desde))
    errores.push("Revisá los recesos: cada uno lleva desde y hasta qué día.");
  if ((p.recesos || []).length > 30) errores.push("Se pueden cargar hasta 30 recesos.");
}

/**
 * Valida los datos de fecha y hora de un pedido. Devuelve una lista de
 * problemas en castellano (vacía si está todo bien).
 */
function validarHorario(p) {
  const errores = [];
  const fija = p.clase === "actividad";
  if (!esFecha(p.fecha_desde)) errores.push(fija ? "Falta desde qué día es la actividad." : "Falta la fecha del evento o no es válida.");
  if (!esFecha(p.fecha_hasta)) errores.push(fija ? "Falta hasta qué día es la actividad." : "Falta la fecha de finalización o no es válida.");
  if (fija && !(Array.isArray(p.dias_semana) && p.dias_semana.length)) errores.push("Elegí qué días de la semana se hace.");
  if (fija) validarSemana(p, errores);
  if (esFecha(p.fecha_desde) && esFecha(p.fecha_hasta)) {
    if (p.fecha_hasta < p.fecha_desde) errores.push("La fecha de finalización es anterior a la de inicio.");
    else if (Array.isArray(p.fechas) && p.fechas.length) {
      const malas = p.fechas.filter((x) => !esFecha(x.fecha) || !esHora(x.hora_inicio) || !esHora(x.hora_fin));
      if (malas.length) errores.push("En los días sueltos, cada día lleva su fecha y su horario.");
      else if (p.fechas.some((x) => minutos(x.hora_fin) <= minutos(x.hora_inicio)))
        errores.push("En los días sueltos, la hora de finalización tiene que ser posterior a la de inicio.");
      if (p.fechas.some((x, i) => i > 0 && p.fechas[i - 1].fecha === x.fecha)) errores.push("Hay un día repetido.");
      if (p.fechas.length > 60) errores.push("Se pueden elegir hasta 60 días sueltos.");
      else if (diasEntre(p.fecha_desde, p.fecha_hasta) > 366) errores.push("Entre el primer día y el último puede haber hasta un año.");
    } else if (Array.isArray(p.dias_semana) && p.dias_semana.length) {
      if (p.dias_semana.some((d) => DIAS.indexOf(d) < 0)) errores.push("Los días de la semana no son válidos.");
      else if (fija && diasEntre(p.fecha_desde, p.fecha_hasta) > 366) errores.push("Una actividad se pide hasta un año. Después se renueva.");
      else if (fija && !fechasSinSacar(p).length) errores.push("Entre esas fechas no cae ninguno de los días elegidos.");
      else if (p.dias_semana.indexOf(diaSemana(p.fecha_desde)) < 0) errores.push("El primer día tiene que caer en uno de los días de la semana elegidos.");
      else if (!fija && p.fecha_hasta === p.fecha_desde) errores.push("Si se repite cada semana, indicá hasta qué día.");
      else if (diasEntre(p.fecha_desde, p.fecha_hasta) > 366) errores.push("Lo que se repite cada semana puede durar hasta un año.");
    } else if (!fija && diasEntre(p.fecha_desde, p.fecha_hasta) > 60)
      errores.push("No se pueden pedir más de 60 días seguidos. Si es algunos días por semana, elegí «Todas las semanas».");
    if (!errores.length && !fechasDePedido(p).length) errores.push(fija ? "Con esos recesos no queda ningún día." : "Sacaste todos los días: tiene que quedar al menos uno.");
  }
  validarUsos(p, errores);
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
 *              (los pedidos traen su estado). Solo choca lo del mismo espacio.
 *
 * Devuelve:
 *   estado "bloqueada"   → pisa una fecha bloqueada (Poncho, Juegos Evita…)
 *          "condicionada"→ pisa un pedido aprobado o en trámite, o una actividad fija
 *          "libre"
 *   conflictos [{ tipo, id, titulo, estado?, espacio, fecha, desde, hasta }]
 *
 * Los pedidos inviables no ocupan nada. El propio pedido (mismo id) no choca
 * consigo mismo, ni con la actividad fija que salió de él.
 */
function evaluar(solicitud, ocupado) {
  const mias = ocupacionesDePedido(solicitud);
  const conflictos = [];
  const visto = {};
  const anotar = (tipo, item, oc, mia) => {
    const clave = tipo + ":" + item.id + ":" + oc.fecha + ":" + (mia.espacio || "");
    if (visto[clave]) return;
    visto[clave] = 1;
    conflictos.push({
      tipo: tipo,
      id: item.id,
      titulo: item.titulo || item.nombre || "",
      estado: item.estado || "",
      espacio: mia.espacio || "",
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
      for (let k = 0; k < mias.length; k++) {
        const ese = !Array.isArray(bloqueos[i].espacios) || !mias[k].espacio || bloqueos[i].espacios.indexOf(mias[k].espacio) >= 0;
        if (ese && sePisan(ocs[j], mias[k])) anotar("bloqueo", bloqueos[i], ocs[j], mias[k]);
      }
    }
  }

  const pedidos = (ocupado && ocupado.pedidos) || [];
  for (let i = 0; i < pedidos.length; i++) {
    const p = pedidos[i];
    if (solicitud.id && p.id === solicitud.id) continue;
    if (p.estado === "inviable") continue;
    const ocs = ocupacionesDePedido(p);
    for (let j = 0; j < ocs.length; j++) {
      for (let k = 0; k < mias.length; k++) if (sePisan(ocs[j], mias[k])) anotar("pedido", p, ocs[j], mias[k]);
    }
  }

  const actividades = (ocupado && ocupado.actividades) || [];
  for (let i = 0; i < actividades.length; i++) {
    if (solicitud.id && actividades[i].pedido === solicitud.id) continue;
    const ocs = ocurrenciasDeActividad(actividades[i], desde, hasta);
    for (let j = 0; j < ocs.length; j++) {
      for (let k = 0; k < mias.length; k++) if (sePisan(ocs[j], mias[k])) anotar("actividad", actividades[i], ocs[j], mias[k]);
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
  espaciosDePedido,
  horarioEn,
  ocupacionesDePedido,
  limitesDePedido,
  ordenarFechas,
  ordenarSemana,
  validarUsos,
  validarSemana,
  enReceso,
  ocurrenciasDeActividad,
  ocurrenciasDeBloqueo,
  sePisan,
  validarHorario,
  evaluar,
  choquesQueFrenan,
};
