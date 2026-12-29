/**
 * Sesión y permisos.
 *
 * Los permisos se aplican DOS veces, a propósito:
 *   1. En el servidor (reglas de las collections y ganchos). Es la barrera real.
 *   2. Acá, solo para no mostrar botones que después el servidor rechaza.
 *
 * Roles:
 *   admin        todo, incluidos los usuarios
 *   director     todo lo operativo, configuración, espacios, reabrir y borrar
 *   equipo       evalúa, carga, avisa, controla
 *   mesa         mesa de entrada: carga pedidos y dice cómo van
 *   responsable  ve sus espacios y carga sus actividades fijas
 *   autoridad    ve todo, no cambia nada
 *   integracion  cuenta de servicio (no usa las pantallas)
 */
import { pb, type Rol, type Usuario } from "./pocketbase";

const PREFIJO = "espacios_";

export function usuarioActual(): Usuario | null {
  if (!pb.authStore.isValid || !pb.authStore.record) return null;
  return pb.authStore.record as unknown as Usuario;
}

export function rolActual(): Rol | null {
  return usuarioActual()?.rol ?? null;
}

const en = (lista: Rol[]) => {
  const r = rolActual();
  return !!r && lista.includes(r);
};

/** Evalúa, carga y cambia pedidos. */
export const puedeGestionar = () => en(["admin", "director", "equipo"]);
/** Carga pedidos que llegan por nota, teléfono o en persona. */
export const puedeCargar = () => en(["admin", "director", "equipo", "mesa"]);
/** Espacios, sedes, configuración, reabrir y borrar. */
export const esDireccion = () => en(["admin", "director"]);
/** Usuarios. */
export const esAdmin = () => en(["admin"]);
/** Ve todos los pedidos (aunque no los cambie). */
export const veTodo = () => en(["admin", "director", "equipo", "autoridad"]);
/** Puede abrir la lista de pedidos (la mesa, sin las contraprestaciones). */
export const vePedidos = () => en(["admin", "director", "equipo", "autoridad", "mesa"]);
export const esMesa = () => en(["mesa"]);
export const esResponsable = () => en(["responsable"]);

export const NOMBRE_ROL: Record<Rol, string> = {
  admin: "Administrador",
  director: "Dirección",
  equipo: "Equipo de préstamos",
  mesa: "Mesa de entrada",
  responsable: "Responsable de espacio",
  autoridad: "Autoridad (solo mira)",
  integracion: "Integración (cuenta de servicio)",
};

export const AYUDA_ROL: Record<Rol, string> = {
  admin: "Todo, incluidos los usuarios.",
  director: "Todo lo operativo: espacios, configuración, reabrir y borrar eventos.",
  equipo: "Evalúa los eventos, avisa a las instituciones y controla comodatos, contraprestaciones y tareas.",
  mesa: "Carga los eventos que llegan por nota o en persona y dice cómo van. No ve contraprestaciones ni necesidades.",
  responsable: "Ve el calendario, carga las actividades fijas de sus espacios, lo que falta en su sede y cómo devolvieron el lugar.",
  autoridad: "Ve todo, no cambia nada.",
  integracion: "Para conectar esta plataforma con otro sistema. Solo lectura.",
};

/**
 * Saca de la pantalla lo que esta persona no puede usar. Se marca en el HTML
 * con data-solo="gestion" | "carga" | "pedidos" | "direccion" | "admin" | "todo" | "responsable".
 */
export function aplicarPermisos(raiz: ParentNode = document): void {
  const permitido: Record<string, boolean> = {
    gestion: puedeGestionar(),
    carga: puedeCargar(),
    pedidos: vePedidos(),
    direccion: esDireccion(),
    admin: esAdmin(),
    todo: veTodo(),
    responsable: esResponsable(),
  };
  raiz.querySelectorAll<HTMLElement>("[data-solo]").forEach((el) => {
    const claves = (el.dataset.solo ?? "").split(/\s+/).filter(Boolean);
    if (claves.length && !claves.some((c) => permitido[c])) el.remove();
  });
}

export async function ingresar(email: string, password: string): Promise<Usuario> {
  const r = await pb.collection("usuarios").authWithPassword<Usuario>(email.trim().toLowerCase(), password);
  return r.record;
}

export function salir(): void {
  pb.authStore.clear();
  window.location.href = "/login/";
}

export const LARGO_MINIMO_CLAVE = 10;

export function debeCambiarClave(): boolean {
  return usuarioActual()?.debe_cambiar_clave === true;
}

/** Al principio de toda página interna: sin sesión, al login. */
export function requiereSesion(): boolean {
  if (typeof window === "undefined") return false;
  if (!pb.authStore.isValid) {
    const aca = window.location.pathname + window.location.search;
    window.location.href = `/login/?volver=${encodeURIComponent(aca)}`;
    return false;
  }
  if (debeCambiarClave()) {
    window.location.href = "/cambiar-clave/";
    return false;
  }
  return true;
}

/**
 * Vuelve a pedir el usuario al servidor cada 5 minutos (por si le cambiaron
 * el rol o lo dieron de baja). La sesión SOLO se cierra si el servidor dice
 * que el token no vale (401/403): un corte de conexión no saca a nadie.
 */
export async function sincronizarSesion(): Promise<void> {
  if (typeof window === "undefined" || !pb.authStore.isValid) return;
  const CLAVE = PREFIJO + "ultimo_refresh";
  const ahora = Date.now();
  if (ahora - Number(sessionStorage.getItem(CLAVE) ?? 0) < 5 * 60 * 1000) return;
  const antes = rolActual();
  try {
    await pb.collection("usuarios").authRefresh();
    sessionStorage.setItem(CLAVE, String(ahora));
  } catch (e) {
    const codigo = (e as { status?: number })?.status;
    if (codigo === 401 || codigo === 403) {
      pb.authStore.clear();
      window.location.href = "/login/";
    }
    return;
  }
  const RECARGA = PREFIJO + "recarga_rol";
  if (antes !== rolActual()) {
    if (!sessionStorage.getItem(RECARGA)) {
      sessionStorage.setItem(RECARGA, "1");
      window.location.reload();
    }
  } else sessionStorage.removeItem(RECARGA);
}

/** Preferencias guardadas en este navegador (paneles ocultos, filtros). */
export function preferencia<T>(clave: string, porDefecto: T): T {
  try {
    const v = localStorage.getItem(PREFIJO + clave);
    return v === null ? porDefecto : (JSON.parse(v) as T);
  } catch {
    return porDefecto;
  }
}
export function guardarPreferencia(clave: string, valor: unknown): void {
  try {
    localStorage.setItem(PREFIJO + clave, JSON.stringify(valor));
  } catch {
    /* modo privado: no pasa nada */
  }
}
