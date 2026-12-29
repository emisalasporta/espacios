/**
 * Cuentas del Inicio: qué hay que mirar hoy. Son funciones puras (reciben los
 * datos y la fecha de hoy) para poder probarlas sin pantalla ni servidor.
 *
 * Las fechas son texto "AAAA-MM-DD": comparar como texto alcanza.
 */
import type { Pedido, Tarea } from "./pocketbase";
import { CONFIRMADOS, porDecidir } from "./catalogos";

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

const DIA = ["dom", "lun", "mar", "mie", "jue", "vie", "sab"];
/** Los días en que el pedido usa el espacio, entre dos fechas. */
export function diasDe(p: Pick<Pedido, "fecha_desde" | "fecha_hasta" | "dias_semana" | "fechas" | "sin_fechas" | "recesos">, desde = p.fecha_desde, hasta = p.fecha_hasta || p.fecha_desde): string[] {
  if (p.fechas?.length) return p.fechas.map((x) => x.fecha).filter((f) => f >= desde && f <= hasta);
  const fin = p.fecha_hasta || p.fecha_desde;
  const salida: string[] = [];
  for (let f = desde > p.fecha_desde ? desde : p.fecha_desde; f <= fin && f <= hasta && salida.length < 400; f = sumarDias(f, 1)) {
    if (p.sin_fechas?.includes(f) || p.recesos?.some((r) => f >= r.desde && f <= r.hasta)) continue;
    if (!p.dias_semana?.length || p.dias_semana.includes(DIA[new Date(f + "T12:00:00Z").getUTCDay()])) salida.push(f);
  }
  return salida;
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
    .filter((p) => porDecidir(p.estado))
    .map((p) => {
      // Si el evento es antes que el plazo de respuesta, manda el evento.
      let fecha = p.responder_antes || p.fecha_desde;
      if (p.fecha_desde && p.fecha_desde < fecha) fecha = sumarDias(p.fecha_desde, -1);
      return { pedido: p, fecha, urgencia: urgenciaDe(fecha, hoy) };
    })
    .sort(porFecha);
}

/** Aprobados a los que todavía no se les contó. */
export function faltaAvisar(pedidos: Pedido[], hoy: string): Alerta[] {
  return pedidos
    .filter((p) => p.estado === "aprobado" && !p.avisado)
    .map((p) => desdeDecision(p, hoy))
    .sort((a, b) => (a.pedido.fecha_desde < b.pedido.fecha_desde ? -1 : 1));
}

/** Inviables a los que hay que llamar por teléfono. */
export function faltaLlamar(pedidos: Pedido[], hoy: string): Alerta[] {
  return pedidos
    .filter((p) => p.estado === "inviable" && !p.avisado && !p.se_bajo)
    // Un evento que ya pasó no necesita el llamado.
    .filter((p) => !(p.fecha_hasta && p.fecha_hasta < hoy))
    .map((p) => desdeDecision(p, hoy))
    .sort((a, b) => (a.pedido.fecha_desde < b.pedido.fecha_desde ? -1 : 1));
}

function desdeDecision(p: Pedido, hoy: string): Alerta {
  const fecha = diaEnCatamarca(p.estado_desde);
  // Lo que se decidió hace 2 días o más sin avisar ya está atrasado.
  return { pedido: p, fecha, urgencia: fecha && diasEntre(fecha, hoy) >= 2 ? "vencido" : "hoy" };
}

/** Aprobados a los que les falta firmar el comodato. */
export function comodatosPorFirmar(pedidos: Pedido[], hoy: string, margen = 3): Alerta[] {
  return pedidos
    .filter((p) => p.estado === "aprobado" && !p.convenio_firmado)
    .map((p) => ({ pedido: p, fecha: p.convenio_vence ?? "", urgencia: urgenciaDe(p.convenio_vence, hoy, margen) }))
    .sort(porFecha);
}

/** Seguros que vencen pronto o ya vencieron (el resto todavía no molesta). */
export function segurosPorPresentar(pedidos: Pedido[], hoy: string, margen = 5): Alerta[] {
  return pedidos
    .filter((p) => p.estado === "aprobado" && !p.seguro_presentado && !p.seguro_no_va && !!p.seguro_vence)
    .map((p) => ({ pedido: p, fecha: p.seguro_vence!, urgencia: urgenciaDe(p.seguro_vence, hoy, margen) }))
    .filter((a) => a.urgencia !== "normal")
    .sort(porFecha);
}

/** Contraprestaciones que faltan: las que vencen pronto y las que quedaron debiendo. */
export function contraPorEntregar(pedidos: Pedido[], hoy: string, margen = 5): Alerta[] {
  return pedidos
    .filter((p) => CONFIRMADOS.includes(p.estado) && p.estado !== "completado" && !p.contra_exenta && !p.contra_entregada)
    .filter((p) => !!p.contra_entrega_vence)
    .map((p) => ({ pedido: p, fecha: p.contra_entrega_vence!, urgencia: urgenciaDe(p.contra_entrega_vence, hoy, margen) }))
    .filter((a) => a.urgencia !== "normal")
    .sort(porFecha);
}

/** ¿Está dicho qué se pide a cambio (o que no se pide nada)? */
export function contraDefinida(p: Pedido): boolean {
  return !!p.contra_exenta || !!p.contra_items?.length || (p.contra_detalle ?? "").trim().length >= 3;
}

/** Qué falta para poder completar un evento que ya pasó. */
export function faltaParaCompletar(p: Pedido): string[] {
  const falta: string[] = [];
  if (!p.convenio_firmado) falta.push("firmar el comodato");
  if (!p.seguro_presentado && !p.seguro_no_va) falta.push("presentar el seguro");
  if (!p.contra_exenta && !p.contra_entregada) falta.push("recibir la contraprestación");
  if (!p.devolucion) falta.push("anotar cómo quedó el espacio");
  else if (p.devolucion === "con_danos" && !p.danos_resueltos) falta.push("resolver los daños");
  return falta;
}

/** Eventos que ya pasaron y siguen abiertos. */
export function porCerrar(pedidos: Pedido[]): Pedido[] {
  return pedidos.filter((p) => p.estado === "finalizado").sort((a, b) => (a.fecha_hasta < b.fecha_hasta ? -1 : 1));
}

/** Eventos aprobados que pasan entre hoy y los próximos `dias` días. */
export function proximos(pedidos: Pedido[], hoy: string, dias = 7): Pedido[] {
  const fin = sumarDias(hoy, dias - 1);
  return pedidos
    .filter((p) => p.estado === "aprobado" || p.estado === "en_proceso")
    .filter((p) => {
      const armado = !!p.armado && !!p.armado_fecha && p.armado_fecha >= hoy && p.armado_fecha <= fin;
      return armado || diasDe(p, hoy, fin).length > 0;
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
