// Configuración › Listas: opciones que edita la dirección y que la base acepta.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { arrancar, ADMIN, dentroDe } from "./servidor.mjs";
import { sesionLista } from "./navegador.mjs";

let S, t, equipo, cfg, esp;
before(async () => {
  S = await arrancar();
  t = (await sesionLista(S, ADMIN.email, ADMIN.clave)).token;
  const crear = async (tabla, cuerpo) => {
    const r = await S.api("POST", `/api/collections/${tabla}/records`, { token: t, cuerpo });
    assert.equal(r.status, 200, JSON.stringify(r.datos));
    return r.datos;
  };
  const sede = (await crear("esp_sedes", { nombre: "Poli", activa: true })).id;
  esp = (await crear("esp_espacios", { nombre: "Cancha", sede, tipo: "cancha", caracteristicas: ["techado", "agua"], activo: true, en_formulario: true })).id;
  await crear("usuarios", { email: "equi@prueba.local", nombre: "Equi", rol: "equipo", activo: true, password: "equi12345678", passwordConfirm: "equi12345678" });
  equipo = (await sesionLista(S, "equi@prueba.local", "equi12345678")).token;
  cfg = (await S.api("GET", "/api/collections/esp_config/records", { token: t })).datos.items[0];
});
after(() => S?.cerrar());

const guardar = async (cuerpo, token = t) => {
  const r = await S.api("PATCH", `/api/collections/esp_config/records/${cfg.id}`, { token, cuerpo });
  if (r.status === 200) cfg = r.datos;
  return r;
};
const pedir = (extra) =>
  S.api("POST", "/api/espacios/pedidos", {
    cuerpo: {
      institucion_nombre: "Club Sur", institucion_tipo: "club", solicitante_nombre: "Ana Paz", solicitante_telefono: "3834111222", solicitante_email: "ana@ejemplo.com",
      titulo: "Prueba", tipo_evento: "evaluaciones", asistentes: 30, espacio: esp, fecha_desde: dentroDe(40), hora_inicio: "09:00", hora_fin: "10:00", acepta_condiciones: true, ...extra,
    },
  });

test("arranca con las opciones de siempre más «Evaluaciones»", async () => {
  assert.ok(cfg.listas.tipo_evento.some((x) => x.clave === "evaluaciones"));
  assert.equal((await pedir({})).status, 200);
});

test("una opción nueva se puede usar enseguida, y las otras listas no se tocan", async () => {
  const antes = JSON.stringify(cfg.listas.area);
  const r = await guardar({ listas: { tipo_evento: [...cfg.listas.tipo_evento, { nombre: " Clínica  deportiva " }], tipo_institucion: [...cfg.listas.tipo_institucion, { nombre: "Biblioteca" }] } });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.deepEqual(cfg.listas.tipo_evento.at(-1), { clave: "clinica_deportiva", nombre: "Clínica deportiva", activa: true });
  assert.equal(JSON.stringify(cfg.listas.area), antes);
  const p = await pedir({ tipo_evento: "clinica_deportiva", institucion_tipo: "biblioteca", institucion_nombre: "Biblioteca Popular", hora_inicio: "11:00", hora_fin: "12:00" });
  assert.equal(p.status, 200, JSON.stringify(p.datos));
  assert.equal((await pedir({ tipo_evento: "inventado", hora_inicio: "13:00", hora_fin: "14:00" })).status, 400);
});

test("lo usado no se quita; destildado deja de ofrecerse y lo cargado sigue", async () => {
  let r = await guardar({ listas: { tipo_evento: cfg.listas.tipo_evento.filter((x) => x.clave !== "evaluaciones") } });
  assert.equal(r.status, 400);
  assert.match(r.datos.message, /«Evaluaciones» ya se usó/);
  r = await guardar({ listas: { caracteristicas: cfg.listas.caracteristicas.filter((x) => x.clave !== "agua") } });
  assert.match(r.datos.message, /«Agua potable» ya se usó/);
  r = await guardar({ listas: { caracteristicas: cfg.listas.caracteristicas.filter((x) => x.clave !== "gradas") } });
  assert.equal(r.status, 200, "lo que nadie usó sí se quita");
  r = await guardar({ listas: { tipo_evento: cfg.listas.tipo_evento.map((x) => (x.clave === "evaluaciones" ? { ...x, activa: false, nombre: "Evaluaciones físicas" } : x)) } });
  assert.equal(r.status, 200);
  assert.equal((await pedir({ hora_inicio: "15:00", hora_fin: "16:00" })).status, 400, "ya no se ofrece");
  const pub = (await S.api("GET", "/api/espacios/publico")).datos;
  assert.ok(!pub.listas.tipo_evento.some((x) => x.clave === "evaluaciones"));
  // El evento viejo se puede seguir editando sin tocar su tipo.
  const e = (await S.api("GET", `/api/collections/esp_pedidos/records?filter=${encodeURIComponent('tipo_evento="evaluaciones"')}`, { token: t })).datos.items[0];
  assert.equal((await S.api("PATCH", `/api/collections/esp_pedidos/records/${e.id}`, { token: equipo, cuerpo: { titulo: "Prueba 2", tipo_evento: "evaluaciones" } })).status, 200);
});

test("ni listas vacías, ni nombres repetidos, ni cambios de quien no es de la dirección", async () => {
  assert.equal((await guardar({ listas: { area: [] } })).status, 400);
  assert.match((await guardar({ listas: { area: [...cfg.listas.area, { nombre: "taller" }] } })).datos.message, /está repetido/);
  assert.notEqual((await guardar({ listas: { area: cfg.listas.area } }, equipo)).status, 200);
});

test("la prioridad sin elegir es la del medio de la lista", async () => {
  const r = await guardar({ listas: { prioridad: [{ nombre: "Urgente" }, { nombre: "Este mes" }, { nombre: "Cuando se pueda" }] } });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  const n = await S.api("POST", "/api/collections/esp_necesidades/records", { token: t, cuerpo: { nombre: "Lavandina", clase: "fija", cantidad: 1 } });
  assert.equal(n.datos.prioridad, "este_mes", JSON.stringify(n.datos));
});
