// Pruebas de carga y abuso: pedidos simultáneos y el límite del formulario.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { arrancar, ADMIN, dentroDe } from "./servidor.mjs";

let S, T, esp;
before(async () => {
  S = await arrancar();
  T = (await S.entrar(ADMIN.email, ADMIN.clave)).token;
  const sede = (await S.api("POST", "/api/collections/esp_sedes/records", { token: T, cuerpo: { nombre: "Poli Sur", activa: true } })).datos.id;
  esp = (await S.api("POST", "/api/collections/esp_espacios/records", { token: T, cuerpo: { sede, nombre: "Playón", tipo: "playon", activo: true, en_formulario: true } })).datos.id;
});
after(() => S && S.cerrar());

const pedido = (i) => ({
  institucion_nombre: `Club ${i}`, institucion_tipo: "club", solicitante_nombre: "Ana Pérez", solicitante_telefono: "3834000000",
  solicitante_email: "ana@ejemplo.com", acepta_condiciones: true, titulo: `Torneo ${i}`, tipo_evento: "deportivo", asistentes: 50, espacio: esp, fecha_desde: dentroDe(40 + (i % 5)), hora_inicio: "09:00", hora_fin: "12:00",
});

test("20 pedidos al mismo tiempo: todos entran y con números distintos", async () => {
  const res = await Promise.all(Array.from({ length: 20 }, (_, i) => S.api("POST", "/api/espacios/pedidos", { token: T, cuerpo: pedido(i) })));
  for (const r of res) assert.equal(r.status, 200, JSON.stringify(r.datos));
  const numeros = res.map((r) => r.datos.numero).sort((a, b) => a - b);
  assert.deepEqual(numeros, Array.from({ length: 20 }, (_, i) => i + 1));
  assert.equal(new Set(res.map((r) => r.datos.codigo)).size, 20);
});

test("la misma institución pedida 5 veces al mismo tiempo queda una sola", async () => {
  const res = await Promise.all(Array.from({ length: 5 }, () => S.api("POST", "/api/espacios/pedidos", { token: T, cuerpo: { ...pedido(0), institucion_nombre: "Club Único" } })));
  for (const r of res) assert.equal(r.status, 200, JSON.stringify(r.datos));
  const l = await S.api("GET", `/api/collections/esp_instituciones/records?filter=${encodeURIComponent("clave='club unico'")}`, { token: T });
  assert.equal(l.datos.totalItems, 1);
});

test("desde una misma dirección, el formulario corta después de 6 envíos en 5 minutos", async () => {
  const estados = [];
  for (let i = 0; i < 8; i++) {
    const r = await S.api("POST", "/api/espacios/pedidos", { cuerpo: pedido(100 + i), ipFija: "200.1.1.1" });
    estados.push(r.status);
  }
  assert.deepEqual(estados.slice(0, 6), [200, 200, 200, 200, 200, 200]);
  assert.equal(estados[7], 429);
  // Otra dirección sigue pudiendo.
  const otro = await S.api("POST", "/api/espacios/pedidos", { cuerpo: pedido(200), ipFija: "200.1.1.2" });
  assert.equal(otro.status, 200);
});

test("textos enormes se recortan y no rompen nada", async () => {
  const r = await S.api("POST", "/api/espacios/pedidos", {
    token: T,
    cuerpo: { ...pedido(300), titulo: "x".repeat(5000), descripcion: "y".repeat(50000), necesidades: ["sillas", "inexistente", "sillas"] },
  });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  const p = await S.api("GET", `/api/collections/esp_pedidos/records/${r.datos.id}`, { token: T });
  assert.equal(p.datos.titulo.length, 150);
  assert.equal(p.datos.descripcion.length, 600);
  assert.deepEqual(p.datos.necesidades, ["sillas"]);
});

test("datos con formato raro se rechazan con mensaje", async () => {
  for (const extra of [
    { fecha_desde: "mañana" }, { hora_inicio: "25:00" }, { asistentes: -3 }, { asistentes: "muchos" },
    { espacio: "noexiste" }, { solicitante_email: "sin-arroba" }, { institucion_tipo: "secta" },
  ]) {
    const r = await S.api("POST", "/api/espacios/pedidos", { token: T, cuerpo: { ...pedido(400), ...extra } });
    assert.equal(r.status, 400, JSON.stringify(extra) + " " + JSON.stringify(r.datos));
    assert.ok(typeof r.datos.message === "string" && r.datos.message.length > 5);
  }
});

test("un evento de varios días con armado el día anterior", async () => {
  const r = await S.api("POST", "/api/espacios/pedidos", {
    token: T,
    cuerpo: { ...pedido(500), fecha_desde: dentroDe(60), fecha_hasta: dentroDe(62), armado: true, armado_fecha: dentroDe(59), armado_hora_inicio: "14:00", armado_hora_fin: "20:00" },
  });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  const ag = await S.api("GET", `/api/espacios/agenda?desde=${dentroDe(58)}&hasta=${dentroDe(63)}`, { token: T });
  const mios = ag.datos.items.filter((i) => i.id === r.datos.id);
  assert.deepEqual(mios.map((i) => `${i.tipo} ${i.fecha}`), [`armado ${dentroDe(59)}`, `pedido ${dentroDe(60)}`, `pedido ${dentroDe(61)}`, `pedido ${dentroDe(62)}`]);
  // Un armado después del evento no tiene sentido.
  const mal = await S.api("POST", "/api/espacios/pedidos", {
    token: T,
    cuerpo: { ...pedido(501), fecha_desde: dentroDe(60), armado: true, armado_fecha: dentroDe(61), armado_hora_inicio: "14:00", armado_hora_fin: "20:00" },
  });
  assert.equal(mal.status, 400);
});

test("una versión nueva se ve: las páginas no se guardan y lo viejo se descarta una vez", async () => {
  const r = await fetch(`${S.url}/`);
  assert.equal(r.headers.get("cache-control"), "no-cache");
  assert.equal(r.headers.get("clear-site-data"), '"cache"');
  const api = await fetch(`${S.url}/api/health`);
  assert.equal(api.headers.get("clear-site-data"), '"cache"', "también al pedir datos desde una página vieja");
  const otra = await fetch(`${S.url}/`, { headers: { Cookie: "espacios_al_dia=1" } });
  assert.equal(otra.headers.get("clear-site-data"), null);
});
