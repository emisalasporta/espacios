/**
 * Los nombres que se muestran para cada opción fija. Las claves son las
 * mismas que guarda el servidor (pb_migrations y pb_hooks/lib_pedidos.js):
 * si se agrega una opción allá, se agrega acá.
 */
import type { EstadoPedido } from "./pocketbase";

type Tono = "good" | "warn" | "bad" | "info" | "neutral";

export const ESTADOS: Record<EstadoPedido, { nombre: string; tono: Tono; ayuda: string }> = {
  pendiente: { nombre: "Pendiente", tono: "warn", ayuda: "Llegó y nadie lo empezó a mirar." },
  evaluacion: { nombre: "En evaluación", tono: "info", ayuda: "Alguien del equipo lo está mirando." },
  viable: { nombre: "Viable, falta convenio", tono: "info", ayuda: "Se puede hacer; falta que la institución firme el convenio." },
  aprobado: { nombre: "Aprobado", tono: "good", ayuda: "Confirmado. Entra en el calendario de todos." },
  inviable: { nombre: "No se puede", tono: "bad", ayuda: "Se le respondió que no, con el motivo." },
  cancelado: { nombre: "Cancelado", tono: "neutral", ayuda: "Lo cancelaron después de pedirlo." },
};

export const ORDEN_ESTADOS: EstadoPedido[] = ["pendiente", "evaluacion", "viable", "aprobado", "inviable", "cancelado"];

/** Mismos pasos que el servidor (PASOS en lib_pedidos.js). */
export const PASOS: Record<EstadoPedido, EstadoPedido[]> = {
  pendiente: ["evaluacion", "viable", "aprobado", "inviable", "cancelado"],
  evaluacion: ["pendiente", "viable", "aprobado", "inviable", "cancelado"],
  viable: ["evaluacion", "aprobado", "inviable", "cancelado"],
  aprobado: ["evaluacion", "cancelado"],
  inviable: ["evaluacion"],
  cancelado: ["evaluacion"],
};
export const CERRADOS: EstadoPedido[] = ["aprobado", "inviable", "cancelado"];
export const DECISIONES: EstadoPedido[] = ["viable", "aprobado", "inviable", "cancelado"];

export const TIPOS_INSTITUCION: Record<string, string> = {
  club: "Club",
  liga_federacion: "Liga o federación",
  escuela_publica: "Escuela pública",
  escuela_privada: "Escuela privada",
  estado: "Organismo del Estado",
  municipio: "Municipio",
  organizacion_social: "Organización social o barrial",
  empresa: "Empresa",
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

export const NECESIDADES: Record<string, string> = {
  sillas: "Sillas",
  mesas: "Mesas",
  sonido: "Sonido",
  escenario: "Escenario",
  electricidad: "Electricidad y enchufes",
  pantalla: "Pantalla o proyector",
  iluminacion: "Iluminación",
  vestuarios: "Vestuarios",
  banos: "Baños habilitados",
  limpieza: "Limpieza",
  seguridad: "Seguridad",
  otro: "Otros pedidos",
};

export const AREAS: Record<string, string> = {
  deporte_social: "Deporte social",
  taller: "Taller",
  escuela_deportiva: "Escuela deportiva",
  entrenamiento: "Entrenamiento",
  otro: "Otro",
};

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
  "Instituciones", "Tareas", "Usuarios", "Configuración",
];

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

export function pillEstado(estado: EstadoPedido): string {
  const e = ESTADOS[estado];
  return `<span class="pill ${e?.tono ?? "neutral"}">${e?.nombre ?? estado}</span>`;
}
