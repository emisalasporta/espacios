/**
 * Datos que usan casi todas las pantallas (configuración, sedes, espacios,
 * personas). Se piden una vez por pantalla y se reutilizan.
 */
import { ponerListas } from "./catalogos";
import { enLista } from "./mensajes";
import { pb, type Config, type Espacio, type Pedido, type Sede, type Usuario } from "./pocketbase";

let cfg: Promise<Config> | null = null;
let sedes: Promise<Sede[]> | null = null;
let espacios: Promise<Espacio[]> | null = null;
let usuarios: Promise<Usuario[]> | null = null;

export function configuracion(): Promise<Config> {
  cfg ??= pb
    .collection("esp_config")
    .getFirstListItem<Config>("", { requestKey: "cfg" })
    .then((c) => {
      ponerListas(c.listas);
      return c;
    });
  return cfg;
}

/** Con los nombres de las listas ya puestos (si fallan, se sigue con los de siempre). */
async function conListas<T>(pedido: Promise<T>): Promise<T> {
  const [r] = await Promise.all([pedido, configuracion().catch(() => null)]);
  return r;
}

export function listaSedes(): Promise<Sede[]> {
  sedes ??= conListas(pb.collection("esp_sedes").getFullList<Sede>({ sort: "orden,nombre", requestKey: "sedes" }));
  return sedes;
}

export function listaEspacios(): Promise<Espacio[]> {
  espacios ??= conListas(pb.collection("esp_espacios").getFullList<Espacio>({ sort: "orden,nombre", expand: "sede", requestKey: "espacios" }));
  return espacios;
}

export function listaUsuarios(): Promise<Usuario[]> {
  usuarios ??= pb.collection("usuarios").getFullList<Usuario>({ sort: "nombre", requestKey: "usuarios" });
  return usuarios;
}

/** Olvidar lo guardado (después de editar sedes, espacios o personas). */
export function refrescar(): void {
  cfg = sedes = espacios = usuarios = null;
}

/** "Cancha 1 · Polideportivo Capital" */
export function nombreEspacio(lista: Espacio[], id: string, conSede = true): string {
  const e = lista.find((x) => x.id === id);
  if (!e) return "Espacio dado de baja";
  return conSede && e.expand?.sede ? `${e.nombre} · ${e.expand.sede.nombre}` : e.nombre;
}

/** Los espacios de un evento: "Cancha 1 y Pista · Polideportivo Capital". */
export function nombreEspacios(lista: Espacio[], p: Pick<Pedido, "espacio" | "espacios">, conSede = true): string {
  const ids = p.espacios?.length ? p.espacios : [p.espacio];
  const sede = lista.find((x) => x.id === ids[0])?.expand?.sede?.nombre;
  return enLista(ids.map((id) => nombreEspacio(lista, id, false))) + (conSede && sede ? ` · ${sede}` : "");
}

export function nombrePersona(lista: Usuario[], id?: string): string {
  if (!id) return "";
  return lista.find((u) => u.id === id)?.nombre ?? "";
}
