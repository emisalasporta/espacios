/**
 * Cuentas del Inicio: qué hay que mirar hoy. Son funciones puras (reciben los
 * datos y la fecha de hoy) para poder probarlas sin pantalla ni servidor.
 *
 * Las fechas son texto "AAAA-MM-DD": comparar como texto alcanza.
 */
import type { Pedido, Tarea } from "./pocketbase";
import { DECISIONES } from "./catalogos";

export type Urgencia = "vencido" | "hoy" | "pronto" | "normal";

export type Alerta = {
  pedido: Pedido;
  /** Fecha que manda en este panel (responder antes, vence el convenio...). */
  fecha: string;
  urgencia: Urgencia;
};

export function sumarDias(dia: string, n: number): string {
  const [a, m, d] = dia.split("-").map(Number);
  const t = new Date(Date.UTC(a, m - 1, d + n));
  const p = (x: number) => String(x).padStart(2, "0");
  return `${t.getUTCFullYear()}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())}`;
}

export function diasEntre(desde: string, hasta: string): number {
  const f = (s: string) => {
    const [a, m, d] = s.split("-").map(Number);
    return Date.UTC(a, m - 1, d);
  };
  return Math.round((f(hasta) - f(desde)) / 86400000);
}

/** Un momento guardado en hora universal, como día de Catamarca (UTC−3 todo el año). */
export function diaEnCatamarca(momento?: string): string {
  if (!momento) return "";
  const t = new Date(String(momento).replace(" ", "T"));
  if (Number.isNaN(t.getTime())) return "";
  return new Date(t.getTime() - 3 * 3600000).toISOString().slice(0, 10);
}

/** "vencido" si ya pasó, "hoy", "pronto" si faltan `margen` días o menos. */
export function urgenciaDe(fecha: string | undefined, hoy: string, margen = 2): Urgencia {
  if (!fecha) return "normal";
  if (fecha < hoy) return "vencido";
  if (fecha === hoy) return "hoy";
  return diasEntre(hoy, fecha) <= margen ? "pronto" : "normal";
}

const porFecha = (a: Alerta, b: Alerta) =>
  a.fecha === b.fecha ? a.pedido.numero - b.pedido.numero : (a.fecha || "9999") < (b.fecha || "9999") ? -1 : 1;

/** Pedidos que esperan respuesta (pendientes y en evaluación), el más apurado primero. */
export function paraResponder(pedidos: Pedido[], hoy: string): Alerta[] {
  return pedidos
    .filter((p) => p.estado === "pendiente" || p.estado === "evaluacion")
    .map((p) => {
      // Si el evento es antes que el plazo de respuesta, manda el evento.
      let fecha = p.responder_antes || p.fecha_desde;
      if (p.fecha_desde && p.fecha_desde < fecha) fecha = sumarDias(p.fecha_desde, -1);
      return { pedido: p, fecha, urgencia: urgenciaDe(fecha, hoy) };
    })
    .sort(porFecha);
}

/** Pedidos con una respuesta tomada que todavía no se le contó a la institución. */
export function faltaAvisar(pedidos: Pedido[], hoy: string): Alerta[] {
  return pedidos
    .filter((p) => DECISIONES.includes(p.estado) && !p.avisado)
    // Un evento que ya pasó no necesita aviso.
    .filter((p) => !(p.fecha_hasta && p.fecha_hasta < hoy))
    .map((p) => {
      const fecha = diaEnCatamarca(p.estado_desde);
      // Lo que se decidió hace 2 días o más sin avisar ya está atrasado.
      const urgencia: Urgencia = fecha && diasEntre(fecha, hoy) >= 2 ? "vencido" : "hoy";
      return { pedido: p, fecha, urgencia };
    })
    .sort((a, b) => (a.pedido.fecha_desde < b.pedido.fecha_desde ? -1 : 1));
}

/** Viables a los que les falta firmar el convenio. */
export function conveniosPorFirmar(pedidos: Pedido[], hoy: string): Alerta[] {
  return pedidos
    .filter((p) => p.estado === "viable" && !p.contra_exenta && !p.convenio_firmado)
    .filter((p) => !(p.fecha_hasta && p.fecha_hasta < hoy))
    .map((p) => ({ pedido: p, fecha: p.convenio_vence ?? "", urgencia: urgenciaDe(p.convenio_vence, hoy, 3) }))
    .sort(porFecha);
}

/** Contraprestaciones que todavía no se entregaron (viables o aprobados). */
export function contraPorEntregar(pedidos: Pedido[], hoy: string): Alerta[] {
  return pedidos
    .filter((p) => (p.estado === "viable" || p.estado === "aprobado") && !p.contra_exenta && !p.contra_entregada)
    .filter((p) => !!p.contra_entrega_vence)
    .map((p) => ({ pedido: p, fecha: p.contra_entrega_vence!, urgencia: urgenciaDe(p.contra_entrega_vence, hoy, 3) }))
    .sort(porFecha);
}

/** Eventos aprobados que pasan entre hoy y los próximos `dias` días. */
export function proximos(pedidos: Pedido[], hoy: string, dias = 7): Pedido[] {
  const fin = sumarDias(hoy, dias - 1);
  return pedidos
    .filter((p) => p.estado === "aprobado")
    .filter((p) => {
      const ini = p.armado && p.armado_fecha && p.armado_fecha < p.fecha_desde ? p.armado_fecha : p.fecha_desde;
      return ini <= fin && p.fecha_hasta >= hoy;
    })
    .sort((a, b) => (a.fecha_desde + a.hora_inicio < b.fecha_desde + b.hora_inicio ? -1 : 1));
}

/** Tareas abiertas de una persona (o sin responsable, que son de todos). */
export function tareasAbiertas(tareas: Tarea[], usuarioId: string, hoy: string, incluirSinResponsable = true) {
  return tareas
    .filter((t) => t.estado !== "hecha")
    .filter((t) => t.responsable === usuarioId || (incluirSinResponsable && !t.responsable))
    .map((t) => ({ tarea: t, urgencia: urgenciaDe(t.vence, hoy, 1) }))
    .sort((a, b) => ((a.tarea.vence || "9999") < (b.tarea.vence || "9999") ? -1 : 1));
}

/** Para el texto chico al lado de cada alerta. */
export function textoPlazo(fecha: string, hoy: string): string {
  if (!fecha) return "";
  const d = diasEntre(hoy, fecha);
  if (d < -1) return `venció hace ${-d} días`;
  if (d === -1) return "venció ayer";
  if (d === 0) return "vence hoy";
  if (d === 1) return "vence mañana";
  return `faltan ${d} días`;
}
