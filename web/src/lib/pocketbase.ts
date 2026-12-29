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

export type Rol = "admin" | "director" | "equipo" | "mesa" | "responsable" | "autoridad" | "integracion";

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
  encargado_nombre?: string;
  encargado_telefono?: string;
  encargado_email?: string;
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

/** Un día de la semana con un horario distinto del general. */
export type HorarioDia = { dia: string; hora_inicio: string; hora_fin: string };
/** Un tramo en que la actividad no se hace. */
export type Receso = { desde: string; hasta: string };

export type Actividad = {
  id: string;
  /** El primero de `espacios`. */
  espacio: string;
  espacios?: string[];
  usos?: UsoEspacio[];
  horarios?: HorarioDia[];
  recesos?: Receso[];
  nombre: string;
  /** Quién la da, si no es de la Secretaría. */
  institucion?: string;
  /** Si salió de un pedido aprobado: se cambia desde ahí. */
  pedido?: string;
  disciplina?: string;
  dirigida?: string;
  asistentes?: number;
  responsable_email?: string;
  contacto2_nombre?: string;
  contacto2_telefono?: string;
  necesidades?: string[];
  necesidades_detalle?: string;
  cobra_entrada?: boolean;
  valor_entrada?: number;
  descripcion?: string;
  expand?: { institucion?: Institucion };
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

/** Un día suelto de un evento, con su horario. */
export type FechaSuelta = { fecha: string; hora_inicio: string; hora_fin: string };
/** Qué se hace en uno de los espacios del evento y su horario, si es otro. */
export type UsoEspacio = { espacio: string; que?: string; hora_inicio?: string; hora_fin?: string };

export type EstadoPedido = "pendiente" | "evaluacion" | "aprobado" | "en_proceso" | "finalizado" | "completado" | "inviable";

/** Algo de lo que se pide a cambio, copiado de las necesidades al elegirlo. */
export type ItemContra = {
  necesidad?: string;
  sede?: string;
  nombre: string;
  cantidad: number;
  valor?: number;
  inventariable?: boolean;
  codigo?: string;
};

export type Clase = "evento" | "actividad";

export type Pedido = {
  id: string;
  /** Un evento o una actividad de todas las semanas. */
  clase?: Clase;
  area?: string;
  disciplina?: string;
  dirigida?: string;
  contacto2_nombre?: string;
  contacto2_telefono?: string;
  /** En una actividad: los días con otro horario y los recesos. */
  horarios?: HorarioDia[];
  recesos?: Receso[];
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
  /** El primero de `espacios`. */
  espacio: string;
  /** Todos los que usa, de una misma sede. */
  espacios?: string[];
  usos?: UsoEspacio[];
  fecha_desde: string;
  fecha_hasta: string;
  /** Días sueltos. Si hay, mandan sobre el resto de las fechas. */
  fechas?: FechaSuelta[];
  /** Días que no van, en algo corrido o semanal. */
  sin_fechas?: string[];
  /** Si se repite cada semana: qué días. Vacío: todos los corridos. */
  dias_semana?: string[];
  /** Cuándo llegó la nota (de ahí corren los plazos). */
  recibido_el?: string;
  hora_inicio: string;
  hora_fin: string;
  armado: boolean;
  armado_fecha?: string;
  armado_hora_inicio?: string;
  armado_hora_fin?: string;
  asistentes?: number;
  cobra_entrada?: boolean;
  valor_entrada?: number;
  riesgo?: boolean;
  requisitos_previos?: string;
  nota?: string[];
  se_bajo?: boolean;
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
  contra_items?: ItemContra[];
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
  seguro_vence?: string;
  seguro_presentado?: boolean;
  seguro_presentado_en?: string;
  seguro_detalle?: string;
  seguro_no_va?: boolean;
  devolucion?: "" | "bien" | "con_danos";
  devolucion_en?: string;
  devolucion_detalle?: string;
  devolucion_por?: string;
  danos_resueltos?: boolean;
  danos_vence?: string;
  conflicto_motivo?: string;
  talleres_avisados?: string[];
  notas_internas?: string;
  created: string;
  updated: string;
  expand?: { espacio?: Espacio; institucion?: Institucion; asignado_a?: Usuario };
};

export type Necesidad = {
  id: string;
  /** Vacío: es para el depósito central. */
  sede?: string;
  nombre: string;
  /** variable: hace falta ya. fija: se consume siempre. */
  clase: "variable" | "fija";
  prioridad?: string;
  cantidad?: number;
  valor?: number;
  inventariable?: boolean;
  codigo_inventario?: string;
  detalle?: string;
  recibido?: number;
  cubierta?: boolean;
  cubierta_en?: string;
};

export type Recibido = {
  id: string;
  pedido?: string;
  sede?: string;
  nombre: string;
  cantidad: number;
  valor?: number;
  inventariable?: boolean;
  codigo_inventario?: string;
  fecha?: string;
  de_quien?: string;
};

export type Tarea = {
  id: string;
  pedido?: string;
  titulo: string;
  responsable?: string;
  vence?: string;
  estado: "por_hacer" | "en_proceso" | "hecha";
  created: string;
  expand?: { pedido?: Pedido; responsable?: Usuario };
};

export type OpcionNecesidad = { clave: string; nombre: string; activa?: boolean };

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
  necesidades: OpcionNecesidad[];
  listas: Listas;
  condiciones?: string;
  comodato_texto?: string;
  comodato_revisado?: boolean;
  comodato_inventariables?: boolean;
  dias_aviso: number;
  dias_seguro_antes: number;
  porcentaje_contra: number;
  porcentajes_contra?: Record<string, number>;
  dias_danos: number;
  correo_avisos?: string;
  resumen_semanal?: boolean;
};

/** Las listas que se editan en Configuración › Listas. */
export type NombreLista = "tipo_evento" | "tipo_institucion" | "tipo_espacio" | "caracteristicas" | "disciplina" | "area" | "prioridad";
export type Listas = Record<NombreLista, OpcionNecesidad[]>;

export type Deuda = { id: string; codigo: string; titulo: string; institucion: string; fecha: string; debe: string };
export type Antecedentes = { cumplidos: number; deudas: Deuda[] };

/** Lo que arma el servidor para la ficha de un pedido. */
export type Ayuda = {
  /** null: la respuesta se da por teléfono, no por escrito. */
  mensaje: { asunto: string; texto: string } | null;
  recordar: { convenio?: string; seguro?: string; entrega?: string };
  seguimiento: string;
  correo_activo: boolean;
  correos: { tipo: string; para: string; asunto: string; estado: "en_cola" | "enviado" | "fallo"; created: string }[];
  antecedentes: Antecedentes;
  institucion_tipo: string;
  /** Bienes con número de inventario que van en el comodato. */
  inventariables: string[];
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
  clase?: Clase;
  /** En una actividad: el pedido del que salió, si salió de uno. */
  pedido?: string;
  espacio: string;
  fecha: string;
  desde: string;
  hasta: string;
  titulo: string;
  detalle?: string;
  estado?: string;
  /** Qué se hace en ese espacio, si el evento usa varios. */
  que?: string;
};

export type Conflicto = {
  tipo: "pedido" | "actividad" | "bloqueo";
  id: string;
  titulo: string;
  estado?: string;
  espacio?: string;
  fecha: string;
  desde: string;
  hasta: string;
  extra?: { clase?: Clase; pedido?: string; responsable_nombre?: string; responsable_telefono?: string; area?: string; numero?: number; institucion?: string; motivo?: string; recibido?: string };
};

export type Disponibilidad = {
  estado: "libre" | "condicionada" | "bloqueada";
  mensaje: string;
  dias_faltan: number;
  anticipacion_ok: boolean;
  dias_anticipacion: number;
  /** Con más de un espacio o de un día: cuáles se pisan y qué días. */
  cuales?: { espacio: string; nombre: string; estado: "condicionada" | "bloqueada"; fechas: string[] }[];
  conflictos?: Conflicto[];
  frenan?: number;
};
