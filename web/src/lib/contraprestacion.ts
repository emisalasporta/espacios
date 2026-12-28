/**
 * Cuentas de la contraprestación: cuánto vale el uso del espacio, qué se
 * puede pedir a cambio y una propuesta para no arrancar de cero. La decisión
 * siempre es del equipo. Funciones puras: se prueban sin pantalla.
 */
import type { ItemContra, Necesidad, Pedido } from "./pocketbase";
import { diasEntre } from "./alertas";

/** Horas totales del evento (sin contar el armado). */
export function horasDe(p: Pick<Pedido, "fecha_desde" | "fecha_hasta" | "hora_inicio" | "hora_fin">): number {
  const m = (h: string) => {
    const [a, b] = h.split(":").map(Number);
    return a * 60 + b;
  };
  const porDia = Math.max(0, m(p.hora_fin) - m(p.hora_inicio)) / 60;
  const dias = diasEntre(p.fecha_desde, p.fecha_hasta || p.fecha_desde) + 1;
  return Math.round(porDia * dias * 10) / 10;
}

export type Referencia = { horas: number; valorHora: number; total: number; porcentaje: number; pedir: number };

/** Lo que costaría alquilarlo y qué parte se pide a cambio. null si falta el valor por hora. */
export function referencia(
  p: Pick<Pedido, "fecha_desde" | "fecha_hasta" | "hora_inicio" | "hora_fin">,
  valorHora: number | undefined,
  porcentaje: number,
): Referencia | null {
  if (!valorHora) return null;
  const horas = horasDe(p);
  const total = Math.round(horas * valorHora);
  return { horas, valorHora, total, porcentaje, pedir: Math.round((total * porcentaje) / 100) };
}

export function totalDe(items: ItemContra[]): number {
  return items.reduce((t, i) => t + (i.valor ?? 0) * (i.cantidad || 1), 0);
}

/** Cuánto falta todavía de una necesidad. */
export function faltan(n: Necesidad): number {
  if (n.clase === "fija") return Math.max(1, n.cantidad ?? 1);
  return Math.max(0, Math.max(1, n.cantidad ?? 1) - (n.recibido ?? 0));
}

const PESO: Record<string, number> = { alta: 1, media: 2, baja: 3 };

/** Primero lo urgente, después lo de siempre por prioridad; antes lo de la sede. */
export function ordenar(lista: Necesidad[], sede = ""): Necesidad[] {
  const peso = (n: Necesidad) => (n.clase === "variable" ? 0 : (PESO[n.prioridad || "media"] ?? 2)) * 2 + (n.sede === sede ? 0 : 1);
  return [...lista].sort((a, b) => peso(a) - peso(b) || a.nombre.localeCompare(b.nombre, "es"));
}

export function itemDe(n: Necesidad, cantidad: number): ItemContra {
  return {
    necesidad: n.id,
    sede: n.sede ?? "",
    nombre: n.nombre,
    cantidad,
    valor: n.valor ?? 0,
    inventariable: !!n.inventariable,
    codigo: n.codigo_inventario ?? "",
  };
}

/**
 * Una propuesta que se acerque al valor de referencia sin pasarse: recorre las
 * necesidades en orden y suma lo que entra. Si nada entra, propone lo primero.
 */
export function proponer(lista: Necesidad[], pedir: number, sede = ""): ItemContra[] {
  const orden = ordenar(lista.filter((n) => !n.cubierta && faltan(n) > 0), sede);
  const salida: ItemContra[] = [];
  let resto = pedir;
  for (const n of orden) {
    if (!n.valor) continue;
    const cantidad = Math.min(faltan(n), Math.floor(resto / n.valor));
    if (cantidad < 1) continue;
    salida.push(itemDe(n, cantidad));
    resto -= cantidad * n.valor;
  }
  if (!salida.length && orden.length) salida.push(itemDe(orden[0], 1));
  return salida;
}

/** "2 Canilla del baño, 3 Lavandina" */
export function enPalabras(items: ItemContra[] | undefined): string {
  return (items ?? []).map((i) => `${i.cantidad} × ${i.nombre}`).join(", ");
}
