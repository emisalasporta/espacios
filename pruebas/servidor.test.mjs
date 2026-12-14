// Pruebas del servidor completo: permisos por rol, el formulario público, el
// recorrido de un pedido, choques, historial, bandeja de salida, exportación.
// Cada prueba usa lo que dejó la anterior (es un día de trabajo simulado).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { arrancar, ADMIN, dentroDe } from "./servidor.mjs";

let S;
const T = {}; // tokens por rol
const U = {}; // usuarios por rol
const D = {}; // datos que se van creando

before(async () => {
  S = await arrancar();
});
after(() => S && S.cerrar());

const pedidoBase = (extra = {}) => ({
  institucion_nombre: "Escuela N° 123 Fray Mamerto Esquiú",
  institucion_tipo: "escuela_publica",
  solicitante_nombre: "Laura Gómez",
  solicitante_telefono: "383 4123456",
  solicitante_email: "laura@ejemplo.com",
  titulo: "Acto de fin de año",
  tipo_evento: "escolar",
  asistentes: 300,
  espacio: D.gimnasio,
  fecha_desde: dentroDe(40),
  hora_inicio: "18:00",
  hora_fin: "21:00",
  necesidades: ["sillas", "sonido"],
  ...extra,
});

/* ───────── Usuarios ───────── */

test("el primer administrador existe y tiene que cambiar la contraseña", async () => {
  const s = await S.entrar(ADMIN.email, ADMIN.clave);
  assert.equal(s.usuario.rol, "admin");
  assert.equal(s.usuario.debe_cambiar_clave, true);
  const r = await S.api("PATCH", `/api/collections/usuarios/records/${s.usuario.id}`, {
    token: s.token,
    cuerpo: { oldPassword: ADMIN.clave, password: "nuevaclave456", passwordConfirm: "nuevaclave456" },
  });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.debe_cambiar_clave, false);
  const s2 = await S.entrar(ADMIN.email, "nuevaclave456");
  T.admin = s2.token;
  U.admin = s2.usuario;
});

test("una contraseña corta se rechaza", async () => {
  const r = await S.api("POST", "/api/collections/usuarios/records", {
    token: T.admin,
    cuerpo: { email: "corta@prueba.local", nombre: "Corta", rol: "equipo", password: "123", passwordConfirm: "123" },
  });
  assert.equal(r.status, 400);
});

test("el administrador crea a cada rol y todos entran con clave provisoria", async () => {
  for (const rol of ["director", "equipo", "responsable", "autoridad", "integracion"]) {
    const email = `${rol}@prueba.local`;
    const r = await S.api("POST", "/api/collections/usuarios/records", {
      token: T.admin,
      cuerpo: { email: email.toUpperCase(), nombre: `Persona ${rol}`, rol, password: "provisoria123", passwordConfirm: "provisoria123" },
    });
    assert.equal(r.status, 200, JSON.stringify(r.datos));
    assert.equal(r.datos.activo, true);
    assert.equal(r.datos.debe_cambiar_clave, true);
    const s = await S.entrar(email, "provisoria123");
    T[rol] = s.token;
    U[rol] = s.usuario;
  }
});

test("solo el administrador crea usuarios", async () => {
  const r = await S.api("POST", "/api/collections/usuarios/records", {
    token: T.director,
    cuerpo: { email: "x@prueba.local", nombre: "X", rol: "admin", password: "provisoria123", passwordConfirm: "provisoria123" },
  });
  assert.notEqual(r.status, 200);
});

test("nadie se cambia el rol a sí mismo, pero sí la contraseña", async () => {
  let r = await S.api("PATCH", `/api/collections/usuarios/records/${U.equipo.id}`, { token: T.equipo, cuerpo: { rol: "admin" } });
  assert.notEqual(r.status, 200);
  r = await S.api("PATCH", `/api/collections/usuarios/records/${U.equipo.id}`, {
    token: T.equipo,
    cuerpo: { oldPassword: "provisoria123", password: "propiaequipo1", passwordConfirm: "propiaequipo1" },
  });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.debe_cambiar_clave, false);
  T.equipo = (await S.entrar("equipo@prueba.local", "propiaequipo1")).token;
});

test("no se puede quedar sin administrador", async () => {
  let r = await S.api("PATCH", `/api/collections/usuarios/records/${U.admin.id}`, { token: T.admin, cuerpo: { activo: false } });
  assert.equal(r.status, 400);
  assert.match(r.datos.message, /administrador/);
  r = await S.api("DELETE", `/api/collections/usuarios/records/${U.admin.id}`, { token: T.admin });
  assert.equal(r.status, 400);
});

test("un usuario desactivado no puede entrar", async () => {
  const r = await S.api("POST", "/api/collections/usuarios/records", {
    token: T.admin,
    cuerpo: { email: "baja@prueba.local", nombre: "Baja", rol: "equipo", activo: false, password: "provisoria123", passwordConfirm: "provisoria123" },
  });
  assert.equal(r.status, 200);
  await assert.rejects(S.entrar("baja@prueba.local", "provisoria123"));
});

/* ───────── Sedes y espacios ───────── */

test("el equipo no da de alta sedes; la dirección sí", async () => {
  let r = await S.api("POST", "/api/collections/esp_sedes/records", { token: T.equipo, cuerpo: { nombre: "Poli Norte", activa: true } });
  assert.notEqual(r.status, 200);
  r = await S.api("POST", "/api/collections/esp_sedes/records", { token: T.director, cuerpo: { nombre: "Polideportivo Capital", activa: true } });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  D.sede = r.datos.id;
  const crear = async (cuerpo) => {
    const x = await S.api("POST", "/api/collections/esp_espacios/records", { token: T.director, cuerpo: { sede: D.sede, activo: true, ...cuerpo } });
    assert.equal(x.status, 200, JSON.stringify(x.datos));
    return x.datos.id;
  };
  D.gimnasio = await crear({ nombre: "Gimnasio principal", tipo: "gimnasio", capacidad: 800, en_formulario: true, responsables: [U.responsable.id] });
  D.cancha = await crear({ nombre: "Cancha de fútbol 5", tipo: "cancha", en_formulario: true });
  D.interno = await crear({ nombre: "Sala de reuniones", tipo: "sala", en_formulario: false });
});

test("el formulario público muestra solo los espacios que se ofrecen", async () => {
  const r = await S.api("GET", "/api/espacios/publico");
  assert.equal(r.status, 200);
  const ids = r.datos.espacios.map((e) => e.id).sort();
  assert.deepEqual(ids, [D.cancha, D.gimnasio].sort());
  assert.equal(r.datos.sedes.length, 1);
  assert.equal(r.datos.organismo, "Secretaría de Deportes y Recreación");
});

/* ───────── Actividades fijas: el responsable carga las de SUS espacios ───────── */

test("el responsable carga una actividad fija en su espacio", async () => {
  const r = await S.api("POST", "/api/collections/esp_actividades/records", {
    token: T.responsable,
    cuerpo: {
      espacio: D.gimnasio, nombre: "Vóley infantil", area: "escuela_deportiva",
      dias: ["lun", "mie", "vie"], hora_inicio: "17:00", hora_fin: "19:00", activa: true,
      responsable_nombre: "Prof. Juan Díaz", responsable_telefono: "383 4555555",
    },
  });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  D.voley = r.datos.id;
});

test("el responsable no carga en un espacio que no es suyo", async () => {
  const r = await S.api("POST", "/api/collections/esp_actividades/records", {
    token: T.responsable,
    cuerpo: { espacio: D.cancha, nombre: "Fútbol", dias: ["mar"], hora_inicio: "10:00", hora_fin: "11:00", activa: true },
  });
  assert.notEqual(r.status, 200);
});

test("el responsable edita su actividad pero no la muda a otro espacio", async () => {
  let r = await S.api("PATCH", `/api/collections/esp_actividades/records/${D.voley}`, { token: T.responsable, cuerpo: { hora_fin: "19:30" } });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  r = await S.api("PATCH", `/api/collections/esp_actividades/records/${D.voley}`, { token: T.responsable, cuerpo: { espacio: D.cancha } });
  assert.notEqual(r.status, 200);
});

test("la autoridad ve pero no carga actividades", async () => {
  const r = await S.api("POST", "/api/collections/esp_actividades/records", {
    token: T.autoridad,
    cuerpo: { espacio: D.gimnasio, nombre: "X", dias: ["mar"], hora_inicio: "10:00", hora_fin: "11:00" },
  });
  assert.notEqual(r.status, 200);
});

test("una actividad con la hora de fin antes del inicio se rechaza", async () => {
  const r = await S.api("POST", "/api/collections/esp_actividades/records", {
    token: T.equipo,
    cuerpo: { espacio: D.cancha, nombre: "Mal", dias: ["mar"], hora_inicio: "11:00", hora_fin: "10:00" },
  });
  assert.equal(r.status, 400);
  assert.match(JSON.stringify(r.datos), /hora de fin/);
});

/* ───────── Disponibilidad pública ───────── */

const diaDeSemana = (desdeHoy, dia) => {
  // Primer día `dia` (lun..dom) a partir de hoy + desdeHoy.
  const dias = ["dom", "lun", "mar", "mie", "jue", "vie", "sab"];
  for (let i = 0; i < 7; i++) {
    const f = dentroDe(desdeHoy + i);
    if (dias[new Date(f + "T12:00:00Z").getUTCDay()] === dia) return f;
  }
};

test("disponibilidad: libre, con taller y bloqueada", async () => {
  const lunes = diaDeSemana(40, "lun");
  const martes = diaDeSemana(40, "mar");
  let r = await S.api("POST", "/api/espacios/disponibilidad", {
    cuerpo: { espacio: D.gimnasio, fecha_desde: martes, hora_inicio: "18:00", hora_fin: "20:00" },
  });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.estado, "libre");
  assert.equal(r.datos.anticipacion_ok, true);
  r = await S.api("POST", "/api/espacios/disponibilidad", {
    cuerpo: { espacio: D.gimnasio, fecha_desde: lunes, hora_inicio: "18:00", hora_fin: "20:00" },
  });
  assert.equal(r.datos.estado, "condicionada");
  assert.equal(r.datos.conflictos, undefined, "al público no se le muestra con qué se pisa");

  // El equipo sí ve el detalle, con el contacto del profe.
  r = await S.api("POST", "/api/espacios/disponibilidad", {
    token: T.equipo,
    cuerpo: { espacio: D.gimnasio, fecha_desde: lunes, hora_inicio: "18:00", hora_fin: "20:00" },
  });
  assert.equal(r.datos.conflictos.length, 1);
  assert.equal(r.datos.conflictos[0].tipo, "actividad");
  assert.equal(r.datos.conflictos[0].extra.responsable_nombre, "Prof. Juan Díaz");

  // Bloqueo de la Secretaría.
  const b = await S.api("POST", "/api/collections/esp_bloqueos/records", {
    token: T.equipo,
    cuerpo: { titulo: "Torneo provincial", espacios: [D.cancha], desde: dentroDe(50), hasta: dentroDe(52), motivo: "Juegos Evita" },
  });
  assert.equal(b.status, 200, JSON.stringify(b.datos));
  assert.equal(b.datos.creado_por, U.equipo.id);
  r = await S.api("POST", "/api/espacios/disponibilidad", {
    cuerpo: { espacio: D.cancha, fecha_desde: dentroDe(51), hora_inicio: "10:00", hora_fin: "12:00" },
  });
  assert.equal(r.datos.estado, "bloqueada");
});

test("bloqueo con una sola hora se rechaza", async () => {
  const r = await S.api("POST", "/api/collections/esp_bloqueos/records", {
    token: T.equipo,
    cuerpo: { titulo: "Mal", espacios: [D.cancha], desde: dentroDe(60), hasta: dentroDe(60), hora_inicio: "10:00" },
  });
  assert.equal(r.status, 400);
});

test("disponibilidad de un espacio que no se ofrece al público", async () => {
  const r = await S.api("POST", "/api/espacios/disponibilidad", {
    cuerpo: { espacio: D.interno, fecha_desde: dentroDe(40), hora_inicio: "10:00", hora_fin: "11:00" },
  });
  assert.equal(r.status, 400);
});

/* ───────── El formulario público ───────── */

test("una escuela manda un pedido por el formulario", async () => {
  const r = await S.api("POST", "/api/espacios/pedidos", { cuerpo: pedidoBase() });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.numero, 1);
  assert.match(r.datos.codigo, /^[a-z0-9]{12}$/);
  assert.equal(r.datos.id, undefined, "al público no se le da el código interno");
  assert.equal(r.datos.poca_anticipacion, false);
  assert.ok(r.datos.responder_antes > dentroDe(0));
  D.codigo1 = r.datos.codigo;
});

test("lo que falta o está mal se explica en castellano", async () => {
  const r = await S.api("POST", "/api/espacios/pedidos", {
    cuerpo: { espacio: D.gimnasio, fecha_desde: dentroDe(-3), hora_inicio: "20:00", hora_fin: "18:00" },
  });
  assert.equal(r.status, 400);
  const m = r.datos.message;
  for (const parte of ["institución", "teléfono", "nombre del evento", "personas", "ya pasó"]) assert.ok(m.includes(parte), `falta «${parte}» en: ${m}`);
});

test("el público no puede pedir un espacio interno ni una fecha bloqueada", async () => {
  let r = await S.api("POST", "/api/espacios/pedidos", { cuerpo: pedidoBase({ espacio: D.interno }) });
  assert.equal(r.status, 400);
  r = await S.api("POST", "/api/espacios/pedidos", { cuerpo: pedidoBase({ espacio: D.cancha, fecha_desde: dentroDe(51) }) });
  assert.equal(r.status, 400);
  assert.match(r.datos.message, /reservada/);
});

test("el campo trampa frena a los robots", async () => {
  const r = await S.api("POST", "/api/espacios/pedidos", { cuerpo: pedidoBase({ sitio_web: "http://spam" }) });
  assert.equal(r.status, 400);
});

test("la misma institución escrita distinto no se duplica", async () => {
  const r = await S.api("POST", "/api/espacios/pedidos", {
    cuerpo: pedidoBase({ institucion_nombre: "ESCUELA Nº 123  fray mamerto esquiu", titulo: "Jornada deportiva", fecha_desde: dentroDe(45) }),
  });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.numero, 2);
  const l = await S.api("GET", "/api/collections/esp_instituciones/records", { token: T.equipo });
  assert.equal(l.datos.totalItems, 1, JSON.stringify(l.datos.items.map((i) => i.nombre)));
  D.institucion = l.datos.items[0].id;
});

test("un pedido nuevo de escuela pública trae la contraprestación sugerida", async () => {
  const l = await S.api("GET", "/api/collections/esp_pedidos/records?sort=numero", { token: T.equipo });
  assert.equal(l.datos.items.length, 2);
  D.p1 = l.datos.items[0];
  D.p2 = l.datos.items[1];
  assert.match(D.p1.contra_detalle, /Limpieza/);
  assert.equal(D.p1.estado, "pendiente");
  assert.equal(D.p1.origen, "formulario");
});

test("seguimiento: la institución ve cómo va, sin datos internos", async () => {
  const r = await S.api("GET", `/api/espacios/seguimiento/${D.codigo1}`);
  assert.equal(r.status, 200);
  assert.equal(r.datos.estado, "recibido");
  assert.equal(r.datos.numero, 1);
  assert.equal(r.datos.espacio, "Gimnasio principal");
  assert.equal(r.datos.notas_internas, undefined);
  assert.equal(r.datos.solicitante_telefono, undefined);
  const mal = await S.api("GET", "/api/espacios/seguimiento/noexiste1234");
  assert.equal(mal.status, 404);
});

test("sin sesión no se leen pedidos; el responsable no ve los pendientes", async () => {
  let r = await S.api("GET", "/api/collections/esp_pedidos/records");
  assert.equal(r.datos.totalItems ?? r.datos.items?.length ?? 0, 0);
  r = await S.api("GET", "/api/collections/esp_pedidos/records", { token: T.responsable });
  assert.equal(r.datos.totalItems, 0);
  r = await S.api("GET", "/api/collections/esp_pedidos/records", { token: T.autoridad });
  assert.equal(r.datos.totalItems, 2);
  r = await S.api("PATCH", `/api/collections/esp_pedidos/records/${D.p1.id}`, { token: T.autoridad, cuerpo: { estado: "evaluacion" } });
  assert.notEqual(r.status, 200, "la autoridad no cambia nada");
});

test("nadie crea pedidos salteando el formulario", async () => {
  const r = await S.api("POST", "/api/collections/esp_pedidos/records", { token: T.equipo, cuerpo: { titulo: "x", estado: "aprobado" } });
  assert.notEqual(r.status, 200);
});

/* ───────── El recorrido de un pedido ───────── */

const cambiar = (token, id, cuerpo) => S.api("PATCH", `/api/collections/esp_pedidos/records/${id}`, { token, cuerpo });

test("los datos que se ponen solos no se pueden tocar", async () => {
  const r = await cambiar(T.equipo, D.p1.id, { numero: 99, codigo: "trucho", origen: "carga_manual", notas_internas: "Llamar a la directora" });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.numero, 1);
  assert.equal(r.datos.codigo, D.p1.codigo);
  assert.equal(r.datos.origen, "formulario");
  assert.equal(r.datos.notas_internas, "Llamar a la directora");
});

test("pasar a evaluación y a viable exige la contraprestación", async () => {
  let r = await cambiar(T.equipo, D.p1.id, { estado: "evaluacion", asignado_a: U.equipo.id });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  r = await cambiar(T.equipo, D.p1.id, { estado: "viable", contra_detalle: "" });
  assert.equal(r.status, 400);
  assert.match(r.datos.message, /contraprestación/);
  r = await cambiar(T.equipo, D.p1.id, { estado: "viable", contra_detalle: "Limpieza del gimnasio y de los baños." });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.convenio_vence, dentroDe(10));
  assert.equal(r.datos.contra_entrega_vence, dentroDe(38));
  assert.equal(r.datos.avisado, false);
});

test("marcar que se avisó deja la fecha y quién", async () => {
  const r = await cambiar(T.equipo, D.p1.id, { avisado: true });
  assert.equal(r.status, 200);
  assert.equal(r.datos.avisado, true);
  assert.equal(r.datos.avisado_por, U.equipo.id);
  assert.ok(r.datos.avisado_en);
});

test("la institución ve en su enlace qué tiene que dar y hasta cuándo firmar", async () => {
  const r = await S.api("GET", `/api/espacios/seguimiento/${D.codigo1}`);
  assert.equal(r.datos.estado, "viable");
  assert.match(r.datos.contraprestacion, /Limpieza/);
  assert.equal(r.datos.convenio_vence, dentroDe(10));
});

test("no se aprueba sin convenio firmado", async () => {
  let r = await cambiar(T.equipo, D.p1.id, { estado: "aprobado" });
  assert.equal(r.status, 400);
  assert.match(r.datos.message, /convenio/);
  r = await cambiar(T.equipo, D.p1.id, { estado: "aprobado", convenio_firmado: true });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.convenio_firmado_en, dentroDe(0));
  assert.equal(r.datos.avisado, false, "una decisión nueva vuelve a pedir el aviso");
});

test("al aprobar se arman las tareas de preparación", async () => {
  const r = await S.api("GET", `/api/collections/esp_tareas/records?filter=${encodeURIComponent(`pedido='${D.p1.id}'`)}`, { token: T.equipo });
  const titulos = r.datos.items.map((t) => t.titulo).sort();
  assert.equal(titulos.length, 3, JSON.stringify(titulos));
  assert.ok(titulos.some((t) => t.startsWith("Sillas")));
  assert.ok(titulos.some((t) => t.startsWith("Sonido")));
  assert.ok(titulos.some((t) => t.startsWith("Limpieza")));
  assert.ok(r.datos.items.every((t) => t.vence === dentroDe(39) && t.responsable === U.equipo.id));
});

test("ahora el responsable del gimnasio ve el pedido aprobado", async () => {
  const r = await S.api("GET", "/api/collections/esp_pedidos/records", { token: T.responsable });
  assert.equal(r.datos.totalItems, 1);
  assert.equal(r.datos.items[0].id, D.p1.id);
});

test("reabrir un pedido cerrado lo hace solo la dirección", async () => {
  let r = await cambiar(T.equipo, D.p1.id, { estado: "evaluacion" });
  assert.equal(r.status, 400);
  assert.match(r.datos.message, /dirección/);
  r = await cambiar(T.director, D.p1.id, { estado: "evaluacion" });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  r = await cambiar(T.director, D.p1.id, { estado: "aprobado" });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  const t = await S.api("GET", `/api/collections/esp_tareas/records?filter=${encodeURIComponent(`pedido='${D.p1.id}'`)}`, { token: T.equipo });
  assert.equal(t.datos.totalItems, 3, "al reaprobar no se duplican las tareas");
});

test("un pedido que choca con uno aprobado pide el motivo para seguir", async () => {
  const r0 = await S.api("POST", "/api/espacios/pedidos", {
    cuerpo: pedidoBase({ institucion_nombre: "Club Atlético San Martín", institucion_tipo: "club", titulo: "Cena aniversario", hora_inicio: "20:00", hora_fin: "23:30" }),
  });
  assert.equal(r0.status, 200);
  const l = await S.api("GET", "/api/collections/esp_pedidos/records?filter=numero=3", { token: T.equipo });
  D.p3 = l.datos.items[0];
  let r = await cambiar(T.equipo, D.p3.id, { estado: "viable", contra_detalle: "Pintar las líneas de la cancha" });
  assert.equal(r.status, 400);
  assert.match(r.datos.message, /Se pisa con: Acto de fin de año/);
  r = await cambiar(T.equipo, D.p3.id, {
    estado: "viable", contra_detalle: "Pintar las líneas de la cancha", conflicto_motivo: "El acto termina 21 h y la cena empieza 22 h; se acordó con ambos.",
  });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
});

test("no se puede, o cancelar, siempre con el motivo", async () => {
  let r = await cambiar(T.equipo, D.p2.id, { estado: "inviable" });
  assert.equal(r.status, 400);
  r = await cambiar(T.equipo, D.p2.id, { estado: "inviable", motivo: "Ese día hay mantenimiento del piso.", alternativa: "Ofrecemos la semana siguiente." });
  assert.equal(r.status, 200);
  const s = await S.api("GET", `/api/espacios/seguimiento/${D.p2.codigo}`);
  assert.equal(s.datos.estado, "inviable");
  assert.match(s.datos.motivo, /mantenimiento/);
  assert.match(s.datos.alternativa, /semana siguiente/);
});

test("exención de contraprestación con motivo y quién la pidió", async () => {
  const r0 = await S.api("POST", "/api/espacios/pedidos", {
    token: T.equipo,
    cuerpo: pedidoBase({ espacio: D.interno, titulo: "Reunión de ligas", institucion_nombre: "Liga Catamarqueña", institucion_tipo: "liga_federacion", fecha_desde: dentroDe(3), pedido_por: "Guillermo" }),
  });
  assert.equal(r0.status, 200, JSON.stringify(r0.datos));
  assert.ok(r0.datos.id, "al equipo sí se le devuelve el código interno");
  assert.equal(r0.datos.poca_anticipacion, true);
  const id = r0.datos.id;
  let r = await cambiar(T.equipo, id, { estado: "aprobado", contra_exenta: true });
  assert.equal(r.status, 400);
  r = await cambiar(T.equipo, id, { estado: "aprobado", contra_exenta: true, contra_exenta_motivo: "Evento de la Secretaría", contra_exenta_pedida_por: "Guillermo" });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.origen, "carga_manual");
  assert.equal(r.datos.cargado_por, U.equipo.id);
});

test("pasos que no existen se rechazan", async () => {
  const r = await cambiar(T.director, D.p2.id, { estado: "aprobado" });
  assert.equal(r.status, 400);
  assert.match(r.datos.message, /No se puede pasar/);
});

test("cambiar el horario valida igual que en el formulario", async () => {
  const r = await cambiar(T.equipo, D.p3.id, { hora_fin: "19:00" });
  assert.equal(r.status, 400);
});

/* ───────── Calendario ───────── */

test("calendario: el equipo ve todo; el responsable, lo suyo aprobado", async () => {
  const desde = dentroDe(35);
  const hasta = dentroDe(55);
  let r = await S.api("GET", `/api/espacios/agenda?desde=${desde}&hasta=${hasta}`, { token: T.equipo });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  const tipos = new Set(r.datos.items.map((i) => i.tipo));
  for (const t of ["pedido", "actividad", "bloqueo"]) assert.ok(tipos.has(t), "falta " + t);
  assert.ok(r.datos.items.some((i) => i.numero === 3));

  r = await S.api("GET", `/api/espacios/agenda?desde=${desde}&hasta=${hasta}`, { token: T.responsable });
  const pedidos = r.datos.items.filter((i) => i.tipo === "pedido");
  assert.deepEqual([...new Set(pedidos.map((p) => p.numero))], [1]);

  r = await S.api("GET", `/api/espacios/agenda?desde=${desde}&hasta=${hasta}`);
  assert.equal(r.status, 401);
  r = await S.api("GET", `/api/espacios/agenda?desde=${dentroDe(0)}&hasta=${dentroDe(100)}`, { token: T.equipo });
  assert.equal(r.status, 400);
});

/* ───────── Historial, bandeja de salida, exportar ───────── */

test("el historial cuenta quién hizo cada cosa", async () => {
  const r = await S.api("GET", `/api/collections/esp_historial/records?perPage=200&sort=created`, { token: T.director });
  const res = r.datos.items.map((i) => `${i.quien_nombre}: ${i.resumen}`);
  assert.ok(res.includes("Formulario público: Cargó el pedido N° 1 (Acto de fin de año)"), res.join("\n"));
  assert.ok(res.includes("Persona equipo: Pasó el pedido N° 1 a «Aprobado»"), res.join("\n"));
  assert.ok(res.includes("Persona director: Pasó el pedido N° 1 a «En evaluación»"), res.join("\n"));
  assert.ok(res.includes("Persona equipo: Marcó que avisó a la institución del pedido N° 1"), res.join("\n"));
  assert.ok(res.some((x) => x.endsWith("Entró al sistema")));
  assert.ok(!JSON.stringify(r.datos).includes("nuevaclave456"));
  const w = await S.api("POST", "/api/collections/esp_historial/records", { token: T.admin, cuerpo: { resumen: "trucho", accion: "crear" } });
  assert.notEqual(w.status, 200, "el historial no se escribe a mano");
});

test("la bandeja de salida la lee solo integración", async () => {
  let r = await S.api("GET", `/api/collections/esp_eventos/records?perPage=500&sort=created`, { token: T.integracion });
  assert.equal(r.status, 200);
  const tipos = r.datos.items.map((i) => i.tipo);
  for (const t of ["pedido.creado", "pedido.estado", "espacio.creado", "bloqueo.creado", "tarea.creado", "institucion.creado"]) assert.ok(tipos.includes(t), "falta " + t);
  const estado = r.datos.items.find((i) => i.tipo === "pedido.estado" && i.datos.estado === "aprobado");
  assert.ok(estado.datos.estado_anterior);
  assert.ok(!JSON.stringify(r.datos).includes("laura@ejemplo.com"), "sin datos personales en los eventos");
  r = await S.api("GET", `/api/collections/esp_eventos/records`, { token: T.equipo });
  assert.equal(r.datos.totalItems, 0);
});

test("exportar: integración sí, el equipo no, y nunca contraseñas", async () => {
  let r = await S.api("GET", "/api/espacios/exportar", { token: T.equipo });
  assert.equal(r.status, 403);
  r = await S.api("GET", "/api/espacios/exportar", { token: T.integracion });
  assert.equal(r.status, 200);
  assert.equal(r.datos.datos.esp_pedidos.length, 4);
  assert.ok(r.datos.datos.usuarios.length >= 6);
  assert.equal(r.datos.datos.usuarios[0].password, undefined);
  assert.equal(r.datos.datos.usuarios[0].tokenKey, undefined);
  assert.ok(Array.isArray(r.datos.datos.esp_pedidos[0].necesidades));
  r = await S.api("GET", "/api/espacios/exportar?desde=2999-01-01", { token: T.integracion });
  assert.equal(r.datos.datos.esp_pedidos.length, 0);
  r = await S.api("GET", "/api/espacios/exportar?desde=cualquiera", { token: T.integracion });
  assert.equal(r.status, 400);
});

test("integración no puede escribir nada", async () => {
  const r = await cambiar(T.integracion, D.p3.id, { estado: "cancelado", motivo: "x" });
  assert.notEqual(r.status, 200);
});

/* ───────── Configuración ───────── */

test("configuración: la dirección la cambia y se valida", async () => {
  const c = await S.api("GET", "/api/collections/esp_config/records", { token: T.director });
  const id = c.datos.items[0].id;
  let r = await S.api("PATCH", `/api/collections/esp_config/records/${id}`, { token: T.director, cuerpo: { feriados: ["2027-13-45"] } });
  assert.equal(r.status, 400);
  r = await S.api("PATCH", `/api/collections/esp_config/records/${id}`, { token: T.director, cuerpo: { feriados: ["2027-03-24", "2027-01-01", "2027-03-24"], contacto_telefono: "383 4000000" } });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.deepEqual(r.datos.feriados, ["2027-01-01", "2027-03-24"]);
  r = await S.api("PATCH", `/api/collections/esp_config/records/${id}`, { token: T.equipo, cuerpo: { dias_anticipacion: 1 } });
  assert.notEqual(r.status, 200);
  const p = await S.api("GET", "/api/espacios/publico");
  assert.equal(p.datos.contacto_telefono, "383 4000000");
});

/* ───────── Borrados ───────── */

test("no se borra lo que está en uso", async () => {
  let r = await S.api("DELETE", `/api/collections/esp_espacios/records/${D.gimnasio}`, { token: T.director });
  assert.equal(r.status, 400);
  assert.match(r.datos.message, /Desactivalo/);
  r = await S.api("DELETE", `/api/collections/esp_sedes/records/${D.sede}`, { token: T.director });
  assert.equal(r.status, 400);
  r = await S.api("DELETE", `/api/collections/esp_instituciones/records/${D.institucion}`, { token: T.director });
  assert.equal(r.status, 400);
});

test("renombrar una institución actualiza sus pedidos", async () => {
  const r = await S.api("PATCH", `/api/collections/esp_instituciones/records/${D.institucion}`, { token: T.equipo, cuerpo: { nombre: "Escuela N° 123 F. M. Esquiú" } });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  const p = await S.api("GET", `/api/collections/esp_pedidos/records/${D.p1.id}`, { token: T.equipo });
  assert.equal(p.datos.institucion_nombre, "Escuela N° 123 F. M. Esquiú");
  const dup = await S.api("POST", "/api/collections/esp_instituciones/records", { token: T.equipo, cuerpo: { nombre: "escuela n 123 f m esquiu", tipo: "escuela_publica" } });
  assert.equal(dup.status, 400);
});

test("la dirección borra un pedido y se van sus tareas", async () => {
  let r = await S.api("DELETE", `/api/collections/esp_pedidos/records/${D.p1.id}`, { token: T.equipo });
  assert.notEqual(r.status, 204);
  r = await S.api("DELETE", `/api/collections/esp_pedidos/records/${D.p1.id}`, { token: T.director });
  assert.equal(r.status, 204);
  const t = await S.api("GET", `/api/collections/esp_tareas/records?filter=${encodeURIComponent(`pedido='${D.p1.id}'`)}`, { token: T.equipo });
  assert.equal(t.datos.totalItems, 0);
});

test("el servidor no dejó errores en el registro", () => {
  const log = S.log();
  assert.ok(!/\[(historial|eventos|pedidos|reglas|arranque)\] no se pud/.test(log), log);
});
