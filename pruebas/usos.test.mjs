// Un evento con varios espacios de una sede, días sueltos y días sacados.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { arrancar, ADMIN, dentroDe, A } from "./servidor.mjs";
import { sesionLista } from "./navegador.mjs";

let S, t, resp;
const D = {};
const crear = async (tabla, cuerpo) => {
  const r = await S.api("POST", `/api/collections/${tabla}/records`, { token: t, cuerpo });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  return r.datos;
};
before(async () => {
  S = await arrancar();
  t = (await sesionLista(S, ADMIN.email, ADMIN.clave)).token;
  D.sede = (await crear("esp_sedes", { nombre: "Poli", activa: true })).id;
  D.otra = (await crear("esp_sedes", { nombre: "Predio", activa: true })).id;
  const u = await crear("usuarios", { email: "resp@prueba.local", nombre: "Resp", rol: "responsable", activo: true, password: "resp12345678", passwordConfirm: "resp12345678" });
  const espacio = async (nombre, extra) => (await crear("esp_espacios", { nombre, sede: D.sede, activo: true, en_formulario: true, ...extra })).id;
  D.a = await espacio("Cancha A");
  D.b = await espacio("Cancha B", { responsables: [u.id] });
  D.c = await espacio("Pista");
  D.lejos = await espacio("Playón", { sede: D.otra });
  D.interno = await espacio("Depósito", { en_formulario: false });
  resp = (await sesionLista(S, "resp@prueba.local", "resp12345678")).token;
});
after(() => S?.cerrar());

const base = {
  institucion_nombre: "Club Sur", institucion_tipo: "club", solicitante_nombre: "Ana Paz", solicitante_telefono: "3834111222", solicitante_email: "ana@ejemplo.com",
  titulo: "Encuentro", tipo_evento: "deportivo", asistentes: 30, hora_inicio: "18:00", hora_fin: "20:00", acepta_condiciones: true,
};
const pedir = (extra, token) => S.api("POST", "/api/espacios/pedidos", { token, cuerpo: { ...base, fecha_desde: dentroDe(40), ...extra } });
const cambiar = (id, cuerpo, token = t) => S.api("PATCH", `/api/collections/esp_pedidos/records/${id}`, { token, cuerpo });
const leer = async (id) => (await S.api("GET", `/api/collections/esp_pedidos/records/${id}`, { token: t })).datos;
const disp = async (cuerpo, token) => (await S.api("POST", "/api/espacios/disponibilidad", { token, cuerpo: { hora_inicio: "18:00", hora_fin: "20:00", ...cuerpo } })).datos;
const agenda = async (desde, hasta, token = t) => (await S.api("GET", `/api/espacios/agenda?desde=${desde}&hasta=${hasta}`, { token })).datos.items;
/** El primer lunes a partir de 50 días. */
const lunes = () => {
  let f = dentroDe(50);
  while (A.diaSemana(f) !== "lun") f = A.sumarDias(f, 1);
  return f;
};

test("un pedido con dos espacios es un solo evento que ocupa los dos", async () => {
  const dia = dentroDe(40);
  let r = await pedir({ espacios: [D.a, D.lejos] });
  assert.match(r.datos.message, /misma sede/);
  r = await pedir({ espacios: [D.a, D.interno] });
  assert.match(r.datos.message, /no está disponible/);
  r = await pedir({ espacios: [] });
  assert.match(r.datos.message, /Elegí el espacio/);
  r = await pedir({ espacios: [D.a, D.b], usos: [{ espacio: D.b, que: "Entrada en calor", hora_inicio: "19:00", hora_fin: "18:00" }] });
  assert.match(r.datos.message, /horario propio/);
  r = await pedir({ espacios: [D.a, D.b, D.a], usos: [{ espacio: D.b, que: "Entrada en calor", hora_inicio: "17:00", hora_fin: "18:00" }, { espacio: D.c, que: "Nada" }] });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  D.cod = r.datos.codigo;
  const l = (await S.api("GET", "/api/collections/esp_pedidos/records", { token: t })).datos;
  assert.equal(l.totalItems, 1, "los rechazados no dejan nada");
  const p = l.items[0];
  D.id = p.id;
  assert.deepEqual([p.espacio, p.espacios], [D.a, [D.a, D.b]]);
  assert.deepEqual(p.usos.map((u) => [u.espacio, u.que]), [[D.b, "Entrada en calor"]]);

  // Cada espacio se ocupa en su horario; el tercero queda libre.
  assert.equal((await disp({ espacio: D.a, fecha_desde: dia })).estado, "condicionada");
  assert.equal((await disp({ espacio: D.b, fecha_desde: dia })).estado, "libre", "ahí es de 17 a 18");
  assert.equal((await disp({ espacio: D.b, fecha_desde: dia, hora_inicio: "17:30" })).estado, "condicionada");
  assert.equal((await disp({ espacio: D.c, fecha_desde: dia })).estado, "libre");
  // Al pedir varios se dice cuál se pisa, sin decir con qué.
  const d = await disp({ espacios: [D.a, D.c], fecha_desde: dia });
  assert.deepEqual(d.cuales, [{ espacio: D.a, nombre: "Cancha A", estado: "condicionada", fechas: [dia] }]);
  assert.ok(!d.conflictos);
  assert.equal((await disp({ espacios: [D.a, D.c], fecha_desde: dia }, t)).conflictos[0].espacio, D.a);

  const s = (await S.api("GET", `/api/espacios/seguimiento/${D.cod}`)).datos;
  assert.equal(s.espacio, "Cancha A y Cancha B");
  assert.deepEqual(s.detalle, ["Cancha B: Entrada en calor, de 17:00 a 18:00"]);
  const ayuda = (await S.api("GET", `/api/espacios/pedidos/${D.id}/ayuda`, { token: t })).datos;
  assert.match(ayuda.mensaje.texto, /Cancha A y Cancha B \(Poli\), el .+\n- Cancha B: Entrada en calor/);
});

test("aprobado: cada responsable lo ve, y calendario y semana muestran cada espacio", async () => {
  const dia = dentroDe(40);
  assert.equal((await S.api("GET", "/api/collections/esp_pedidos/records", { token: resp })).datos.totalItems, 0);
  assert.equal((await cambiar(D.id, { estado: "aprobado", necesidades: ["sillas"] })).status, 200);
  assert.equal((await S.api("GET", "/api/collections/esp_pedidos/records", { token: resp })).datos.totalItems, 1, "es responsable del segundo espacio");
  const ag = await agenda(dia, dia);
  assert.deepEqual(ag.map((i) => [i.espacio, i.desde, i.que]), [[D.b, "17:00", "Entrada en calor"], [D.a, "18:00", ""]]);
  const sem = (await S.api("GET", `/api/espacios/semana?desde=${dia}`, { token: t })).datos.sedes.find((x) => x.id === D.sede);
  assert.equal(sem.eventos.length, 2);
  const tareas = (await S.api("GET", "/api/collections/esp_tareas/records", { token: t })).datos.items.map((x) => x.titulo);
  assert.ok(tareas.includes("Limpieza: Cancha A y Cancha B (E-001)"), tareas.join());

  // Corregir qué hacen ahí no es moverlo; emparejar el horario, sí.
  assert.equal((await cambiar(D.id, { avisado: true })).status, 200);
  assert.equal((await cambiar(D.id, { usos: [{ espacio: D.b, que: "Precalentamiento", hora_inicio: "17:00", hora_fin: "18:00" }] })).datos.avisado, true);
  const r = await cambiar(D.id, { usos: [] });
  assert.equal(r.datos.avisado, false);
  const juntos = (await S.api("GET", `/api/espacios/semana?desde=${dia}`, { token: t })).datos.sedes.find((x) => x.id === D.sede).eventos;
  assert.deepEqual(juntos.map((x) => x.espacio), ["Cancha A y Cancha B"], "a la misma hora, un solo renglón");
});

test("sumar un espacio ocupado pide el motivo; no se borra un espacio en uso", async () => {
  const dia = dentroDe(40);
  const r = await pedir({ espacio: D.c, titulo: "Carrera" }, t);
  assert.equal(r.status, 200, "el campo de siempre sigue andando");
  assert.deepEqual((await leer(r.datos.id)).espacios, [D.c]);
  assert.equal((await cambiar(r.datos.id, { estado: "aprobado" })).status, 200);
  let c = await cambiar(D.id, { espacios: [D.a, D.b, D.c] });
  assert.equal(c.status, 400);
  assert.match(c.datos.message, /Carrera \(Pista, /);
  c = await cambiar(D.id, { espacios: [D.a, D.b, D.c], conflicto_motivo: "Se comparte la pista" });
  assert.equal(c.status, 200, JSON.stringify(c.datos));
  assert.equal((await S.api("DELETE", `/api/collections/esp_espacios/records/${D.b}`, { token: t })).status, 400);
  // Un bloqueo en uno solo de los espacios también avisa cuál es.
  await crear("esp_bloqueos", { titulo: "Pintura", espacios: [D.b], desde: A.sumarDias(dia, 1), hasta: A.sumarDias(dia, 1) });
  const b = await pedir({ espacios: [D.a, D.b], fecha_desde: A.sumarDias(dia, 1) });
  assert.match(b.datos.message, /reservada por la Secretaría.*Cancha B: /);
  const h = (await S.api("GET", `/api/collections/esp_historial/records?filter=${encodeURIComponent(`pedido='${D.id}'`)}&sort=-created`, { token: t })).datos.items[0];
  assert.deepEqual(h.cambios.espacios, { antes: "Cancha A, Cancha B", despues: "Cancha A, Cancha B, Pista" });
  assert.ok(!h.cambios.espacio);
});

test("días sueltos: lunes y miércoles sí, martes no; cada uno con su horario", async () => {
  const lun = lunes();
  const mie = A.sumarDias(lun, 2);
  const f = (fecha, a, b) => ({ fecha, hora_inicio: a, hora_fin: b });
  let r = await pedir({ espacio: D.a, fechas: [f(lun, "18:00", "20:00"), f(lun, "20:00", "21:00")] });
  assert.match(r.datos.message, /repetido/);
  r = await pedir({ espacio: D.a, titulo: "Sueltos", fecha_desde: mie, fechas: [f(mie, "09:00", "11:00"), f(lun, "18:00", "20:00")] }, t);
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  D.sueltos = r.datos.id;
  const p = await leer(D.sueltos);
  assert.deepEqual([p.fecha_desde, p.fecha_hasta, p.hora_inicio, p.fechas.length], [lun, mie, "18:00", 2]);
  assert.deepEqual((await agenda(lun, A.sumarDias(lun, 6))).map((i) => [i.fecha, i.desde]), [[lun, "18:00"], [mie, "09:00"]]);
  assert.equal((await disp({ espacio: D.a, fecha_desde: A.sumarDias(lun, 1) })).estado, "libre", "el martes queda libre");
  // Una consulta de varios días dice cuáles se pisan.
  const d = await disp({ espacio: D.a, fecha_desde: lun, fecha_hasta: A.sumarDias(lun, 4), hora_inicio: "08:00" });
  assert.deepEqual(d.cuales[0].fechas, [lun, mie]);
  const ayuda = (await S.api("GET", `/api/espacios/pedidos/${D.sueltos}/ayuda`, { token: t })).datos;
  assert.match(ayuda.mensaje.texto, /el lunes \d\d\/\d\d de 18:00 a 20:00 y el miércoles \d\d\/\d\d de 09:00 a 11:00/);
  // Pasarlo a un solo día lo limpia.
  r = await cambiar(D.sueltos, { fechas: [], fecha_desde: mie, fecha_hasta: mie });
  assert.deepEqual([r.datos.fechas, r.datos.fecha_desde, r.datos.fecha_hasta], [[], mie, mie]);
});

test("se puede sacar un día de algo corrido o semanal, y ese día queda libre", async () => {
  const lun = A.sumarDias(lunes(), 14);
  const mie = A.sumarDias(lun, 2);
  let r = await pedir({ espacio: D.a, titulo: "Corridos", fecha_desde: lun, fecha_hasta: A.sumarDias(lun, 4), sin_fechas: [mie] }, t);
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal((await disp({ espacio: D.a, fecha_desde: mie })).estado, "libre");
  assert.equal((await agenda(lun, A.sumarDias(lun, 6))).length, 4);
  const id = r.datos.id;
  r = await cambiar(id, { sin_fechas: [] });
  assert.equal((await disp({ espacio: D.a, fecha_desde: mie })).estado, "condicionada");
  r = await pedir({ espacio: D.b, titulo: "Semanal", fecha_desde: lun, fecha_hasta: A.sumarDias(lun, 21), dias_semana: ["lun"], sin_fechas: [A.sumarDias(lun, 7)] }, t);
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal((await disp({ espacio: D.b, fecha_desde: A.sumarDias(lun, 7) })).estado, "libre");
  assert.equal((await disp({ espacio: D.b, fecha_desde: A.sumarDias(lun, 14) })).estado, "condicionada");
});

test("la devolución la anota el responsable de cualquiera de los espacios, y lo exportado trae todo", async () => {
  const db = new DatabaseSync(`${S.dir}/data.db`);
  db.exec("PRAGMA busy_timeout = 3000");
  db.prepare("UPDATE esp_pedidos SET fecha_desde = ?, fecha_hasta = ?, estado = 'finalizado' WHERE id = ?").run(dentroDe(-1), dentroDe(-1), D.id);
  db.close();
  const r = await S.api("POST", `/api/espacios/pedidos/${D.id}/devolucion`, { token: resp, cuerpo: { devolucion: "bien" } });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  const x = (await S.api("GET", "/api/espacios/exportar", { token: t })).datos.datos.esp_pedidos.find((p) => p.id === D.id);
  assert.deepEqual(x.espacios, [D.a, D.b, D.c]);
  assert.deepEqual(x.fechas, []);
});
