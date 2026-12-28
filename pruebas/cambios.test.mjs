// Lo que pasa cuando las cosas cambian: pedidos que se repiten cada semana,
// un aprobado que se corre de fecha, uno que no se hace, lo recibido.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { arrancar, ADMIN, dentroDe, A } from "./servidor.mjs";
import { sesionLista } from "./navegador.mjs";

let S;
let t; // administrador
let mesa;
const D = {};

before(async () => {
  S = await arrancar();
  t = (await sesionLista(S, ADMIN.email, ADMIN.clave)).token;
  const crear = async (tabla, cuerpo) => {
    const r = await S.api("POST", `/api/collections/${tabla}/records`, { token: t, cuerpo });
    assert.equal(r.status, 200, JSON.stringify(r.datos));
    return r.datos;
  };
  D.crear = crear;
  D.sede = (await crear("esp_sedes", { nombre: "Poli", activa: true })).id;
  D.cancha = (await crear("esp_espacios", { nombre: "Cancha", sede: D.sede, activo: true, en_formulario: true, valor_hora: 9000 })).id;
  await crear("usuarios", { email: "mesa@prueba.local", nombre: "Mesa", rol: "mesa", activo: true, password: "mesa12345678", passwordConfirm: "mesa12345678" });
  mesa = (await sesionLista(S, "mesa@prueba.local", "mesa12345678")).token;
});
after(() => S?.cerrar());

const pedir = (extra, token) =>
  S.api("POST", "/api/espacios/pedidos", {
    token,
    cuerpo: {
      institucion_nombre: "Club Sur", institucion_tipo: "club", solicitante_nombre: "Ana Paz", solicitante_telefono: "3834111222", solicitante_email: "ana@ejemplo.com",
      titulo: "Partidos", tipo_evento: "deportivo", asistentes: 30, espacio: D.cancha, fecha_desde: dentroDe(40), hora_inicio: "20:00", hora_fin: "22:00", acepta_condiciones: true, ...extra,
    },
  });
const cambiar = (id, cuerpo, token = t) => S.api("PATCH", `/api/collections/esp_pedidos/records/${id}`, { token, cuerpo });
const leer = async (id) => (await S.api("GET", `/api/collections/esp_pedidos/records/${id}`, { token: t })).datos;
const tareas = async (id) => (await S.api("GET", `/api/collections/esp_tareas/records?filter=${encodeURIComponent(`pedido='${id}'`)}`, { token: t })).datos.items;
/** El primer martes a partir de 40 días. */
const martes = () => {
  let f = dentroDe(40);
  while (A.diaSemana(f) !== "mar") f = A.sumarDias(f, 1);
  return f;
};

test("un pedido que se repite ocupa solo sus días", async () => {
  const ini = martes();
  const fin = A.sumarDias(ini, 7 * 12 + 2);
  let r = await pedir({ fecha_desde: ini, fecha_hasta: fin });
  assert.equal(r.status, 400, "88 días corridos no");
  assert.match(r.datos.message, /Se repite cada semana/);
  r = await pedir({ fecha_desde: A.sumarDias(ini, 1), fecha_hasta: fin, dias_semana: ["mar", "jue"] });
  assert.match(r.datos.message, /primer día/);
  r = await pedir({ fecha_desde: ini, fecha_hasta: fin, dias_semana: ["jue", "mar", "mar"] }, t);
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  D.semanal = r.datos.id;
  assert.deepEqual((await leer(D.semanal)).dias_semana, ["mar", "jue"]);
  assert.equal((await cambiar(D.semanal, { estado: "aprobado" })).status, 200);

  const disp = async (f) => (await S.api("POST", "/api/espacios/disponibilidad", { cuerpo: { espacio: D.cancha, fecha_desde: f, hora_inicio: "21:00", hora_fin: "23:00" } })).datos.estado;
  assert.equal(await disp(A.sumarDias(ini, 7)), "condicionada", "martes");
  assert.equal(await disp(A.sumarDias(ini, 9)), "condicionada", "jueves");
  assert.equal(await disp(A.sumarDias(ini, 8)), "libre", "miércoles");

  const ag = (await S.api("GET", `/api/espacios/agenda?desde=${ini}&hasta=${A.sumarDias(ini, 13)}`, { token: t })).datos.items;
  assert.equal(ag.length, 4);
  const sem = (await S.api("GET", `/api/espacios/semana?desde=${ini}`, { token: t })).datos;
  assert.equal(sem.sedes[0].eventos.length, 2);
  const ayuda = (await S.api("GET", `/api/espacios/pedidos/${D.semanal}/ayuda`, { token: t })).datos;
  assert.match(ayuda.mensaje.texto, /los martes y jueves, del martes \d\d\/\d\d al jueves \d\d\/\d\d, de 20:00 a 22:00/);
  assert.equal(ayuda.institucion_tipo, "club");
});

test("los plazos corren desde que llegó la nota, y mesa la puede fechar", async () => {
  const llego = dentroDe(-5);
  const r = await pedir({ titulo: "Con nota", fecha_desde: dentroDe(60), recibido_el: llego, necesidades: ["sillas"] }, mesa);
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  D.nota = r.datos.id;
  const p = await leer(D.nota);
  assert.equal(p.recibido_el, llego);
  assert.equal(p.dias_al_entrar, 65);
  assert.equal(p.responder_antes, A.sumarDiasHabiles(llego, 7, (await S.api("GET", "/api/collections/esp_config/records", { token: t })).datos.items[0].feriados));
  assert.equal((await pedir({ recibido_el: dentroDe(2) }, mesa)).status, 400);
  const pub = await pedir({ titulo: "Público", fecha_desde: dentroDe(61), recibido_el: llego });
  const l = (await S.api("GET", `/api/collections/esp_pedidos/records?filter=${encodeURIComponent(`codigo='${pub.datos.codigo}'`)}`, { token: t })).datos.items[0];
  assert.equal(l.recibido_el, dentroDe(0), "por el formulario no se puede elegir");
  D.publico = l.id;
});

test("mover algo aprobado revisa los choques, corre las tareas y vuelve a pedir el aviso", async () => {
  await cambiar(D.nota, { estado: "aprobado" });
  await cambiar(D.nota, { avisado: true });
  const antes = await tareas(D.nota);
  assert.ok(antes.length >= 2);
  const ini = martes();
  let r = await cambiar(D.nota, { fecha_desde: ini, fecha_hasta: ini });
  assert.equal(r.status, 400);
  assert.match(r.datos.message, /Se pisa con: Partidos/);
  assert.equal((await leer(D.nota)).fecha_desde, dentroDe(60), "no se guardó");
  r = await cambiar(D.nota, { fecha_desde: ini, fecha_hasta: ini, conflicto_motivo: "Los partidos pasan a la auxiliar" });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.avisado, false);
  assert.ok((await tareas(D.nota)).every((x) => x.vence === A.sumarDias(ini, -1)), "las tareas acompañan");
});

test("lo recibido no se cambia por atrás, y el número de inventario se pone cuando llega", async () => {
  const n = await D.crear("esp_necesidades", { nombre: "Motoguadaña", clase: "variable", cantidad: 1, valor: 300000, inventariable: true });
  let r = await cambiar(D.nota, { contra_items: [{ necesidad: n.id, nombre: n.nombre, cantidad: 1, valor: 300000, inventariable: true }], contra_detalle: "3 bolsas de cemento" });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  // Los bienes inventariables van en el comodato, y mesa los necesita para imprimirlo.
  const ayuda = (await S.api("GET", `/api/espacios/pedidos/${D.nota}/ayuda`, { token: mesa })).datos;
  assert.deepEqual(ayuda.inventariables, ["1 Motoguadaña"]);
  assert.doesNotMatch(JSON.stringify(ayuda), /cemento/);

  await cambiar(D.nota, { contra_entregada: true });
  const rec = (await S.api("GET", "/api/collections/esp_recibidos/records?sort=nombre", { token: t })).datos.items;
  assert.deepEqual(rec.map((x) => x.nombre), ["3 bolsas de cemento", "Motoguadaña"], "lo escrito a mano también queda");
  r = await cambiar(D.nota, { contra_items: [] });
  assert.equal(r.status, 400);
  assert.match(r.datos.message, /Ya figura como recibida/);
  r = await S.api("PATCH", `/api/collections/esp_recibidos/records/${rec[1].id}`, { token: t, cuerpo: { codigo_inventario: "INV-44", nombre: "Otra cosa", cantidad: 9 } });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.deepEqual([r.datos.codigo_inventario, r.datos.nombre, r.datos.cantidad], ["INV-44", "Motoguadaña", 1]);
  assert.notEqual((await S.api("PATCH", `/api/collections/esp_recibidos/records/${rec[1].id}`, { token: mesa, cuerpo: { codigo_inventario: "X" } })).status, 200);
});

test("si no se hace, las tareas pendientes se van; también si ya pasó la fecha", async () => {
  await cambiar(D.publico, { estado: "aprobado" });
  assert.ok((await tareas(D.publico)).length);
  const db = new DatabaseSync(`${S.dir}/data.db`);
  db.exec("PRAGMA busy_timeout=5000");
  db.prepare("UPDATE esp_pedidos SET fecha_desde=?, fecha_hasta=? WHERE id=?").run(dentroDe(-1), dentroDe(-1), D.publico);
  db.close();
  await S.correrTarea("espacios_estados");
  assert.equal((await leer(D.publico)).estado, "finalizado");
  const r = await cambiar(D.publico, { estado: "inviable", motivo: "No vinieron y no avisaron", se_bajo: true });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal((await tareas(D.publico)).length, 0);
});

test("borrar el último pedido no libera su código", async () => {
  const a = await pedir({ titulo: "Uno", fecha_desde: dentroDe(80) }, t);
  await S.api("DELETE", `/api/collections/esp_pedidos/records/${a.datos.id}`, { token: t });
  const b = await pedir({ titulo: "Dos", fecha_desde: dentroDe(80) }, t);
  assert.equal(b.datos.numero, a.datos.numero + 1);
});

test("lo interno de los espacios no lo ve la mesa", async () => {
  const e = (await S.api("GET", `/api/collections/esp_espacios/records/${D.cancha}`, { token: mesa })).datos;
  assert.equal(e.valor_hora, undefined);
  assert.equal((await S.api("GET", `/api/collections/esp_espacios/records/${D.cancha}`, { token: t })).datos.valor_hora, 9000);
});

test("porcentajes según quién pide", async () => {
  const c = (await S.api("GET", "/api/collections/esp_config/records", { token: t })).datos.items[0];
  let r = await S.api("PATCH", `/api/collections/esp_config/records/${c.id}`, { token: t, cuerpo: { porcentajes_contra: { escuela_publica: 10, estado: 0, club: "" } } });
  assert.deepEqual(r.datos.porcentajes_contra, { escuela_publica: 10, estado: 0 });
  r = await S.api("PATCH", `/api/collections/esp_config/records/${c.id}`, { token: t, cuerpo: { porcentajes_contra: { club: 140 } } });
  assert.equal(r.status, 400);
});

test("sin errores en el registro", () => {
  assert.ok(!/\[(historial|eventos|pedidos|reglas|ciclo|correo|semana)\] (no se pud|falla)/.test(S.log()), S.log());
});
