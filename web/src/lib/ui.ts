/**
 * Utilidades de interfaz: avisos, formato de fechas y textos, iconos.
 * Todo lo chico y repetido que usan varias pantallas.
 */

/* ---------- Avisos flotantes ---------- */

let contenedorToast: HTMLElement | null = null;

export function aviso(mensaje: string, tipo: "ok" | "error" = "ok"): void {
  if (typeof document === "undefined") return;
  if (!contenedorToast) {
    contenedorToast = document.createElement("div");
    contenedorToast.className = "toast";
    contenedorToast.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M5 12l5 5L20 7"/></svg><span></span>`;
    document.body.appendChild(contenedorToast);
  }
  const icono = contenedorToast.querySelector("svg")!;
  icono.innerHTML =
    tipo === "error"
      ? `<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16v.5"/>`
      : `<path d="M5 12l5 5L20 7"/>`;
  contenedorToast.classList.toggle("error", tipo === "error");
  contenedorToast.querySelector("span")!.textContent = mensaje;
  contenedorToast.classList.add("show");
  window.clearTimeout((contenedorToast as never as { _t: number })._t);
  (contenedorToast as never as { _t: number })._t = window.setTimeout(() => {
    contenedorToast?.classList.remove("show");
  }, 3200);
}

/** Traduce el error de PocketBase a algo que se entienda. */
export function mensajeDeError(e: unknown): string {
  const err = e as { message?: string; response?: { message?: string; data?: Record<string, { message?: string }> } };
  const datos = err?.response?.data;
  if (datos) {
    const campos = Object.entries(datos)
      .map(([campo, det]) => `${campo}: ${det?.message ?? "inválido"}`)
      .filter(Boolean);
    if (campos.length) return campos.join(" · ");
  }
  return err?.response?.message ?? err?.message ?? "Ocurrió un error inesperado.";
}

/* ---------- Enlaces internos ---------- */

/**
 * Arma un enlace interno del sistema. **Usar SIEMPRE esto en vez de escribir la
 * dirección a mano.**
 *
 * ⚠️ El motivo: cuando el sistema lo sirve PocketBase (que es como lo usa
 * todo el mundo), pedir `/pedidos/ficha?id=123` provoca una redirección a
 * `/pacientes/ficha/` **que descarta el `?id=123`**. La ficha queda sin saber
 * qué abrir y rebota al listado. Peor todavía: es una redirección
 * "permanente", así que el navegador la recuerda y reintentar no arregla nada.
 *
 * La solución es la barra final ANTES del signo de pregunta:
 * `/pedidos/ficha/?id=123`. Esta función la pone sola.
 */
export function enlace(ruta: string, params?: Record<string, string | undefined>): string {
  let base = ruta.startsWith("/") ? ruta : "/" + ruta;
  if (!base.endsWith("/")) base += "/";

  if (!params) return base;
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") query.set(k, v);
  }
  const texto = query.toString();
  return texto ? `${base}?${texto}` : base;
}

/* ---------- Texto ---------- */

/** Escapa HTML. Obligatorio antes de meter texto del usuario en innerHTML. */
export function esc(v: unknown): string {
  if (v === null || v === undefined) return "";
  return String(v)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** "consulta_inicial" → "Consulta inicial" */
export function legible(valor?: string | null): string {
  if (!valor) return "";
  const t = valor.replace(/_/g, " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export function iniciales(nombre?: string): string {
  const partes = (nombre ?? "").split(/\s+/).filter((p) => p.length > 1);
  return partes.slice(0, 2).map((p) => p[0]).join("").toUpperCase() || "?";
}

/** Color estable derivado del id: lo mismo siempre del mismo color. */
const COLORES = ["#3259b1", "#669e98", "#6297ce", "#222a59", "#b0469a", "#8a8f1f"];
export function colorDe(id: string): string {
  let suma = 0;
  for (let i = 0; i < id.length; i++) suma += id.charCodeAt(i);
  return COLORES[suma % COLORES.length];
}

/* ---------- Fechas ---------- */

/**
 * ⚠️ Las fechas se manejan como TEXTO, nunca convirtiéndolas con `new Date()`.
 *
 * Una fecha de un evento es un día del calendario, no un instante. Si se
 * convierte con `new Date()` puede correrse un día por el huso horario.
 *
 * Como acá una fecha es un día del calendario (no un instante), lo correcto es
 * leer los números tal cual vienen y no tocarlos.
 */

/** Separa "2026-08-18 00:00:00.000Z" en [año, mes, día]. */
function partesDeFecha(v?: string | null): [string, string, string] | null {
  if (!v) return null;
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? [m[1], m[2], m[3]] : null;
}

/** "2026-08-18 00:00:00.000Z" → "18/08/2026" */
export function fecha(v?: string | null): string {
  const p = partesDeFecha(v);
  return p ? `${p[2]}/${p[1]}/${p[0]}` : "";
}

/** Para poner dentro de un <input type="date"> (formato "2026-08-18"). */
export function fechaInput(v?: string | null): string {
  const p = partesDeFecha(v);
  return p ? `${p[0]}-${p[1]}-${p[2]}` : "";
}

/** Hoy en Argentina (no según el huso de la computadora). */
export function hoyInput(): string {
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Catamarca", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
  return p.slice(0, 10);
}

/**
 * Para momentos REALES (cuándo se guardó algo: `created`, `updated`), que
 * PocketBase guarda en hora universal. Se muestran en hora de Catamarca.
 * "2026-11-27 13:58:30.123Z" → { dia: "27/11/2026", hora: "10:58", clave: "2026-11-27" }
 * (No usar para fechas de calendario como la de un evento: esas van con `fecha`.)
 */
export function momentoLocal(v?: string | null): { dia: string; hora: string; clave: string } {
  if (!v) return { dia: "", hora: "", clave: "" };
  const d = new Date(String(v).replace(" ", "T"));
  if (Number.isNaN(d.getTime())) return { dia: "", hora: "", clave: "" };
  const partes = new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Catamarca",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(d);
  const p = (t: string) => partes.find((x) => x.type === t)?.value ?? "";
  return {
    dia: `${p("day")}/${p("month")}/${p("year")}`,
    hora: `${p("hour")}:${p("minute")}`,
    clave: `${p("year")}-${p("month")}-${p("day")}`,
  };
}

/**
 * Filtro de PocketBase para momentos reales (`created`) de un rango de días
 * de Catamarca. Un día de acá va de las 03:00 de la hora universal de ese día
 * a las 03:00 del día siguiente (Catamarca es UTC−3 todo el año).
 */
export function rangoDeMomentos(desde: string, hasta: string, campo = "created"): string {
  const partes: string[] = [];
  if (desde) partes.push(`${campo} >= "${desde} 03:00:00.000Z"`);
  if (hasta) partes.push(`${campo} < "${sumarDias(hasta, 1)} 03:00:00.000Z"`);
  return partes.join(" && ");
}


export function montoARS(n: number): string {
  return "$" + Math.abs(n).toLocaleString("es-AR");
}

/** Suma (o resta) días a una fecha "2026-08-18". */
export function sumarDias(dia: string, dias: number): string {
  const [a, m, d] = dia.split("-").map(Number);
  const t = new Date(Date.UTC(a, m - 1, d + dias));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${t.getUTCFullYear()}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())}`;
}

/** Los 7 días de la semana (lunes a domingo) que contiene la fecha dada. */
export function semanaDe(dia: string): string[] {
  const [a, m, d] = dia.split("-").map(Number);
  const t = new Date(Date.UTC(a, m - 1, d));
  // getUTCDay(): 0 = domingo. Queremos que la semana arranque el lunes.
  const desplazamiento = (t.getUTCDay() + 6) % 7;
  const lunes = sumarDias(dia, -desplazamiento);
  return Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i));
}

const DIAS_SEMANA = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const MESES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

/** "2026-08-18" → "Mar" */
export function nombreDia(dia: string): string {
  const [a, m, d] = dia.split("-").map(Number);
  const t = new Date(Date.UTC(a, m - 1, d));
  return DIAS_SEMANA[(t.getUTCDay() + 6) % 7];
}

/** "2026-08-18" → "martes 18 de agosto de 2026" */
export function fechaLarga(dia: string): string {
  const p = dia.split("-").map(Number);
  if (p.length !== 3) return "";
  const t = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  const nombres = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
  return `${nombres[(t.getUTCDay() + 6) % 7]} ${p[2]} de ${MESES[p[1] - 1]} de ${p[0]}`;
}



/** Suma (o resta) meses. Si el día no existe en el mes destino (31 → febrero),
 *  cae en el último día de ese mes en vez de saltar al mes siguiente. */
export function sumarMeses(dia: string, meses: number): string {
  const [a, m, d] = dia.split("-").map(Number);
  const destino = new Date(Date.UTC(a, m - 1 + meses, 1));
  const ultimoDia = new Date(
    Date.UTC(destino.getUTCFullYear(), destino.getUTCMonth() + 1, 0)
  ).getUTCDate();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${destino.getUTCFullYear()}-${p(destino.getUTCMonth() + 1)}-${p(Math.min(d, ultimoDia))}`;
}

/**
 * Las 6 semanas (42 días) que hacen falta para dibujar el mes completo en una
 * grilla. Arranca el lunes de la semana en la que cae el día 1, así que incluye
 * algunos días del mes anterior y del siguiente: es lo normal en un calendario.
 */
export function mesDe(dia: string): string[] {
  const [a, m] = dia.split("-").map(Number);
  const p = (n: number) => String(n).padStart(2, "0");
  const primero = `${a}-${p(m)}-01`;
  const inicio = semanaDe(primero)[0];
  return Array.from({ length: 42 }, (_, i) => sumarDias(inicio, i));
}

/** "2026-08-18" → "agosto 2026" */
export function nombreMes(dia: string): string {
  const [a, m] = dia.split("-").map(Number);
  return `${MESES[m - 1]} ${a}`;
}

/** ¿Los dos días caen en el mismo mes? (para atenuar los días de relleno) */
export function mismoMes(a: string, b: string): boolean {
  return a.slice(0, 7) === b.slice(0, 7);
}

/* ---------- Iconos (SVG en línea, sin librerías) ---------- */

export const ICONO = {
  mas: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>`,
  volver: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 18l-6-6 6-6"/></svg>`,
  guardar: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12l5 5L20 7"/></svg>`,
  deshacer: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/></svg>`,
  borrar: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>`,
  camara: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 8.5h3.2l1.6-2.4h8.4l1.6 2.4H21v11H3z"/><circle cx="12" cy="14" r="3.6"/></svg>`,
  subir: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 16V4M8 8l4-4 4 4"/><path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15"/></svg>`,
  lapiz: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 20h4l10-10-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>`,
  ojo: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="3"/></svg>`,
  alerta: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 8v5M12 16v.5"/><circle cx="12" cy="12" r="9"/></svg>`,
  candado: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4.5" y="10" width="15" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>`,
  tilde: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 12l5 5L20 7"/></svg>`,
  descargar: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M12 4v12M8 12l4 4 4-4"/><path d="M4 18v1.5A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5V18"/></svg>`,
};

/** El primer campo de un formulario que no pasa la validación, con su etiqueta y el motivo. */
export function campoInvalido(form: HTMLFormElement): { campo: HTMLElement | null; texto: string } {
  const campo =
    [...form.elements].find(
      (el): el is HTMLInputElement => "checkValidity" in el && !(el instanceof HTMLFieldSetElement) && !(el as HTMLInputElement).checkValidity(),
    ) ?? null;
  const nombre = campo?.closest(".field")?.querySelector("span")?.textContent?.replace("(opcional)", "").trim() || "un campo";
  return { campo, texto: `Revisá «${nombre}»: ${campo?.validationMessage || "falta completarlo."}` };
}
