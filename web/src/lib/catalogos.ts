/**
 * Los nombres que se muestran para cada opción. Los estados y los roles son
 * fijos: la plataforma funciona con ellos y son los mismos del servidor. Las
 * demás listas se editan en Configuración › Listas; lo que está acá es solo
 * el punto de partida, hasta que llegan las guardadas (ver ponerListas).
 */
import type { Clase, EstadoPedido, Listas, NombreLista, OpcionNecesidad } from "./pocketbase";

type Tono = "good" | "warn" | "bad" | "info" | "neutral";

export const ESTADOS: Record<EstadoPedido, { nombre: string; tono: Tono; ayuda: string }> = {
  pendiente: { nombre: "Pendiente", tono: "warn", ayuda: "Llegó y nadie lo empezó a mirar." },
  evaluacion: { nombre: "En evaluación", tono: "info", ayuda: "Alguien del equipo lo está mirando." },
  aprobado: { nombre: "Aprobado", tono: "good", ayuda: "Confirmado. Está en el calendario de todos." },
  en_proceso: { nombre: "En proceso", tono: "good", ayuda: "Está pasando ahora." },
  finalizado: { nombre: "Finalizado", tono: "warn", ayuda: "Ya terminó. Falta cerrar lo que quedó pendiente." },
  completado: { nombre: "Completado", tono: "neutral", ayuda: "Cumplieron con todo." },
  inviable: { nombre: "Inviable", tono: "bad", ayuda: "No se hace." },
};

export const ORDEN_ESTADOS: EstadoPedido[] = ["pendiente", "evaluacion", "aprobado", "en_proceso", "finalizado", "completado", "inviable"];

/** Mismos pasos que el servidor (PASOS en lib_pedidos.js). */
export const PASOS: Record<EstadoPedido, EstadoPedido[]> = {
  pendiente: ["evaluacion", "aprobado", "inviable"],
  evaluacion: ["pendiente", "aprobado", "inviable"],
  aprobado: ["evaluacion", "inviable"],
  en_proceso: ["inviable"],
  finalizado: ["completado", "inviable"],
  completado: ["finalizado"],
  inviable: ["evaluacion"],
};
/** Pasos que son "reabrir": solo la dirección. */
export const REABRIR: Partial<Record<EstadoPedido, EstadoPedido>> = { aprobado: "evaluacion", inviable: "evaluacion", completado: "finalizado" };
/** El evento está confirmado (o ya se hizo). */
export const CONFIRMADOS: EstadoPedido[] = ["aprobado", "en_proceso", "finalizado", "completado"];
export const porDecidir = (e: EstadoPedido) => e === "pendiente" || e === "evaluacion";

/** «E-012»: el código corto con el que se nombra y se busca un pedido. */
export function codigoCorto(numero: number | undefined): string {
  return "E-" + String(numero ?? 0).padStart(3, "0");
}

export const TIPOS_INSTITUCION: Record<string, string> = {
  club: "Club",
  liga_federacion: "Liga o federación",
  escuela_publica: "Escuela pública",
  escuela_privada: "Escuela privada",
  estado: "Organismo del Estado",
  municipio: "Municipio",
  organizacion_social: "Organización social o barrial",
  empresa: "Empresa u organizador privado",
  particular: "Particular",
  otro: "Otro",
};

export const TIPOS_EVENTO: Record<string, string> = {
  deportivo: "Deportivo",
  escolar: "Escolar",
  cultural: "Cultural",
  institucional: "Institucional",
  comunitario: "Comunitario",
  capacitacion: "Capacitación",
  evaluaciones: "Evaluaciones",
  otro: "Otro",
};

export const TIPOS_ESPACIO: Record<string, string> = {
  cancha: "Cancha",
  gimnasio: "Gimnasio",
  sum: "SUM",
  pista: "Pista",
  pileta: "Pileta",
  playon: "Playón",
  sala: "Sala",
  aire_libre: "Al aire libre",
  otro: "Otro",
};

export const CARACTERISTICAS: Record<string, string> = {
  techado: "Techado",
  iluminacion: "Iluminación",
  vestuarios: "Vestuarios",
  banos: "Baños",
  escenario: "Escenario",
  sonido: "Sonido",
  enchufes: "Enchufes",
  pantalla: "Pantalla",
  gradas: "Gradas",
  estacionamiento: "Estacionamiento",
  accesible: "Accesible",
  agua: "Agua potable",
};

/** Lo que se puede pedir (lo edita la dirección en Configuración). */
export function catalogoNecesidades(lista: OpcionNecesidad[] | undefined, incluir: string[] = []): Record<string, string> {
  return Object.fromEntries((lista ?? []).filter((n) => n.activa !== false || incluir.includes(n.clave)).map((n) => [n.clave, n.nombre]));
}

export const PRIORIDADES: Record<string, string> = { alta: "Alta", media: "Media", baja: "Baja" };

export const AREAS: Record<string, string> = {
  deporte_social: "Deporte social",
  deporte_adaptado: "Deporte adaptado",
  taller: "Taller",
  escuela_deportiva: "Escuela deportiva",
  instituto: "Instituto",
  entrenamiento: "Entrenamiento",
  otro: "Otro",
};

export const DISCIPLINAS: Record<string, string> = {
  futbol: "Fútbol",
  voley: "Vóley",
  basquet: "Básquet",
  handball: "Handball",
  newcom: "Newcom",
  hockey: "Hockey",
  atletismo: "Atletismo",
  natacion: "Natación",
  patin: "Patín",
  gimnasia: "Gimnasia",
  danza: "Danza",
  boxeo: "Boxeo",
  judo: "Judo",
  tiro: "Tiro",
  funcional: "Funcional",
  otra: "Otra",
};

/** Para nombrar lo que se pide: «el evento», «de la actividad». */
export function comoSeDice(clase?: Clase): { el: string; del: string; El: string; a: string } {
  return clase === "actividad" ? { el: "la actividad", del: "de la actividad", El: "Actividad", a: "a" } : { el: "el evento", del: "del evento", El: "Evento", a: "o" };
}

/** Cada lista editable, con todas sus opciones (también las destildadas, para leer lo ya cargado). */
const EDITABLES: Record<NombreLista, Record<string, string>> = {
  tipo_evento: TIPOS_EVENTO,
  tipo_institucion: TIPOS_INSTITUCION,
  tipo_espacio: TIPOS_ESPACIO,
  caracteristicas: CARACTERISTICAS,
  disciplina: DISCIPLINAS,
  area: AREAS,
  prioridad: PRIORIDADES,
};
const apagadas: Partial<Record<NombreLista, Set<string>>> = {};

/** Pone los nombres y el orden que se guardaron en Configuración › Listas. */
export function ponerListas(listas?: Partial<Listas> | null): void {
  for (const k of Object.keys(EDITABLES) as NombreLista[]) {
    const l = listas?.[k];
    if (!Array.isArray(l) || !l.length) continue;
    const tabla = EDITABLES[k];
    for (const c of Object.keys(tabla)) delete tabla[c];
    for (const o of l) tabla[o.clave] = o.nombre;
    apagadas[k] = new Set(l.filter((o) => o.activa === false).map((o) => o.clave));
  }
}

/** Las opciones que se ofrecen hoy (más las que ya estaban elegidas). */
export function ofrecidas(lista: NombreLista, elegidas: (string | undefined)[] = []): Record<string, string> {
  return Object.fromEntries(Object.entries(EDITABLES[lista]).filter(([k]) => !apagadas[lista]?.has(k) || elegidas.includes(k)));
}

/** Qué lugar ocupa una prioridad: 0 es la primera de la lista, la más importante. */
export function lugarDePrioridad(clave?: string): number {
  const i = Object.keys(PRIORIDADES).indexOf(clave || "");
  return i < 0 ? Object.keys(PRIORIDADES).length / 2 : i;
}

export const DIAS: Record<string, string> = {
  lun: "Lun", mar: "Mar", mie: "Mié", jue: "Jue", vie: "Vie", sab: "Sáb", dom: "Dom",
};

export const ESTADOS_TAREA: Record<string, { nombre: string; tono: Tono }> = {
  por_hacer: { nombre: "Por hacer", tono: "warn" },
  en_proceso: { nombre: "En proceso", tono: "info" },
  hecha: { nombre: "Hecha", tono: "good" },
};

/** Secciones del historial, tal como las guarda el servidor (lib_historial.js). */
export const SECCIONES: string[] = [
  "Pedidos", "Espacios", "Sedes", "Actividades fijas", "Bloqueos",
  "Instituciones", "Tareas", "Necesidades", "Usuarios", "Configuración",
];

/** En pantalla los pedidos se llaman «Eventos»; en el historial guardado siguen como «Pedidos». */
export const nombreSeccion = (s: string): string => (s === "Pedidos" ? "Eventos" : s);

/** Nombre de una opción, o la clave tal cual si no está en el catálogo. */
export function nombreDe(catalogo: Record<string, string>, clave?: string | null): string {
  if (!clave) return "";
  return catalogo[clave] ?? clave;
}

/** <option> listos para un <select>. */
export function opciones(catalogo: Record<string, string>, elegido = "", conVacio = ""): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const vacio = conVacio ? `<option value="">${esc(conVacio)}</option>` : "";
  return (
    vacio +
    Object.entries(catalogo)
      .map(([k, v]) => `<option value="${esc(k)}"${k === elegido ? " selected" : ""}>${esc(v)}</option>`)
      .join("")
  );
}

/** Casillas para una lista de opciones múltiples. */
export function casillas(nombre: string, catalogo: Record<string, string>, elegidos: string[] = []): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  return Object.entries(catalogo)
    .map(
      ([k, v]) =>
        `<label class="chk"><input type="checkbox" name="${esc(nombre)}" value="${esc(k)}"${
          elegidos.includes(k) ? " checked" : ""
        } /> ${esc(v)}</label>`,
    )
    .join("");
}

/** Horas de media en media, de 6 de la mañana a medianoche. */
export function opcionesHora(elegida = "", conVacio = "Elegí…"): string {
  const horas: string[] = [];
  for (let m = 6 * 60; m < 24 * 60; m += 30) horas.push(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
  horas.push("23:59");
  if (elegida && !horas.includes(elegida)) horas.push(elegida);
  horas.sort();
  return `<option value="">${conVacio}</option>` + horas.map((h) => `<option value="${h}"${h === elegida ? " selected" : ""}>${h}</option>`).join("");
}

export function pillEstado(estado: EstadoPedido): string {
  const e = ESTADOS[estado];
  return `<span class="pill ${e?.tono ?? "neutral"}">${e?.nombre ?? estado}</span>`;
}
