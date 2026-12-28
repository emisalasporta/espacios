/**
 * Teléfonos, enlaces y avisos a los profes. Los mensajes a la institución los
 * arma el servidor (pb_hooks/lib_mensajes.js): son los mismos del correo
 * automático. Funciones puras: se prueban sin pantalla.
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

const ORDEN_DIA = ["lun", "mar", "mie", "jue", "vie", "sab", "dom"];
const PLURAL: Record<string, string> = { lun: "lunes", mar: "martes", mie: "miércoles", jue: "jueves", vie: "viernes", sab: "sábados", dom: "domingos" };

/** ["jue","mar"] → "martes y jueves" */
export function diasEnPalabras(dias: string[]): string {
  const l = ORDEN_DIA.filter((d) => dias.includes(d)).map((d) => PLURAL[d]);
  return l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} y ${l[l.length - 1]}`;
}

/** Para las listas: "sábado 12/09" o "martes y jueves desde el martes 02/03". */
export function diaDeLista(p: Pick<Pedido, "fecha_desde" | "dias_semana">): string {
  return p.dias_semana?.length ? `${diasEnPalabras(p.dias_semana)} desde el ${diaCorto(p.fecha_desde)}` : diaCorto(p.fecha_desde);
}

/** Fecha del evento en palabras: "el sábado 12/09", "del viernes 11/09 al domingo 13/09" o "los martes, del … al …". */
export function cuando(p: Pick<Pedido, "fecha_desde" | "fecha_hasta" | "hora_inicio" | "hora_fin" | "dias_semana">): string {
  if (p.dias_semana?.length)
    return `los ${diasEnPalabras(p.dias_semana)}, del ${diaCorto(p.fecha_desde)} al ${diaCorto(p.fecha_hasta)}, de ${p.hora_inicio} a ${p.hora_fin}`;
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

/** Enlace para llamar desde el teléfono, o "" si no hay número. */
export function enlaceLlamar(telefono?: string | null): string {
  const t = String(telefono ?? "").replace(/[^\d+]/g, "");
  return t.length >= 6 ? `tel:${t}` : "";
}

export type Datos = {
  organismo: string;
  espacio: string;
  sede?: string;
};

function primerNombre(nombre: string): string {
  return (nombre || "").trim().split(/\s+/)[0] || "";
}

function lugar(d: Datos): string {
  return d.sede ? `${d.espacio} (${d.sede})` : d.espacio;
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
