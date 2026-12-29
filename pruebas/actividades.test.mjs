// Actividades fijas completas, y las que pide una institución: entran como un
// pedido y, al aprobarse, quedan solas en Actividades fijas.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { arrancar, ADMIN, dentroDe, A } from "./servidor.mjs";
import { sesionLista } from "./navegador.mjs";

let S, t, resp;
const D = {};
const api = (m, ruta, cuerpo, token = t) => S.api(m, ruta, { token, cuerpo });
const crear = async (tabla, cuerpo, token = t) => {
  const r = await api("POST", `/api/collections/${tabla}/records`, cuerpo, token);
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  return r.datos;
};
const fijas = async () => (await api("GET", "/api/collections/esp_actividades/records?sort=created")).datos.items;
const leer = async (id) => (await api("GET", `/api/collections/esp_pedidos/records/${id}`)).datos;
const cambiar = (id, cuerpo) => api("PATCH", `/api/collections/esp_pedidos/records/${id}`, cuerpo);
const disp = async (cuerpo, token) => (await api("POST", "/api/espacios/disponibilidad", { hora_inicio: "18:00", hora_fin: "20:00", ...cuerpo }, token)).datos;
const agenda = async (desde, hasta) => (await api("GET", `/api/espacios/agenda?desde=${desde}&hasta=${hasta}`)).datos.items;
const semana = async (dia) => (await api("GET", `/api/espacios/semana?desde=${dia}`)).datos.sedes.find((x) => x.id === D.sede);
/** El primer lunes a partir de `n` días. */
const lunes = (n) => {
  let f = dentroDe(n);
  while (A.diaSemana(f) !== "lun") f = A.sumarDias(f, 1);
  return f;
};

before(async () => {
  S = await arrancar();
  t = (await sesionLista(S, ADMIN.email, ADMIN.clave)).token;
  D.sede = (await crear("esp_sedes", { nombre: "Poli", activa: true })).id;
  D.otra = (await crear("esp_sedes", { nombre: "Predio", activa: true })).id;
  const u = await crear("usuarios", { email: "resp@prueba.local", nombre: "Resp", rol: "responsable", activo: true, password: "resp12345678", passwordConfirm: "resp12345678" });
  const espacio = async (nombre, extra) => (await crear("esp_espacios", { nombre, sede: D.sede, activo: true, en_formulario: true, ...extra })).id;
  D.a = await espacio("Cancha A", { responsables: [u.id] });
  D.b = await espacio("Cancha B", { responsables: [u.id] });
  D.c = await espacio("Pista");
  D.lejos = await espacio("Playón", { sede: D.otra });
  D.inst = (await crear("esp_instituciones", { nombre: "Instituto Norte", tipo: "otro" })).id;
  resp = (await sesionLista(S, "resp@prueba.local", "resp12345678")).token;
});
after(() => S?.cerrar());

test("una actividad fija guarda todo: varios espacios, horario por día, recesos y contactos", async () => {
  const lun = lunes(10);
  const datos = {
    nombre: "Escuela de vóley", espacios: [D.a, D.b], dias: ["mie", "lun"], hora_inicio: "18:00", hora_fin: "20:00",
    horarios: [{ dia: "mie", hora_inicio: "17:00", hora_fin: "19:00" }, { dia: "lun", hora_inicio: "18:00", hora_fin: "20:00" }, { dia: "vie", hora_inicio: "08:00", hora_fin: "09:00" }],
    recesos: [{ desde: A.sumarDias(lun, 7), hasta: A.sumarDias(lun, 13) }], usos: [{ espacio: D.b, que: "Categorías chicas" }],
    institucion: D.inst, disciplina: "voley", area: "instituto", dirigida: "6 a 12 años", asistentes: 30, responsable_nombre: "Profe Paz", responsable_telefono: "3834111222",
    responsable_email: "profe@ejemplo.com", contacto2_nombre: "Ayudante", contacto2_telefono: "3834333444", necesidades: ["sillas", "inventada"], necesidades_detalle: "10 sillas",
    cobra_entrada: true, valor_entrada: 5000, descripcion: "Traen sus pelotas", activa: true,
  };
  let r = await api("POST", "/api/collections/esp_actividades/records", { ...datos, espacios: [D.a, D.lejos] });
  assert.match(r.datos.message, /misma sede/);
  r = await api("POST", "/api/collections/esp_actividades/records", { ...datos, recesos: [{ desde: lun, hasta: A.sumarDias(lun, -1) }] });
  assert.match(r.datos.message, /recesos/);
  r = await api("POST", "/api/collections/esp_actividades/records", { ...datos, horarios: [{ dia: "mie", hora_inicio: "19:00", hora_fin: "18:00" }] });
  assert.match(r.datos.message, /horario de cada día/);
  const a = await crear("esp_actividades", datos);
  D.voley = a.id;
  assert.equal(a.espacio, D.a);
  assert.deepEqual(a.horarios, [{ dia: "mie", hora_inicio: "17:00", hora_fin: "19:00" }], "solo los días con otro horario");
  assert.deepEqual(a.necesidades, ["sillas"]);
  assert.equal(a.valor_entrada, 5000);

  // Ocupa los dos espacios, cada día a su hora, y en el receso los libera.
  const mie = A.sumarDias(lun, 2);
  assert.deepEqual((await agenda(lun, A.sumarDias(lun, 6))).map((i) => [i.fecha, i.espacio, i.desde]).sort(), [[lun, D.a, "18:00"], [lun, D.b, "18:00"], [mie, D.a, "17:00"], [mie, D.b, "17:00"]].sort());
  assert.equal((await disp({ espacio: D.b, fecha_desde: mie, hora_inicio: "19:00", hora_fin: "20:00" })).estado, "libre");
  assert.equal((await disp({ espacio: D.b, fecha_desde: mie, hora_inicio: "17:00", hora_fin: "18:00" })).estado, "condicionada");
  assert.equal((await disp({ espacio: D.a, fecha_desde: A.sumarDias(lun, 7) })).estado, "libre");
  assert.equal((await disp({ espacio: D.a, fecha_desde: A.sumarDias(lun, 14) })).estado, "condicionada");
});

test("la semana le dice al encargado quiénes van, qué necesitan y cuándo hay receso", async () => {
  const lun = lunes(10);
  const s = await semana(lun);
  assert.deepEqual(s.actividades.map((a) => [a.espacio, a.dias.join(), a.desde]), [["Cancha A y Cancha B", "mie", "17:00"], ["Cancha A y Cancha B", "lun", "18:00"]]);
  const a = s.actividades[0];
  assert.deepEqual([a.institucion, a.telefono, a.contacto2, a.personas, a.necesitan, a.observaciones, a.dirigida], ["Instituto Norte", "3834111222", "Ayudante, 3834333444", 30, "Sillas (10 sillas)", "Traen sus pelotas", "6 a 12 años"]);
  assert.match(s.texto_actividades, /Escuela de vóley: miércoles, 17:00 a 19:00, Cancha A y Cancha B \(Instituto Norte, Profe Paz\)\. Van 30 personas\. Necesitan: Sillas/);
  assert.ok(!s.texto_actividades.includes("3834111222"), "los teléfonos no van en lo que se copia al grupo");
  const r = await semana(A.sumarDias(lun, 7));
  assert.equal(r.actividades.length, 1);
  assert.match(r.texto_actividades, /No se hace por receso: lunes .*miércoles/);
});

test("lo que se cargaba antes, con un espacio y los datos de siempre, sigue valiendo", async () => {
  const a = await crear("esp_actividades", { espacio: D.c, nombre: "Atletismo", dias: ["mar"], hora_inicio: "08:00", hora_fin: "10:00", activa: true }, t);
  assert.deepEqual(a.espacios, [D.c]);
  // Mudarla cambiando solo `espacio` también anda.
  let r = await api("PATCH", `/api/collections/esp_actividades/records/${a.id}`, { espacio: D.a });
  assert.deepEqual(r.datos.espacios, [D.a]);
  // El encargado edita la suya, pero no la lleva a un espacio ajeno.
  r = await api("PATCH", `/api/collections/esp_actividades/records/${a.id}`, { espacios: [D.a, D.b] }, resp);
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  r = await api("PATCH", `/api/collections/esp_actividades/records/${a.id}`, { espacios: [D.a, D.c] }, resp);
  assert.equal(r.status, 403);
  assert.equal((await api("DELETE", `/api/collections/esp_actividades/records/${a.id}`)).status, 204);
});

const base = {
  clase: "actividad", institucion_nombre: "Club Sur", institucion_tipo: "club", solicitante_nombre: "Ana Paz", solicitante_telefono: "3834111222", solicitante_email: "ana@ejemplo.com",
  titulo: "Escuelita de básquet", disciplina: "basquet", asistentes: 25, hora_inicio: "09:00", hora_fin: "11:00", dias_semana: ["mar", "jue"], acepta_condiciones: true,
};
const pedir = (extra, token = "") => S.api("POST", "/api/espacios/pedidos", { token, cuerpo: { ...base, espacios: [D.c], ...extra } });

test("una institución pide una actividad: qué se controla", async () => {
  const lun = lunes(40);
  const fechas = { fecha_desde: lun, fecha_hasta: A.sumarDias(lun, 60) };
  assert.match((await pedir({ ...fechas, dias_semana: [] })).datos.message, /qué días de la semana/);
  assert.match((await pedir({ fecha_desde: lun })).datos.message, /hasta qué día/);
  assert.match((await pedir({ ...fechas, disciplina: "" })).datos.message, /disciplina/);
  assert.match((await pedir({ fecha_desde: lun, fecha_hasta: A.sumarDias(lun, 800) })).datos.message, /hasta un año/);
  assert.match((await pedir({ fecha_desde: lun, fecha_hasta: lun })).datos.message, /no cae ninguno/);
  assert.match((await pedir({ ...fechas, recesos: [{ desde: lun, hasta: A.sumarDias(lun, 90) }] })).datos.message, /no queda ningún día/);
  const r = await pedir({ ...fechas, titulo: "" });
  assert.match(r.datos.message, /nombre de la actividad/);
  assert.equal((await api("GET", "/api/collections/esp_pedidos/records")).datos.totalItems, 0);
});

test("entra para evaluar, y al aprobarla queda sola en Actividades fijas sin ocupar dos veces", async () => {
  const lun = lunes(40);
  const mar = A.sumarDias(lun, 1);
  const jue = A.sumarDias(lun, 3);
  const r = await pedir({
    fecha_desde: lun, fecha_hasta: A.sumarDias(lun, 62), horarios: [{ dia: "jue", hora_inicio: "10:00", hora_fin: "12:00" }], recesos: [{ desde: A.sumarDias(lun, 14), hasta: A.sumarDias(lun, 20) }],
    dirigida: "Mayores de 8", contacto2_nombre: "Leo", contacto2_telefono: "3834000111", necesidades: ["sillas"], cobra_entrada: true, valor_entrada: 3000, descripcion: "Traen todo", armado: true, armado_fecha: lun, tipo_evento: "cultural",
  });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.codigo_corto, "E-001");
  D.pub = r.datos.codigo;
  let p = (await api("GET", "/api/collections/esp_pedidos/records")).datos.items[0];
  D.ped = p.id;
  // Empieza y termina en un día que se hace; lo que es solo de eventos no queda.
  assert.deepEqual([p.clase, p.fecha_desde, p.fecha_hasta, p.armado, p.tipo_evento], ["actividad", mar, A.sumarDias(lun, 59), false, ""]);
  assert.equal((await fijas()).length, 1, "todavía no está en Actividades fijas");
  assert.deepEqual((await agenda(lun, A.sumarDias(lun, 6))).filter((i) => i.espacio === D.c).map((i) => [i.tipo, i.clase, i.fecha, i.desde]), [["pedido", "actividad", mar, "09:00"], ["pedido", "actividad", jue, "10:00"]]);

  const s = (await S.api("GET", `/api/espacios/seguimiento/${D.pub}`)).datos;
  assert.deepEqual([s.clase, s.horarios.length, s.recesos.length], ["actividad", 1, 1]);
  const ayuda = (await api("GET", `/api/espacios/pedidos/${D.ped}/ayuda`)).datos;
  assert.match(ayuda.mensaje.texto, /los martes de 09:00 a 11:00 y los jueves de 10:00 a 12:00, del martes .* con receso del lunes .* al domingo/);

  const ok = await cambiar(D.ped, { estado: "aprobado", area: "escuela_deportiva" });
  assert.equal(ok.status, 200, JSON.stringify(ok.datos));
  const a = (await fijas())[1];
  D.fija = a.id;
  p = await leer(D.ped);
  assert.deepEqual(
    [a.pedido, a.nombre, a.espacio, a.espacios, a.dias, a.hora_inicio, a.desde, a.hasta, a.institucion, a.disciplina, a.area, a.dirigida, a.asistentes, a.responsable_nombre, a.responsable_telefono, a.responsable_email, a.contacto2_nombre, a.necesidades, a.cobra_entrada, a.valor_entrada, a.descripcion, a.activa],
    [D.ped, "Escuelita de básquet", D.c, [D.c], ["mar", "jue"], "09:00", mar, A.sumarDias(lun, 59), p.institucion, "basquet", "escuela_deportiva", "Mayores de 8", 25, "Ana Paz", "3834111222", "ana@ejemplo.com", "Leo", ["sillas"], true, 3000, "Traen todo", true],
  );
  assert.deepEqual([a.horarios, a.recesos], [p.horarios, p.recesos]);
  // Un solo renglón por día en el calendario, y enlaza con su pedido.
  assert.deepEqual((await agenda(lun, A.sumarDias(lun, 6))).filter((i) => i.espacio === D.c).map((i) => [i.tipo, i.pedido, i.fecha]), [["actividad", D.ped, mar], ["actividad", D.ped, jue]]);
  assert.equal((await semana(lun)).eventos.length, 0);
  // No se pisa consigo misma, pero a otro sí le avisa.
  assert.equal((await disp({ id: D.ped, clase: "actividad", espacio: D.c, dias_semana: ["mar"], fecha_desde: mar, fecha_hasta: A.sumarDias(mar, 7), hora_inicio: "09:00", hora_fin: "11:00" }, t)).estado, "libre");
  assert.equal((await disp({ espacio: D.c, fecha_desde: mar, hora_inicio: "10:00", hora_fin: "12:00" })).estado, "condicionada");
  // Las tareas son lo que pidieron: la limpieza de siempre no se suma.
  const tareas = (await api("GET", "/api/collections/esp_tareas/records")).datos.items.map((x) => x.titulo);
  assert.deepEqual(tareas, ["Sillas (E-001)"]);
  const h = (await api("GET", `/api/collections/esp_historial/records?filter=${encodeURIComponent(`pedido='${D.ped}'`)}&sort=created`)).datos.items.map((x) => x.resumen);
  assert.deepEqual(h, ["Cargó la actividad E-001 (Escuelita de básquet)", "Pasó la actividad E-001 a «Aprobado»"]);
});

test("se cambia desde el pedido y la actividad acompaña; suelta no se toca", async () => {
  for (const [m, c] of [["PATCH", { nombre: "Otra" }], ["DELETE", undefined]]) {
    const r = await api(m, `/api/collections/esp_actividades/records/${D.fija}`, c);
    assert.equal(r.status, 400);
    assert.match(r.datos.message, /salió del pedido E-001/);
  }
  let r = await cambiar(D.ped, { espacios: [D.c, D.b], horarios: [], titulo: "Escuelita de básquet mixta" });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  let a = (await fijas()).find((x) => x.id === D.fija);
  assert.deepEqual([a.nombre, a.espacios, a.horarios], ["Escuelita de básquet mixta", [D.c, D.b], []]);
  r = await cambiar(D.ped, { clase: "evento" });
  assert.match(r.datos.message, /antes de decidir/);
  // Marcar algo que no la cambia no la vuelve a escribir.
  const antes = a.updated;
  await cambiar(D.ped, { avisado: true });
  a = (await fijas()).find((x) => x.id === D.fija);
  assert.equal(a.updated, antes);
});

test("si se da de baja, libera el lugar; si ya venía haciéndose, queda lo hecho", async () => {
  const mar = A.sumarDias(lunes(40), 1);
  let r = await cambiar(D.ped, { estado: "inviable", motivo: "Se bajaron", se_bajo: true });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.ok(!(await fijas()).some((x) => x.id === D.fija));
  assert.equal((await disp({ espacio: D.c, fecha_desde: mar, hora_inicio: "09:00", hora_fin: "11:00" })).estado, "libre");
  // Reabrir y aprobar la vuelve a poner.
  await cambiar(D.ped, { estado: "evaluacion" });
  r = await cambiar(D.ped, { estado: "aprobado" });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  const a = (await fijas()).find((x) => x.pedido === D.ped);
  assert.ok(a);
  // Como si hubiera empezado hace tres semanas.
  const db = new DatabaseSync(`${S.dir}/data.db`);
  db.exec("PRAGMA busy_timeout = 3000");
  db.prepare("UPDATE esp_pedidos SET fecha_desde = ?, estado = 'en_proceso' WHERE id = ?").run(dentroDe(-21), D.ped);
  db.prepare("UPDATE esp_actividades SET desde = ? WHERE id = ?").run(dentroDe(-21), a.id);
  db.close();
  r = await cambiar(D.ped, { estado: "inviable", motivo: "Dejaron de venir" });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  const fin = (await fijas()).find((x) => x.pedido === D.ped);
  assert.equal(fin.hasta, dentroDe(-1));
  assert.equal((await disp({ espacio: D.c, fecha_desde: mar, hora_inicio: "09:00", hora_fin: "11:00" })).estado, "libre");
});

test("borrar un espacio no se lleva la actividad que usa otro; la disciplina en uso no se quita", async () => {
  const x = (await crear("esp_espacios", { nombre: "Provisorio", sede: D.sede, activo: true })).id;
  const a = await crear("esp_actividades", { espacios: [x, D.a], nombre: "Mixta", dias: ["sab"], hora_inicio: "08:00", hora_fin: "09:00", activa: true });
  assert.equal((await api("DELETE", `/api/collections/esp_espacios/records/${x}`)).status, 204);
  const q = (await fijas()).find((y) => y.id === a.id);
  assert.deepEqual([q.espacio, q.espacios], [D.a, [D.a]]);
  const cfg = (await api("GET", "/api/collections/esp_config/records")).datos.items[0];
  const guardar = (disciplina) => api("PATCH", `/api/collections/esp_config/records/${cfg.id}`, { listas: { disciplina } });
  assert.match((await guardar(cfg.listas.disciplina.filter((d) => d.clave !== "basquet"))).datos.message, /ya se usó/);
  const r = await guardar([...cfg.listas.disciplina, { nombre: "Pádel" }]);
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  // La nueva sirve en los dos lados.
  assert.equal((await crear("esp_actividades", { espacio: D.a, nombre: "Pádel", disciplina: "padel", dias: ["dom"], hora_inicio: "08:00", hora_fin: "09:00", activa: true })).disciplina, "padel");
  const lun = lunes(100);
  assert.equal((await pedir({ disciplina: "padel", titulo: "Pádel", fecha_desde: lun, fecha_hasta: A.sumarDias(lun, 20) })).status, 200);
});
