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

function cuando(p) {
  const dias = !p.fecha_hasta || p.fecha_hasta === p.fecha_desde ? "el " + dia(p.fecha_desde) : "del " + dia(p.fecha_desde) + " al " + dia(p.fecha_hasta);
  return dias + ", de " + p.hora_inicio + " a " + p.hora_fin;
}

function primerNombre(n) {
  return String(n || "").trim().split(/\s+/)[0] || "";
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
  const quees = "«" + p.titulo + "», " + lugar(d) + ", " + cuando(p) + ".";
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
    asunto = "Tu pedido " + p.codigo + " está aprobado";
    partes.push("Tu pedido " + p.codigo + " está aprobado: " + quees);
    const falta = [];
    if (!p.convenio_firmado) {
      falta.push(
        "Firmar el comodato" + (p.convenio_vence ? " hasta el " + dia(p.convenio_vence) : "") + (d.lugar_convenio ? ", en " + d.lugar_convenio : "") + "."
      );
    }
    if (!p.seguro_presentado) falta.push("Presentar el seguro de espectadores" + (p.riesgo ? " y el de la actividad" : "") + (p.seguro_vence ? " hasta el " + dia(p.seguro_vence) : "") + ".");
    if (falta.length) partes.push("Para confirmarlo falta:\n" + falta.map((x) => "- " + x).join("\n"));
    if (!p.contra_exenta && !p.contra_entregada) partes.push("El préstamo queda sujeto a una contraprestación, que se conversa al firmar.");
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
  return {
    asunto: "Pedido nuevo " + p.codigo + ": " + p.titulo,
    texto: [
      "Entró un pedido por el formulario.",
      p.titulo + "\n" + p.institucion_nombre + "\n" + lugar(d) + ", " + cuando(p) + "\n" + (p.asistentes ? p.asistentes + " personas" : ""),
      (d.se_pisa ? "Se pisa con otra actividad o pedido.\n" : "") + "Hay que responder antes del " + dia(p.responder_antes) + ".",
      d.ficha,
    ].join("\n\n"),
  };
}

module.exports = { dia, cuando, institucion, recordatorio, pedidoNuevo };
