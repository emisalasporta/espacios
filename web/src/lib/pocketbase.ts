/**
 * Cliente de PocketBase compartido por toda la plataforma.
 *
 * Publicado, le habla a LA MISMA dirección desde la que se abrió la pantalla
 * (PocketBase sirve pantallas y datos juntos). Programando con `npm run dev`
 * se usa PUBLIC_POCKETBASE_URL del archivo web/.env.
 */
import PocketBase from "pocketbase";

const url =
  import.meta.env.PUBLIC_POCKETBASE_URL ||
  (typeof window !== "undefined" ? window.location.origin : "http://127.0.0.1:8090");

export const pb = new PocketBase(url);

export type Rol = "admin" | "director" | "equipo" | "responsable" | "autoridad" | "integracion";

export type Usuario = {
  id: string;
  email: string;
  nombre: string;
  rol: Rol;
  telefono?: string;
  activo: boolean;
  debe_cambiar_clave?: boolean;
  id_externo?: string;
  created: string;
  updated: string;
};

export type Sede = {
  id: string;
  nombre: string;
  direccion?: string;
  telefono?: string;
  notas?: string;
  activa: boolean;
  orden?: number;
  id_externo?: string;
};

export type Espacio = {
  id: string;
  sede: string;
  nombre: string;
  tipo: string;
  capacidad?: number;
  caracteristicas: string[];
  responsables: string[];
  valor_hora?: number;
  notas?: string;
  activo: boolean;
  en_formulario: boolean;
  orden?: number;
  id_externo?: string;
  expand?: { sede?: Sede; responsables?: Usuario[] };
};

export type Actividad = {
  id: string;
  espacio: string;
  nombre: string;
  area?: string;
  dias: string[];
  hora_inicio: string;
  hora_fin: string;
  desde?: string;
  hasta?: string;
  responsable_nombre?: string;
  responsable_telefono?: string;
  activa: boolean;
};

export type Bloqueo = {
  id: string;
  titulo: string;
  espacios: string[];
  desde: string;
  hasta: string;
  hora_inicio?: string;
  hora_fin?: string;
  motivo?: string;
  creado_por?: string;
  expand?: { espacios?: Espacio[]; creado_por?: Usuario };
};

export type Institucion = {
  id: string;
  nombre: string;
  tipo?: string;
  contacto_nombre?: string;
  telefono?: string;
  email?: string;
  notas?: string;
  id_externo?: string;
};

export type EstadoPedido = "pendiente" | "evaluacion" | "viable" | "aprobado" | "inviable" | "cancelado";

export type Pedido = {
  id: string;
  numero: number;
  codigo: string;
  institucion: string;
  institucion_nombre: string;
  solicitante_nombre: string;
  solicitante_telefono?: string;
  solicitante_email?: string;
  solicitante_cargo?: string;
  titulo: string;
  tipo_evento?: string;
  descripcion?: string;
  espacio: string;
  fecha_desde: string;
  fecha_hasta: string;
  hora_inicio: string;
  hora_fin: string;
  armado: boolean;
  armado_fecha?: string;
  armado_hora_inicio?: string;
  armado_hora_fin?: string;
  asistentes?: number;
  cobra_entrada?: boolean;
  necesidades: string[];
  necesidades_detalle?: string;
  origen: "formulario" | "carga_manual";
  pedido_por?: string;
  cargado_por?: string;
  estado: EstadoPedido;
  asignado_a?: string;
  responder_antes?: string;
  dias_al_entrar?: number;
  estado_desde?: string;
  avisado: boolean;
  avisado_en?: string;
  avisado_por?: string;
  motivo?: string;
  alternativa?: string;
  contra_detalle?: string;
  contra_valor?: number;
  contra_exenta?: boolean;
  contra_exenta_motivo?: string;
  contra_exenta_pedida_por?: string;
  convenio_vence?: string;
  convenio_firmado?: boolean;
  convenio_firmado_en?: string;
  contra_entrega_vence?: string;
  contra_entregada?: boolean;
  contra_entregada_en?: string;
  conflicto_motivo?: string;
  talleres_avisados?: string[];
  notas_internas?: string;
  created: string;
  updated: string;
  expand?: { espacio?: Espacio; institucion?: Institucion; asignado_a?: Usuario };
};

export type Tarea = {
  id: string;
  pedido: string;
  titulo: string;
  responsable?: string;
  vence?: string;
  estado: "por_hacer" | "en_proceso" | "hecha";
  created: string;
  expand?: { pedido?: Pedido; responsable?: Usuario };
};

export type Config = {
  id: string;
  organismo: string;
  contacto_telefono?: string;
  contacto_email?: string;
  lugar_convenio?: string;
  dias_anticipacion: number;
  dias_habiles_respuesta: number;
  dias_firma_convenio: number;
  dias_entrega_antes: number;
  feriados: string[];
  sugerencias_contra: Record<string, string>;
};

export type LineaHistorial = {
  id: string;
  quien?: string;
  quien_nombre: string;
  accion: "crear" | "editar" | "borrar" | "ingreso" | "estado";
  seccion: string;
  registro?: string;
  pedido?: string;
  resumen: string;
  cambios?: Record<string, { antes: string; despues: string }> | null;
  created: string;
};

/** Un renglón del calendario (lo arma el servidor en /api/espacios/agenda). */
export type ItemAgenda = {
  tipo: "pedido" | "armado" | "actividad" | "bloqueo";
  id: string;
  numero?: number;
  espacio: string;
  fecha: string;
  desde: string;
  hasta: string;
  titulo: string;
  detalle?: string;
  estado?: string;
};

export type Conflicto = {
  tipo: "pedido" | "actividad" | "bloqueo";
  id: string;
  titulo: string;
  estado?: string;
  fecha: string;
  desde: string;
  hasta: string;
  extra?: { responsable_nombre?: string; responsable_telefono?: string; area?: string; numero?: number; institucion?: string; motivo?: string };
};

export type Disponibilidad = {
  estado: "libre" | "condicionada" | "bloqueada";
  mensaje: string;
  dias_faltan: number;
  anticipacion_ok: boolean;
  dias_anticipacion: number;
  conflictos?: Conflicto[];
  frenan?: number;
};
