/// <reference path="../pb_data/types.d.ts" />

/**
 * Los textos que recibe la institución. Son los mismos para el correo que
 * manda la plataforma y para el mensaje que se copia o se abre en WhatsApp.
 *
 * Dos reglas que no se rompen:
 *   - Un «no» nunca va por escrito: se llama por teléfono.
 *   - Qué se pide a cambio tampoco: solo «queda sujeto a contraprestación».
 *
 * Funciones puras: reciben datos y devuelven texto (se prueban sin servidor).
 */

const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

/** "2026-08-18" → "martes 18/08" */
function dia(f) {
  const p = String(f || "").split("-").map(Number);
  if (p.length !== 3 || p.some(isNaN)) return String(f || "");
  const dos = (n) => (n < 10 ? "0" : "") + n;
  return DIAS[new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay()] + " " + dos(p[2]) + "/" + dos(p[1]);
}

const NOMBRE_DIA = { lun: "lunes", mar: "martes", mie: "miércoles", jue: "jueves", vie: "viernes", sab: "sábado", dom: "domingo" };
const ORDEN_DIA = ["lun", "mar", "mie", "jue", "vie", "sab", "dom"];

/** ["lun","mar","mie"] → "lunes, martes y miércoles" */
function diasEnPalabras(dias) {
  const l = ORDEN_DIA.filter((d) => dias.indexOf(d) >= 0).map((d) => NOMBRE_DIA[d]);
  if (l.length < 2) return l.join("");
  return l.slice(0, -1).join(", ") + " y " + l[l.length - 1];
}

/** ["a", "b", "c"] → "a, b y c" */
function enLista(l) {
  return l.length < 2 ? l.join("") : l.slice(0, -1).join(", ") + " y " + l[l.length - 1];
}

/** ", menos el martes 05/01 y el jueves 07/01" */
function menos(p) {
  const l = Array.isArray(p.sin_fechas) ? p.sin_fechas : [];
  return l.length ? ", menos " + enLista(l.map((f) => "el " + dia(f))) : "";
}

/** ", con receso del lunes 12/07 al viernes 23/07" */
function receso(p) {
  const l = Array.isArray(p.recesos) ? p.recesos : [];
  return l.length ? ", con receso " + enLista(l.map((r) => (r.desde === r.hasta ? "el " + dia(r.desde) : "del " + dia(r.desde) + " al " + dia(r.hasta)))) : "";
}

/** Los días que comparten horario, juntos: [{ dias, desde, hasta }]. */
function porHorario(dias, inicio, fin, horarios) {
  const grupos = [];
  ORDEN_DIA.filter((d) => dias.indexOf(d) >= 0).forEach((d) => {
    const h = (horarios || []).filter((x) => x.dia === d)[0] || { hora_inicio: inicio, hora_fin: fin };
    const g = grupos.filter((x) => x.desde === h.hora_inicio && x.hasta === h.hora_fin)[0];
    if (g) g.dias.push(d);
    else grupos.push({ dias: [d], desde: h.hora_inicio, hasta: h.hora_fin });
  });
  return grupos;
}

/** Con más de un espacio: qué se hace en cada uno y su horario, si es otro. */
function detalleEspacios(p, nombres) {
  const usos = Array.isArray(p.usos) ? p.usos : [];
  return usos
    .map((u) => {
      const partes = [u.que, u.hora_inicio && u.hora_fin ? "de " + u.hora_inicio + " a " + u.hora_fin : ""].filter((x) => x);
      return partes.length ? (nombres[u.espacio] || "Espacio") + ": " + partes.join(", ") : "";
    })
    .filter((x) => x);
}

function cuando(p) {
  if (Array.isArray(p.fechas) && p.fechas.length) {
    const h = (x) => "de " + x.hora_inicio + " a " + x.hora_fin;
    if (p.fechas.every((x) => h(x) === h(p.fechas[0]))) return "los días " + enLista(p.fechas.map((x) => dia(x.fecha))) + ", " + h(p.fechas[0]);
    return enLista(p.fechas.map((x) => "el " + dia(x.fecha) + " " + h(x)));
  }
  if (Array.isArray(p.dias_semana) && p.dias_semana.length) {
    const los = (dias) => "los " + enLista(ORDEN_DIA.filter((d) => dias.indexOf(d) >= 0).map((d) => (d === "sab" || d === "dom" ? NOMBRE_DIA[d] + "s" : NOMBRE_DIA[d])));
    const tramo = "del " + dia(p.fecha_desde) + " al " + dia(p.fecha_hasta) + menos(p) + receso(p);
    // Con horario distinto según el día, cada grupo de días lleva el suyo.
    const grupos = porHorario(p.dias_semana, p.hora_inicio, p.hora_fin, p.horarios);
    if (grupos.length > 1) return enLista(grupos.map((g) => los(g.dias) + " de " + g.desde + " a " + g.hasta)) + ", " + tramo;
    return los(p.dias_semana) + ", " + tramo + ", de " + grupos[0].desde + " a " + grupos[0].hasta;
  }
  const dias = !p.fecha_hasta || p.fecha_hasta === p.fecha_desde ? "el " + dia(p.fecha_desde) : "del " + dia(p.fecha_desde) + " al " + dia(p.fecha_hasta);
  return dias + menos(p) + ", de " + p.hora_inicio + " a " + p.hora_fin;
}

function primerNombre(n) {
  return String(n || "").trim().split(/\s+/)[0] || "";
}

function enCadaEspacio(d) {
  return d.detalle && d.detalle.length ? "\n" + d.detalle.map((x) => "- " + x).join("\n") : "";
}

function lugar(d) {
  return d.sede ? d.espacio + " (" + d.sede + ")" : d.espacio;
}

/**
 * p = datos del pedido (con `codigo` corto y `estado`).
 * d = { organismo, espacio, sede, seguimiento, lugar_convenio, contacto,
 *       se_pisa, poca_anticipacion, dias_anticipacion }
 * Devuelve { asunto, texto }, o null si ese estado se comunica por teléfono.
 */
function institucion(p, d) {
  if (p.estado === "inviable") return null;
  const partes = ["Hola " + primerNombre(p.solicitante_nombre) + ":"];
  const quees = "«" + p.titulo + "», " + lugar(d) + ", " + cuando(p) + "." + enCadaEspacio(d);
  let asunto = "Pedido " + p.codigo + ": " + p.titulo;

  if (p.estado === "pendiente") {
    asunto = "Recibimos tu pedido " + p.codigo;
    partes.push("Recibimos tu pedido " + p.codigo + ": " + quees);
    partes.push(
      p.responder_antes ? "Lo vamos a evaluar y te respondemos antes del " + dia(p.responder_antes) + "." : "Lo vamos a evaluar y te respondemos."
    );
    if (d.se_pisa) partes.push("En ese horario ya hay otra actividad o pedido en el mismo espacio. Lo evaluamos igual y, si hace falta, buscamos otra opción.");
    if (d.poca_anticipacion) partes.push("Los pedidos se hacen con " + d.dias_anticipacion + " días de anticipación. Este entró con menos: hacemos lo posible por llegar a tiempo.");
  } else if (p.estado === "evaluacion") {
    asunto = "Estamos evaluando tu pedido " + p.codigo;
    partes.push("Ya estamos evaluando tu pedido " + p.codigo + ": " + quees);
    partes.push(p.responder_antes ? "Te respondemos antes del " + dia(p.responder_antes) + "." : "Te respondemos apenas lo tengamos resuelto.");
  } else if (p.estado === "aprobado") {
    asunto = d.cambio ? "Cambió tu pedido " + p.codigo : "Tu pedido " + p.codigo + " está aprobado";
    partes.push((d.cambio ? "Tu pedido " + p.codigo + " sigue aprobado, con cambios. Queda así: " : "Tu pedido " + p.codigo + " está aprobado: ") + quees);
    const falta = [];
    if (!p.convenio_firmado) {
      falta.push(
        "Firmar el comodato" + (p.convenio_vence ? " hasta el " + dia(p.convenio_vence) : "") + (d.lugar_convenio ? ", en " + d.lugar_convenio : "") + "."
      );
    }
    if (!p.seguro_presentado && !p.seguro_no_va) falta.push((p.clase === "actividad" ? "Presentar el seguro" : "Presentar el seguro de espectadores" + (p.riesgo ? " y el de la actividad" : "")) + (p.seguro_vence ? " hasta el " + dia(p.seguro_vence) : "") + ".");
    if (falta.length) partes.push("Para confirmarlo falta:\n" + falta.map((x) => "- " + x).join("\n"));
    if (!p.contra_exenta && !p.contra_entregada) partes.push("El préstamo queda sujeto a una contraprestación, que se conversa al firmar" + (p.contra_entrega_vence ? " y se cumple antes del " + dia(p.contra_entrega_vence) : "") + ".");
  } else if (p.estado === "completado") {
    asunto = "Pedido " + p.codigo + ": todo cumplido";
    partes.push("Quedó todo cumplido con tu pedido " + p.codigo + ": " + quees + " ¡Gracias!");
  } else {
    partes.push("Te escribimos por tu pedido " + p.codigo + ": " + quees);
  }
  if (d.seguimiento) partes.push("Podés ver cómo va acá: " + d.seguimiento);
  if (d.contacto) partes.push("Consultas: " + d.contacto);
  partes.push(d.organismo);
  return { asunto: asunto, texto: partes.join("\n\n") };
}

/** Recordatorio de algo que falta: "convenio" | "seguro" | "entrega". */
function recordatorio(p, d, que) {
  const cosas = {
    convenio: "falta firmar el comodato" + (p.convenio_vence ? ", hasta el " + dia(p.convenio_vence) : "") + (d.lugar_convenio ? ", en " + d.lugar_convenio : ""),
    seguro: "falta presentar el seguro" + (p.seguro_vence ? ", hasta el " + dia(p.seguro_vence) : ""),
    entrega: "falta cumplir la contraprestación acordada" + (p.contra_entrega_vence ? ", hasta el " + dia(p.contra_entrega_vence) : ""),
  };
  return [
    "Hola " + primerNombre(p.solicitante_nombre) + ": te escribimos de la " + d.organismo + " por tu pedido " + p.codigo + " («" + p.titulo + "», " + cuando(p) + ").",
    "Te recordamos que " + cosas[que] + ".",
    d.seguimiento,
  ].filter((x) => x).join("\n\n");
}

/** Aviso interno: entró un pedido por el formulario. */
function pedidoNuevo(p, d) {
  const fija = p.clase === "actividad";
  return {
    asunto: (fija ? "Actividad nueva " : "Evento nuevo ") + p.codigo + ": " + p.titulo,
    texto: [
      fija ? "Pidieron una actividad de todas las semanas." : "Entró un evento nuevo.",
      p.titulo + "\n" + p.institucion_nombre + "\n" + lugar(d) + ", " + cuando(p) + "\n" + (p.asistentes ? p.asistentes + " personas" : "") + enCadaEspacio(d),
      (d.se_pisa ? "Se pisa con otra actividad o evento.\n" : "") + "Hay que responder antes del " + dia(p.responder_antes) + ".",
      d.ficha,
    ].join("\n\n"),
  };
}

module.exports = { dia, diasEnPalabras, enLista, porHorario, detalleEspacios, cuando, institucion, recordatorio, pedidoNuevo };
