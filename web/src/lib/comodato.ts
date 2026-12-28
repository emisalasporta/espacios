/**
 * Completa el modelo de comodato con los datos de un pedido. El modelo se
 * edita en Configuración; acá solo se reemplazan las palabras entre llaves.
 */
import type { Config, Pedido } from "./pocketbase";
import { codigoCorto } from "./catalogos";
import { cuando, diaCorto } from "./mensajes";

/** Las palabras que se pueden usar en el modelo, con lo que ponen. */
export const PALABRAS: Record<string, string> = {
  organismo: "la Secretaría",
  institucion: "quién pide",
  responsable: "quién firma",
  telefono: "su teléfono",
  espacio: "el espacio",
  sede: "la sede",
  evento: "el nombre del evento",
  cuando: "los días y el horario",
  armado: "el día de armado, si hay",
  personas: "cuántas personas",
  inventariables: "los bienes con número de inventario, si se decidió nombrarlos",
  codigo: "el código del pedido",
  anio: "el año",
};

export function completarComodato(cfg: Config, p: Pedido, espacio: string, sede: string, hoy: string): string {
  const bienes = (p.contra_items ?? []).filter((i) => i.inventariable);
  const datos: Record<string, string> = {
    organismo: `la ${cfg.organismo}`,
    institucion: p.institucion_nombre,
    responsable: p.solicitante_nombre,
    telefono: p.solicitante_telefono || "____________________",
    espacio,
    sede,
    evento: p.titulo,
    cuando: cuando(p),
    armado:
      p.armado && p.armado_fecha ? `Puede entrar a armar el ${diaCorto(p.armado_fecha)}, de ${p.armado_hora_inicio || "08:00"} a ${p.armado_hora_fin || "20:00"}.` : "",
    personas: p.asistentes ? `${p.asistentes} personas` : "____________________",
    inventariables:
      cfg.comodato_inventariables && bienes.length ? `Forman parte de la contraprestación estos bienes inventariables: ${bienes.map((i) => `${i.cantidad} ${i.nombre}`).join(", ")}.` : "",
    codigo: codigoCorto(p.numero),
    anio: hoy.slice(0, 4),
  };
  return (cfg.comodato_texto ?? "").replace(/\{(\w+)\}/g, (todo, k: string) => (k in datos ? datos[k] : todo)).replace(/[ \t]+$/gm, "");
}
