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
  acepta_condiciones: true,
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
  for (const rol of ["director", "equipo", "mesa", "responsable", "autoridad", "integracion"]) {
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
  for (const parte of ["institución", "teléfono", "correo", "condiciones", "nombre del evento", "personas", "ya pasó"]) assert.ok(m.includes(parte), `falta «${parte}» en: ${m}`);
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
  assert.equal(r.datos.codigo, "E-001");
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

test("en evaluación y después aprobado, con los plazos puestos solos", async () => {
  let r = await cambiar(T.equipo, D.p1.id, { estado: "evaluacion", asignado_a: U.equipo.id });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  r = await cambiar(T.equipo, D.p1.id, { estado: "aprobado" });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.estado, "aprobado");
  assert.equal(r.datos.convenio_vence, dentroDe(10));
  assert.equal(r.datos.contra_entrega_vence, dentroDe(37), "tres días antes del evento");
  assert.equal(r.datos.seguro_vence, dentroDe(37));
  assert.equal(r.datos.avisado, false);
});

test("marcar que se avisó deja la fecha y quién", async () => {
  const r = await cambiar(T.equipo, D.p1.id, { avisado: true });
  assert.equal(r.status, 200);
  assert.equal(r.datos.avisado, true);
  assert.equal(r.datos.avisado_por, U.equipo.id);
  assert.ok(r.datos.avisado_en);
});

test("la institución ve en su enlace qué le falta, sin el detalle de la contraprestación", async () => {
  const r = await S.api("GET", `/api/espacios/seguimiento/${D.codigo1}`);
  assert.equal(r.datos.estado, "aprobado");
  assert.deepEqual(r.datos.falta.map((f) => f.que), ["Firmar el comodato", "Presentar el seguro", "Cumplir la contraprestación acordada"]);
  assert.equal(r.datos.falta[0].hasta, dentroDe(10));
  assert.doesNotMatch(JSON.stringify(r.datos), /Limpieza/);
});

test("el mensaje de aprobado pide firmar y no cuenta qué se pide a cambio", async () => {
  const r = await S.api("GET", `/api/espacios/pedidos/${D.p1.id}/ayuda`, { token: T.equipo });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.match(r.datos.mensaje.texto, /E-001 está aprobado/);
  assert.match(r.datos.mensaje.texto, /Firmar el comodato/);
  assert.match(r.datos.mensaje.texto, /sujeto a una contraprestación/);
  assert.doesNotMatch(r.datos.mensaje.texto, /Limpieza/);
  assert.equal(r.datos.correo_activo, false);
  assert.ok(r.datos.recordar.convenio && r.datos.recordar.seguro && r.datos.recordar.entrega);
  assert.equal((await S.api("GET", `/api/espacios/pedidos/${D.p1.id}/ayuda`, { token: T.responsable })).status, 403);
});

test("mesa de entrada: carga pedidos y ve cómo van, sin contraprestaciones ni notas", async () => {
  const l = await S.api("GET", `/api/collections/esp_pedidos/records/${D.p1.id}`, { token: T.mesa });
  assert.equal(l.status, 200);
  assert.equal(l.datos.titulo, "Acto de fin de año");
  for (const c of ["contra_detalle", "contra_items", "contra_valor", "notas_internas", "motivo"]) assert.equal(l.datos[c], undefined, c);
  assert.notEqual((await cambiar(T.mesa, D.p1.id, { estado: "inviable", motivo: "xxx" })).status, 200);
  for (const t of ["esp_necesidades", "esp_recibidos", "esp_tareas", "esp_historial", "esp_correos"])
    assert.equal((await S.api("GET", `/api/collections/${t}/records`, { token: T.mesa })).datos.totalItems, 0, t);
  const r = await S.api("POST", "/api/espacios/pedidos", {
    token: T.mesa, cuerpo: pedidoBase({ titulo: "Muestra de danza", institucion_nombre: "Estudio Sur", institucion_tipo: "empresa", solicitante_email: "", solicitante_telefono: "383 4999999", fecha_desde: dentroDe(47), espacio: D.cancha }),
  });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  D.pMesa = r.datos.id;
  const fd = new FormData();
  fd.append("nota", new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9])], { type: "image/jpeg" }), "nota.jpg");
  let f = await fetch(`${S.url}/api/espacios/pedidos/${r.datos.id}/nota`, { method: "POST", headers: { Authorization: T.mesa }, body: fd });
  assert.equal(f.status, 200, await f.text());
  const conNota = await S.api("GET", `/api/collections/esp_pedidos/records/${r.datos.id}`, { token: T.equipo });
  assert.equal(conNota.datos.nota.length, 1);
  f = await fetch(`${S.url}/api/files/esp_pedidos/${r.datos.id}/${conNota.datos.nota[0]}`);
  assert.equal(f.status, 404, "la nota no se ve sin permiso");
  const malo = new FormData();
  malo.append("nota", new Blob(["<script>alert(1)</script>"], { type: "text/html" }), "x.html");
  f = await fetch(`${S.url}/api/espacios/pedidos/${r.datos.id}/nota`, { method: "POST", headers: { Authorization: T.mesa }, body: malo });
  assert.equal(f.status, 400);
});

test("al aprobar se arman las tareas de preparación", async () => {
  const r = await S.api("GET", `/api/collections/esp_tareas/records?filter=${encodeURIComponent(`pedido='${D.p1.id}'`)}`, { token: T.equipo });
  const titulos = r.datos.items.map((t) => t.titulo).sort();
  assert.equal(titulos.length, 3, JSON.stringify(titulos));
  assert.ok(titulos.some((t) => t.startsWith("Sillas")));
  assert.ok(titulos.some((t) => t.startsWith("Sonido")));
  assert.ok(titulos.some((t) => t.startsWith("Limpieza")));
  assert.ok(titulos.every((t) => t.includes("(E-001)")));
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
  const l = await S.api("GET", "/api/collections/esp_pedidos/records?filter=numero=4", { token: T.equipo });
  D.p3 = l.datos.items[0];
  let r = await cambiar(T.equipo, D.p3.id, { estado: "aprobado", contra_detalle: "Pintar las líneas de la cancha" });
  assert.equal(r.status, 400);
  assert.match(r.datos.message, /Se pisa con: Acto de fin de año/);
  r = await cambiar(T.equipo, D.p3.id, {
    estado: "aprobado", contra_detalle: "Pintar las líneas de la cancha", conflicto_motivo: "El acto termina 21 h y la cena empieza 22 h; se acordó con ambos.",
  });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
});

test("inviable: con motivo interno, y a la institución nunca se le escribe el no", async () => {
  let r = await cambiar(T.equipo, D.p2.id, { estado: "inviable" });
  assert.equal(r.status, 400);
  r = await cambiar(T.equipo, D.p2.id, { estado: "inviable", motivo: "Ese día hay mantenimiento del piso.", alternativa: "Ofrecemos la semana siguiente." });
  assert.equal(r.status, 200);
  const s = await S.api("GET", `/api/espacios/seguimiento/${D.p2.codigo}`);
  assert.equal(s.datos.estado, "telefono");
  assert.match(s.datos.estado_texto, /llamar por teléfono/);
  assert.doesNotMatch(JSON.stringify(s.datos), /mantenimiento|semana siguiente|inviable/i);
  const a = await S.api("GET", `/api/espacios/pedidos/${D.p2.id}/ayuda`, { token: T.equipo });
  assert.equal(a.datos.mensaje, null);
  r = await cambiar(T.equipo, D.p2.id, { avisado: true });
  assert.equal(r.datos.avisado, true);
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

test("un aprobado también puede caerse, y «completado» no se saltea", async () => {
  const r0 = await S.api("POST", "/api/espacios/pedidos", { token: T.equipo, cuerpo: pedidoBase({ espacio: D.cancha, titulo: "Peña", institucion_nombre: "Peña Los Amigos", institucion_tipo: "organizacion_social", fecha_desde: dentroDe(44) }) });
  let r = await cambiar(T.equipo, r0.datos.id, { estado: "aprobado" });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal((await cambiar(T.director, r0.datos.id, { estado: "completado" })).status, 400);
  assert.equal((await cambiar(T.director, r0.datos.id, { estado: "finalizado" })).status, 400);
  r = await cambiar(T.equipo, r0.datos.id, { estado: "inviable", se_bajo: true, motivo: "Avisaron que no lo hacen" });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.se_bajo, true);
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

test("calendario: el equipo ve todo; los demás, lo confirmado", async () => {
  const desde = dentroDe(35);
  const hasta = dentroDe(55);
  let r = await S.api("GET", `/api/espacios/agenda?desde=${desde}&hasta=${hasta}`, { token: T.equipo });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  const tipos = new Set(r.datos.items.map((i) => i.tipo));
  for (const t of ["pedido", "actividad", "bloqueo"]) assert.ok(tipos.has(t), "falta " + t);
  assert.ok(r.datos.items.some((i) => i.numero === 3 && i.estado === "pendiente"));

  r = await S.api("GET", `/api/espacios/agenda?desde=${desde}&hasta=${hasta}`, { token: T.responsable });
  const pedidos = r.datos.items.filter((i) => i.tipo === "pedido");
  assert.deepEqual([...new Set(pedidos.map((p) => p.numero))].sort(), [1, 4]);

  r = await S.api("GET", `/api/espacios/agenda?desde=${desde}&hasta=${hasta}`);
  assert.equal(r.status, 401);
  r = await S.api("GET", `/api/espacios/agenda?desde=${dentroDe(0)}&hasta=${dentroDe(100)}`, { token: T.equipo });
  assert.equal(r.status, 400);
});

/* ───────── Historial, bandeja de salida, exportar ───────── */

test("el historial cuenta quién hizo cada cosa", async () => {
  const r = await S.api("GET", `/api/collections/esp_historial/records?perPage=200&sort=created`, { token: T.director });
  const res = r.datos.items.map((i) => `${i.quien_nombre}: ${i.resumen}`);
  assert.ok(res.includes("Formulario público: Cargó el evento E-001 (Acto de fin de año)"), res.join("\n"));
  assert.ok(res.includes("Persona equipo: Pasó el evento E-001 a «Aprobado»"), res.join("\n"));
  assert.ok(res.includes("Persona director: Pasó el evento E-001 a «En evaluación»"), res.join("\n"));
  assert.ok(res.includes("Persona equipo: Marcó que avisó a la institución del evento E-001"), res.join("\n"));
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
  assert.equal(r.datos.datos.esp_pedidos.length, 6);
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
  const r = await cambiar(T.integracion, D.p3.id, { estado: "inviable", motivo: "xxx" });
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

test("lo que se puede pedir lo edita la dirección, sin perder lo ya pedido", async () => {
  const c = await S.api("GET", "/api/collections/esp_config/records", { token: T.director });
  const cfg = c.datos.items[0];
  assert.ok(cfg.necesidades.some((n) => n.clave === "tablero"));
  const lista = cfg.necesidades.map((n) => (n.clave === "sonido" ? { ...n, activa: false } : n)).concat([{ nombre: "Red de vóley" }]);
  const r = await S.api("PATCH", `/api/collections/esp_config/records/${cfg.id}`, { token: T.director, cuerpo: { necesidades: lista } });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.ok(r.datos.necesidades.some((n) => n.clave === "red_de_voley" && n.nombre === "Red de vóley"));
  const p = await S.api("GET", "/api/espacios/publico");
  assert.ok(p.datos.necesidades.some((n) => n.clave === "red_de_voley"));
  // El pedido 1 ya tenía «sonido»: se conserva; una clave inventada no entra.
  const x = await cambiar(T.equipo, D.p1.id, { necesidades: ["sillas", "sonido", "red_de_voley", "inventada"] });
  assert.deepEqual(x.datos.necesidades, ["sillas", "sonido", "red_de_voley"]);
});

/* ───────── Necesidades, contraprestación y cierre ───────── */

test("necesidades: el responsable carga las de su sede; se arman y se descuentan solas", async () => {
  const otra = await S.api("POST", "/api/collections/esp_sedes/records", { token: T.director, cuerpo: { nombre: "Polideportivo Norte", activa: true } });
  const nec = (token, cuerpo) => S.api("POST", "/api/collections/esp_necesidades/records", { token, cuerpo });
  assert.notEqual((await nec(T.responsable, { sede: otra.datos.id, nombre: "Pelotas", clase: "variable", cantidad: 5 })).status, 200);
  let r = await nec(T.responsable, { sede: D.sede, nombre: "Canilla del baño", clase: "variable", cantidad: 2, valor: 8000 });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  const canilla = r.datos;
  r = await nec(T.equipo, { nombre: "Lavandina 5 litros", clase: "fija", prioridad: "alta", cantidad: 10, valor: 4000 });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  const lavandina = r.datos;
  assert.equal((await S.api("GET", "/api/collections/esp_necesidades/records", { token: T.responsable })).datos.totalItems, 1, "ve las de su sede");

  // Un evento de hoy que ya pasó: al aprobarlo queda finalizado.
  const p = await S.api("POST", "/api/espacios/pedidos", {
    token: T.equipo, cuerpo: pedidoBase({ titulo: "Desayuno de clubes", institucion_nombre: "Club Aurora", institucion_tipo: "club", solicitante_telefono: "383 4777777", solicitante_email: "aurora@ejemplo.com", fecha_desde: dentroDe(0), hora_inicio: "00:00", hora_fin: "00:30" }),
  });
  assert.equal(p.status, 200, JSON.stringify(p.datos));
  D.pFin = p.datos.id;
  r = await cambiar(T.equipo, D.pFin, { estado: "aprobado", conflicto_motivo: "prueba" });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.estado, "finalizado");

  assert.equal((await cambiar(T.equipo, D.pFin, { contra_entregada: true, contra_detalle: "", contra_items: [] })).status, 400);
  r = await cambiar(T.equipo, D.pFin, {
    contra_items: [
      { necesidad: canilla.id, sede: D.sede, nombre: "Canilla del baño", cantidad: 2, valor: 8000, inventariable: true, codigo: "INV-7" },
      { necesidad: lavandina.id, nombre: "Lavandina 5 litros", cantidad: 3, valor: 4000 },
      { nombre: "x" },
    ],
  });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.contra_items.length, 2);

  r = await cambiar(T.equipo, D.pFin, { estado: "completado" });
  assert.equal(r.status, 400);
  assert.match(r.datos.message, /contraprestación/);
  assert.match(r.datos.message, /devolvieron/);

  r = await cambiar(T.equipo, D.pFin, { contra_entregada: true });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  const lee = async (id) => (await S.api("GET", `/api/collections/esp_necesidades/records/${id}`, { token: T.equipo })).datos;
  assert.equal((await lee(canilla.id)).cubierta, true);
  assert.equal((await lee(lavandina.id)).cubierta, false, "las fijas se necesitan siempre");
  assert.equal((await lee(lavandina.id)).recibido, 3);
  let rec = await S.api("GET", "/api/collections/esp_recibidos/records", { token: T.equipo });
  assert.equal(rec.datos.totalItems, 2);
  assert.ok(rec.datos.items.every((x) => x.de_quien === "Club Aurora"));

  await cambiar(T.equipo, D.pFin, { contra_entregada: false });
  assert.equal((await lee(canilla.id)).cubierta, false, "si se desmarca, vuelve a faltar");
  rec = await S.api("GET", "/api/collections/esp_recibidos/records", { token: T.equipo });
  assert.equal(rec.datos.totalItems, 0);
});

test("quien quedó debiendo aparece cuando pide de nuevo", async () => {
  const p = await S.api("POST", "/api/espacios/pedidos", {
    cuerpo: pedidoBase({ titulo: "Otro desayuno", institucion_nombre: "Agrupación Aurora", institucion_tipo: "club", solicitante_telefono: "+54 9 383 477-7777", solicitante_email: "otro@ejemplo.com", fecha_desde: dentroDe(70) }),
  });
  assert.equal(p.status, 200, JSON.stringify(p.datos));
  const l = await S.api("GET", `/api/collections/esp_pedidos/records?filter=${encodeURIComponent(`codigo='${p.datos.codigo}'`)}`, { token: T.equipo });
  const a = await S.api("GET", `/api/espacios/pedidos/${l.datos.items[0].id}/ayuda`, { token: T.equipo });
  assert.equal(a.datos.antecedentes.deudas.length, 1, "lo reconoce por el teléfono");
  assert.match(a.datos.antecedentes.deudas[0].debe, /contraprestación/);
  assert.equal((await S.api("POST", "/api/espacios/antecedentes", { token: T.mesa, cuerpo: { telefono: "3834777777" } })).status, 403);
});

test("devolución con daños: la anota el responsable y frena el cierre hasta que se resuelve", async () => {
  const ruta = `/api/espacios/pedidos/${D.pFin}/devolucion`;
  assert.equal((await S.api("POST", ruta, { token: T.autoridad, cuerpo: { devolucion: "bien" } })).status, 403);
  assert.equal((await S.api("POST", ruta, { token: T.responsable, cuerpo: { devolucion: "con_danos" } })).status, 400);
  let r = await S.api("POST", ruta, { token: T.responsable, cuerpo: { devolucion: "con_danos", devolucion_detalle: "Se rompió un vidrio" } });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  await cambiar(T.equipo, D.pFin, { contra_entregada: true });
  r = await cambiar(T.equipo, D.pFin, { estado: "completado" });
  assert.equal(r.status, 400);
  assert.match(r.datos.message, /daños/);
  assert.match(r.datos.message, /comodato/, "sin comodato no hay cumplimiento");
  assert.match(r.datos.message, /seguro/);
  const v = (await S.api("GET", `/api/collections/esp_pedidos/records/${D.pFin}`, { token: T.equipo })).datos;
  assert.equal(v.danos_vence, dentroDe(3), "los daños tienen fecha para resolverse");
  r = await cambiar(T.equipo, D.pFin, { danos_resueltos: true, convenio_firmado: true, seguro_no_va: true, estado: "completado" });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.estado, "completado");
  assert.equal(r.datos.devolucion_por, "Persona responsable");
});

test("el estado avanza solo con la fecha del evento", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const mover = (id, desde, hasta, hi, hf) => {
    const db = new DatabaseSync(`${S.dir}/data.db`);
    db.exec("PRAGMA busy_timeout=5000");
    db.prepare("UPDATE esp_pedidos SET fecha_desde=?, fecha_hasta=?, hora_inicio=?, hora_fin=? WHERE id=?").run(desde, hasta, hi, hf, id);
    db.close();
  };
  const estado = async () => (await S.api("GET", `/api/collections/esp_pedidos/records/${D.p3.id}`, { token: T.equipo })).datos.estado;
  assert.equal(await estado(), "aprobado");
  mover(D.p3.id, dentroDe(-1), dentroDe(1), "10:00", "12:00");
  await S.correrTarea("espacios_estados");
  assert.equal(await estado(), "en_proceso");
  mover(D.p3.id, dentroDe(-2), dentroDe(-1), "10:00", "12:00");
  await S.correrTarea("espacios_estados");
  assert.equal(await estado(), "finalizado");
  const h = await S.api("GET", `/api/collections/esp_historial/records?filter=${encodeURIComponent("quien_nombre='Automático'")}`, { token: T.director });
  assert.equal(h.datos.totalItems, 2);
});

test("resumen de la semana por sede, con lo que se suspende", async () => {
  const r = await S.api("GET", `/api/espacios/semana?desde=${dentroDe(40)}`, { token: T.responsable });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  const capital = r.datos.sedes.find((s) => s.nombre === "Polideportivo Capital");
  assert.ok(capital.eventos.some((e) => e.codigo === "E-001"));
  assert.ok(capital.actividades.some((a) => a.nombre === "Vóley infantil"));
  assert.match(r.datos.texto, /Acto de fin de año/);
  assert.match(r.datos.texto, /\*Polideportivo Norte\*\nSin eventos esta semana/);
  assert.equal((await S.api("GET", "/api/espacios/semana")).status, 401);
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
  assert.ok(!/\[(historial|eventos|pedidos|reglas|arranque|ciclo|correo|semana)\] (no se pud|falla)/.test(log), log);
});
