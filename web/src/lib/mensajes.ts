/**
 * Mensajes listos para mandar por WhatsApp o correo.
 *
 * La plataforma NO manda nada sola: arma el texto y el enlace, y una persona
 * del equipo lo revisa y lo manda desde su teléfono. Después marca "avisado".
 * Funciones puras: se prueban sin pantalla.
 */
import type { Actividad, Pedido } from "./pocketbase";

/** "2026-08-18" → "martes 18/08" */
export function diaCorto(dia: string): string {
  const p = dia.split("-").map(Number);
  if (p.length !== 3 || p.some(Number.isNaN)) return dia;
  const nombres = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
  const t = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  return `${nombres[t.getUTCDay()]} ${String(p[2]).padStart(2, "0")}/${String(p[1]).padStart(2, "0")}`;
}

/** Fecha del evento en palabras: "el sábado 12/09" o "del viernes 11/09 al domingo 13/09". */
export function cuando(p: Pick<Pedido, "fecha_desde" | "fecha_hasta" | "hora_inicio" | "hora_fin">): string {
  const dias =
    !p.fecha_hasta || p.fecha_hasta === p.fecha_desde
      ? `el ${diaCorto(p.fecha_desde)}`
      : `del ${diaCorto(p.fecha_desde)} al ${diaCorto(p.fecha_hasta)}`;
  return `${dias}, de ${p.hora_inicio} a ${p.hora_fin}`;
}

/**
 * Teléfono argentino → número para WhatsApp (549 + área + número, sin 0 ni 15).
 * Devuelve "" si no se puede armar con seguridad: en ese caso la pantalla
 * muestra el teléfono para llamar o copiar, sin botón de WhatsApp.
 */
export function numeroWhatsApp(telefono?: string | null): string {
  let d = String(telefono ?? "").replace(/\D/g, "");
  if (!d) return "";
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("54")) {
    d = d.slice(2);
    if (d.startsWith("9")) d = d.slice(1);
  }
  if (d.startsWith("0")) d = d.slice(1);
  // Área (2 a 4 cifras) + 15 + número: se saca el 15.
  if (d.length === 12) {
    for (const i of [2, 3, 4]) {
      if (d.slice(i, i + 2) === "15") {
        d = d.slice(0, i) + d.slice(i + 2);
        break;
      }
    }
  }
  return d.length === 10 ? "549" + d : "";
}

export function enlaceWhatsApp(telefono: string | undefined | null, texto: string): string {
  const n = numeroWhatsApp(telefono);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(texto)}` : "";
}

export function enlaceCorreo(email: string | undefined | null, asunto: string, texto: string): string {
  const e = String(email ?? "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return "";
  return `mailto:${encodeURIComponent(e)}?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(texto)}`;
}

export function enlaceSeguimiento(origen: string, codigo: string): string {
  return `${origen.replace(/\/$/, "")}/seguimiento/?c=${encodeURIComponent(codigo)}`;
}

export type Datos = {
  organismo: string;
  espacio: string;
  sede?: string;
  seguimiento: string;
  lugar_convenio?: string;
};

function primerNombre(nombre: string): string {
  return (nombre || "").trim().split(/\s+/)[0] || "";
}

function lugar(d: Datos): string {
  return d.sede ? `${d.espacio} (${d.sede})` : d.espacio;
}

/** El mensaje a la institución según cómo quedó el pedido. */
export function mensajeInstitucion(p: Pedido, d: Datos): { asunto: string; texto: string } {
  const hola = `Hola ${primerNombre(p.solicitante_nombre)}, te escribimos de la ${d.organismo} por el pedido N° ${p.numero} («${p.titulo}», ${lugar(d)}, ${cuando(p)}).`;
  const ver = `Podés ver cómo va en: ${d.seguimiento}`;
  const asunto = `Pedido N° ${p.numero}: ${p.titulo}`;
  const contra = p.contra_exenta ? "" : (p.contra_detalle ?? "").trim();
  const partes: string[] = [hola];

  switch (p.estado) {
    case "pendiente":
    case "evaluacion":
      partes.push(
        p.responder_antes
          ? `Lo recibimos y lo estamos evaluando. Te respondemos antes del ${diaCorto(p.responder_antes)}.`
          : "Lo recibimos y lo estamos evaluando.",
      );
      break;
    case "viable":
      partes.push("Se puede hacer.");
      if (contra) {
        partes.push(
          `Para confirmarlo falta firmar el convenio${p.convenio_vence ? ` antes del ${diaCorto(p.convenio_vence)}` : ""}${
            d.lugar_convenio ? ` en ${d.lugar_convenio}` : ""
          }.`,
        );
        partes.push(`Como contraprestación se pide: ${contra}`);
        if (p.contra_entrega_vence) partes.push(`Se entrega hasta el ${diaCorto(p.contra_entrega_vence)}.`);
      }
      break;
    case "aprobado":
      partes.push("Está aprobado. ¡Gracias!");
      if (contra && !p.contra_entregada) {
        partes.push(
          `Te recordamos la contraprestación: ${contra}${
            p.contra_entrega_vence ? ` (hasta el ${diaCorto(p.contra_entrega_vence)})` : ""
          }.`,
        );
      }
      break;
    case "inviable":
      partes.push("Lamentablemente no lo podemos hacer en esa fecha.");
      if (p.motivo) partes.push(`Motivo: ${p.motivo.trim()}`);
      if (p.alternativa) partes.push(`Te proponemos: ${p.alternativa.trim()}`);
      break;
    case "cancelado":
      partes.push("El pedido quedó cancelado.");
      if (p.motivo) partes.push(`Motivo: ${p.motivo.trim()}`);
      break;
  }
  partes.push(ver);
  return { asunto, texto: partes.join("\n\n") };
}

/** Recordatorio de firma o de entrega. */
export function recordatorio(p: Pedido, d: Datos, que: "convenio" | "entrega"): string {
  const hola = `Hola ${primerNombre(p.solicitante_nombre)}, te escribimos de la ${d.organismo} por el pedido N° ${p.numero} («${p.titulo}», ${cuando(p)}).`;
  if (que === "convenio") {
    return [
      hola,
      `Te recordamos que para confirmarlo falta firmar el convenio${
        p.convenio_vence ? ` antes del ${diaCorto(p.convenio_vence)}` : ""
      }${d.lugar_convenio ? ` en ${d.lugar_convenio}` : ""}.`,
      d.seguimiento,
    ].join("\n\n");
  }
  return [
    hola,
    `Te recordamos la contraprestación: ${(p.contra_detalle ?? "").trim()}${
      p.contra_entrega_vence ? ` (hasta el ${diaCorto(p.contra_entrega_vence)})` : ""
    }.`,
    d.seguimiento,
  ].join("\n\n");
}

/** Aviso al responsable de un taller o actividad que se pisa con el evento. */
export function mensajeTaller(
  a: Pick<Actividad, "nombre" | "responsable_nombre">,
  p: Pedido,
  d: Datos,
  fechas: string[],
): string {
  const dias = fechas.length ? fechas.map(diaCorto).join(", ") : diaCorto(p.fecha_desde);
  return [
    `Hola ${primerNombre(a.responsable_nombre ?? "")}, te escribimos de la ${d.organismo}.`.replace("Hola ,", "Hola,"),
    `Te avisamos que ${dias} de ${p.hora_inicio} a ${p.hora_fin} ${lugar(d)} va a estar ocupado por un evento («${p.titulo}»). En ese horario «${a.nombre}» no se va a poder hacer ahí.`,
    "Cualquier duda, avisanos.",
  ].join("\n\n");
}
