/**
 * Teléfonos, enlaces y avisos a los profes. Los mensajes a la institución los
 * arma el servidor (pb_hooks/lib_mensajes.js): son los mismos del correo
 * automático. Funciones puras: se prueban sin pantalla.
 */
import type { Actividad, HorarioDia, ItemAgenda, Pedido, UsoEspacio } from "./pocketbase";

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

/** ["a", "b", "c"] → "a, b y c" */
export function enLista(l: string[]): string {
  return l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} y ${l[l.length - 1]}`;
}

type Fechas = Pick<Pedido, "fecha_desde" | "fecha_hasta" | "hora_inicio" | "hora_fin" | "dias_semana" | "fechas" | "sin_fechas" | "horarios" | "recesos">;

/** Los días que comparten horario, juntos. */
export function porHorario(dias: string[], inicio: string, fin: string, horarios: HorarioDia[] = []): { dias: string[]; desde: string; hasta: string }[] {
  const grupos: { dias: string[]; desde: string; hasta: string }[] = [];
  for (const d of ORDEN_DIA.filter((x) => dias.includes(x))) {
    const h = horarios.find((x) => x.dia === d) ?? { hora_inicio: inicio, hora_fin: fin };
    const g = grupos.find((x) => x.desde === h.hora_inicio && x.hasta === h.hora_fin);
    if (g) g.dias.push(d);
    else grupos.push({ dias: [d], desde: h.hora_inicio, hasta: h.hora_fin });
  }
  return grupos;
}

/** El horario de una actividad fija: "lunes y miércoles de 18:00 a 20:00, viernes de 17:00 a 19:00". */
export function horarioDeActividad(a: Pick<Actividad, "dias" | "hora_inicio" | "hora_fin" | "horarios">): string {
  return porHorario(a.dias, a.hora_inicio, a.hora_fin, a.horarios).map((g) => `${diasEnPalabras(g.dias)} de ${g.desde} a ${g.hasta}`).join(", ");
}

/** "del lunes 12/07 al viernes 23/07 y el lunes 17/08" */
export function recesosEnPalabras(recesos: Pedido["recesos"]): string {
  return enLista((recesos ?? []).map((r) => (r.desde === r.hasta ? `el ${diaCorto(r.desde)}` : `del ${diaCorto(r.desde)} al ${diaCorto(r.hasta)}`)));
}

/** Para las listas: "sábado 12/09", "3 días desde el lunes 04/01" o "martes y jueves desde el martes 02/03". */
export function diaDeLista(p: Pick<Pedido, "fecha_desde" | "dias_semana" | "fechas">): string {
  if (p.fechas?.length) return `${p.fechas.length} días desde el ${diaCorto(p.fecha_desde)}`;
  return p.dias_semana?.length ? `${diasEnPalabras(p.dias_semana)} desde el ${diaCorto(p.fecha_desde)}` : diaCorto(p.fecha_desde);
}

/** Fecha del evento en palabras: "el sábado 12/09", "del viernes 11/09 al domingo 13/09" o "los martes, del … al …". */
export function cuando(p: Fechas): string {
  if (p.fechas?.length) {
    const h = (x: { hora_inicio: string; hora_fin: string }) => `de ${x.hora_inicio} a ${x.hora_fin}`;
    if (p.fechas.every((x) => h(x) === h(p.fechas![0]))) return `los días ${enLista(p.fechas.map((x) => diaCorto(x.fecha)))}, ${h(p.fechas[0])}`;
    return enLista(p.fechas.map((x) => `el ${diaCorto(x.fecha)} ${h(x)}`));
  }
  const menos = p.sin_fechas?.length ? `, menos ${enLista(p.sin_fechas.map((f) => `el ${diaCorto(f)}`))}` : "";
  if (p.dias_semana?.length) {
    const tramo = `del ${diaCorto(p.fecha_desde)} al ${diaCorto(p.fecha_hasta)}${menos}${p.recesos?.length ? `, con receso ${recesosEnPalabras(p.recesos)}` : ""}`;
    const grupos = porHorario(p.dias_semana, p.hora_inicio, p.hora_fin, p.horarios);
    // Con horario distinto según el día, cada grupo de días lleva el suyo.
    if (grupos.length > 1) return `${enLista(grupos.map((g) => `los ${diasEnPalabras(g.dias)} de ${g.desde} a ${g.hasta}`))}, ${tramo}`;
    return `los ${diasEnPalabras(p.dias_semana)}, ${tramo}, de ${grupos[0].desde} a ${grupos[0].hasta}`;
  }
  const dias =
    !p.fecha_hasta || p.fecha_hasta === p.fecha_desde
      ? `el ${diaCorto(p.fecha_desde)}`
      : `del ${diaCorto(p.fecha_desde)} al ${diaCorto(p.fecha_hasta)}`;
  return `${dias}${menos}, de ${p.hora_inicio} a ${p.hora_fin}`;
}

/** Lo mismo, pero corto cuando son muchos días sueltos o sacados. */
export function cuandoCorto(p: Fechas): string {
  if ((p.fechas?.length ?? 0) > 3) return `${p.fechas!.length} días sueltos, del ${diaCorto(p.fecha_desde)} al ${diaCorto(p.fecha_hasta)}`;
  if ((p.sin_fechas?.length ?? 0) > 2) return `${cuando({ ...p, sin_fechas: [] })} (menos ${p.sin_fechas!.length} días)`;
  // En una lista, los recesos se ven al abrirla.
  return cuando({ ...p, recesos: [] });
}

const DIA_DE = ["dom", "lun", "mar", "mie", "jue", "vie", "sab"];

/** El horario un día y en un espacio: el del espacio, el del día o el general. */
export function horarioEn(p: Fechas & Pick<Pedido, "usos">, fecha: string, espacio?: string): { desde: string; hasta: string } {
  const u = p.usos?.find((x) => x.espacio === espacio && x.hora_inicio && x.hora_fin);
  if (u) return { desde: u.hora_inicio!, hasta: u.hora_fin! };
  const f = p.fechas?.find((x) => x.fecha === fecha);
  if (f) return { desde: f.hora_inicio, hasta: f.hora_fin };
  const d = p.horarios?.length ? p.horarios.find((x) => x.dia === DIA_DE[new Date(fecha + "T12:00:00Z").getUTCDay()]) : undefined;
  return d ? { desde: d.hora_inicio, hasta: d.hora_fin } : { desde: p.hora_inicio, hasta: p.hora_fin };
}

/** Con más de un espacio: "Cancha 1: partidos, de 09:00 a 12:00". */
export function detalleEspacios(p: Pick<Pedido, "usos">, nombre: (id: string) => string): string[] {
  return (p.usos ?? [])
    .map((u) => ({ u, partes: [u.que, u.hora_inicio && u.hora_fin ? `de ${u.hora_inicio} a ${u.hora_fin}` : ""].filter(Boolean) }))
    .filter((x) => x.partes.length)
    .map((x) => `${nombre(x.u.espacio)}: ${x.partes.join(", ")}`);
}

/** El mismo evento, el mismo día y a la misma hora en varios espacios es una sola línea. */
export function juntarEspacios(items: ItemAgenda[]): { i: ItemAgenda; lugares: string[]; usos: UsoEspacio[] }[] {
  const salida = new Map<string, { i: ItemAgenda; lugares: string[]; usos: UsoEspacio[] }>();
  for (const i of items) {
    const clave = [i.tipo, i.id, i.fecha, i.desde, i.hasta].join("|");
    const ya = salida.get(clave) ?? { i, lugares: [], usos: [] };
    ya.lugares.push(i.espacio);
    if (i.que) ya.usos.push({ espacio: i.espacio, que: i.que });
    salida.set(clave, ya);
  }
  return [...salida.values()];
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
  espacio?: string,
): string {
  const l = fechas.length ? fechas : [p.fecha_desde];
  const h = (f: string) => {
    const x = horarioEn(p, f, espacio);
    return `de ${x.desde} a ${x.hasta}`;
  };
  // Mismo horario todos los días: se dice una vez.
  const dias = l.every((f) => h(f) === h(l[0])) ? `${l.map(diaCorto).join(", ")} ${h(l[0])}` : l.map((f) => `${diaCorto(f)} ${h(f)}`).join(", ");
  return [
    `Hola ${primerNombre(a.responsable_nombre ?? "")}, te escribimos de la ${d.organismo}.`.replace("Hola ,", "Hola,"),
    `Te avisamos que ${dias} ${lugar(d)} va a estar ocupado por ${p.clase === "actividad" ? "otra actividad" : "un evento"} («${p.titulo}»). En ese horario «${a.nombre}» no se va a poder hacer ahí.`,
    "Cualquier duda, avisanos.",
  ].join("\n\n");
}
