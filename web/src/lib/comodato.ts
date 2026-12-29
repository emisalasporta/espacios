/**
 * Completa el modelo de comodato con los datos de un pedido. El modelo se
 * edita en Configuración; acá solo se reemplazan las palabras entre llaves.
 */
import type { Config, Pedido } from "./pocketbase";
import { codigoCorto, nombreDe, DISCIPLINAS, TIPOS_EVENTO } from "./catalogos";
import { cuando, diaCorto } from "./mensajes";

/** Las palabras que se pueden usar en el modelo, con lo que ponen. */
export const PALABRAS: Record<string, string> = {
  organismo: "la Secretaría",
  institucion: "quién pide",
  responsable: "quién firma",
  telefono: "su teléfono",
  espacio: "el espacio (o los espacios, con lo que hacen en cada uno)",
  sede: "la sede",
  evento: "el nombre del evento o de la actividad",
  tipo: "el tipo de evento (deportivo, cultural…) o la disciplina",
  cuando: "los días y el horario",
  armado: "el día de armado, si hay",
  personas: "cuántas personas",
  inventariables: "los bienes con número de inventario, si se decidió nombrarlos",
  codigo: "el código del evento",
  anio: "el año",
};

/** En un contrato la fecha lleva el año: "12/09" → "12/09/2026". */
function conAnio(texto: string, fechas: (string | undefined)[]): string {
  for (const f of new Set(fechas.filter(Boolean) as string[])) texto = texto.replaceAll(`${f.slice(8, 10)}/${f.slice(5, 7)}`, (m, i: number, todo: string) => (todo[i + 5] === "/" ? m : `${m}/${f.slice(0, 4)}`));
  return texto;
}

export function completarComodato(cfg: Config, p: Pedido, espacio: string, sede: string, hoy: string, bienes: string[] = []): string {
  const datos: Record<string, string> = {
    organismo: `la ${cfg.organismo}`,
    institucion: p.institucion_nombre,
    responsable: p.solicitante_nombre,
    telefono: p.solicitante_telefono || "____________________",
    espacio,
    sede,
    evento: p.titulo,
    tipo: (p.clase === "actividad" ? nombreDe(DISCIPLINAS, p.disciplina) : nombreDe(TIPOS_EVENTO, p.tipo_evento)).toLowerCase(),
    cuando: conAnio(cuando(p), [p.fecha_desde, p.fecha_hasta, ...(p.fechas ?? []).map((x) => x.fecha), ...(p.sin_fechas ?? []), ...(p.recesos ?? []).flatMap((r) => [r.desde, r.hasta])]),
    armado:
      p.armado && p.armado_fecha ? `Puede entrar a armar el ${conAnio(diaCorto(p.armado_fecha), [p.armado_fecha])}, de ${p.armado_hora_inicio || "08:00"} a ${p.armado_hora_fin || "20:00"}.` : "",
    personas: p.asistentes ? `${p.asistentes} personas` : "____________________",
    inventariables:
      cfg.comodato_inventariables && bienes.length ? `Como contraprestación, la Institución entrega estos bienes, que pasan al inventario de la Secretaría: ${bienes.join(", ")}.` : "",
    codigo: codigoCorto(p.numero),
    anio: hoy.slice(0, 4),
  };
  return (cfg.comodato_texto ?? "").replace(/\{(\w+)\}/g, (todo, k: string) => (k in datos ? datos[k] : todo)).replace(/[ \t]+$/gm, "");
}
