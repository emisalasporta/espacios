// Pruebas de la lógica de agenda (pb_hooks/lib_agenda.js), sin PocketBase.
// Correr: node --test pruebas/
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const A = require("../pb_hooks/lib_agenda.js");

test("fechas válidas e inválidas", () => {
  assert.equal(A.esFecha("2026-12-14"), true);
  assert.equal(A.esFecha("2026-02-29"), false);
  assert.equal(A.esFecha("2028-02-29"), true);
  assert.equal(A.esFecha("2026-13-01"), false);
  assert.equal(A.esFecha("14/12/2026"), false);
  assert.equal(A.esFecha(""), false);
  assert.equal(A.esFecha(null), false);
  assert.equal(A.esHora("23:59"), true);
  assert.equal(A.esHora("24:00"), false);
  assert.equal(A.esHora("9:00"), false);
});

test("días de la semana y sumas", () => {
  assert.equal(A.diaSemana("2026-12-14"), "lun");
  assert.equal(A.diaSemana("2026-12-20"), "dom");
  assert.equal(A.sumarDias("2026-12-31", 1), "2027-01-01");
  assert.equal(A.sumarDias("2027-03-01", -1), "2027-02-28");
  assert.equal(A.diasEntre("2026-12-14", "2027-01-13"), 30);
  assert.deepEqual(A.fechasDelRango("2026-12-30", "2027-01-02"), ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  assert.deepEqual(A.fechasDelRango("2027-01-02", "2026-12-30"), []);
});

test("días hábiles saltean fin de semana y feriados", () => {
  // Lunes 14/12 + 7 hábiles = miércoles 23/12
  assert.equal(A.sumarDiasHabiles("2026-12-14", 7, []), "2026-12-23");
  // Viernes + 1 hábil = lunes
  assert.equal(A.sumarDiasHabiles("2026-12-18", 1, []), "2026-12-21");
  // Con feriado el 21: pasa al 22
  assert.equal(A.sumarDiasHabiles("2026-12-18", 1, ["2026-12-21"]), "2026-12-22");
  // Pedido que entra un sábado: cuenta desde el lunes
  assert.equal(A.sumarDiasHabiles("2026-12-19", 1, []), "2026-12-21");
});

test("hoy en Catamarca no depende del reloj del servidor", () => {
  // 15/12 a las 02:00 UTC todavía es 14/12 a las 23:00 en Catamarca
  assert.equal(A.hoy(Date.UTC(2026, 11, 15, 2, 0)), "2026-12-14");
  assert.equal(A.hoy(Date.UTC(2026, 11, 15, 3, 0)), "2026-12-15");
});

test("la hora de Catamarca y el lunes de la semana", () => {
  assert.equal(A.ahora(Date.UTC(2026, 11, 15, 2, 5)), "2026-12-14 23:05");
  assert.equal(A.lunesDe("2026-12-20"), "2026-12-14");
  assert.equal(A.lunesDe("2026-12-14"), "2026-12-14");
});

test("validación de horarios", () => {
  const ok = { fecha_desde: "2027-01-20", fecha_hasta: "2027-01-20", hora_inicio: "18:00", hora_fin: "21:00" };
  assert.deepEqual(A.validarHorario(ok), []);
  assert.match(A.validarHorario({ ...ok, hora_fin: "17:00" })[0], /posterior/);
  assert.match(A.validarHorario({ ...ok, hora_fin: "18:00" })[0], /posterior/);
  assert.match(A.validarHorario({ ...ok, fecha_hasta: "2027-01-19" })[0], /anterior/);
  assert.match(A.validarHorario({ ...ok, fecha_hasta: "2027-04-20" })[0], /60 días/);
  assert.match(A.validarHorario({ ...ok, armado: true })[0], /día de armado/);
  assert.match(A.validarHorario({ ...ok, armado: true, armado_fecha: "2027-01-21" })[0], /antes del evento/);
  assert.match(A.validarHorario({ ...ok, armado: true, armado_fecha: "2027-01-10" })[0], /7 días/);
  assert.deepEqual(A.validarHorario({ ...ok, armado: true, armado_fecha: "2027-01-19" }), []);
  assert.match(
    A.validarHorario({ ...ok, armado: true, armado_fecha: "2027-01-19", armado_hora_inicio: "10:00", armado_hora_fin: "09:00" })[0],
    /armado/
  );
  assert.equal(A.validarHorario({}).length, 4);
});

test("actividades semanales respetan días y vigencia", () => {
  const a = { id: "a1", nombre: "Vóley", dias: ["lun", "mie"], hora_inicio: "18:00", hora_fin: "20:00", desde: "2026-12-16", activa: true };
  const ocs = A.ocurrenciasDeActividad(a, "2026-12-14", "2026-12-27");
  assert.deepEqual(ocs.map((o) => o.fecha), ["2026-12-16", "2026-12-21", "2026-12-23"]);
  assert.equal(A.ocurrenciasDeActividad({ ...a, activa: false }, "2026-12-14", "2026-12-27").length, 0);
  assert.equal(A.ocurrenciasDeActividad({ ...a, hasta: "2026-12-20" }, "2026-12-14", "2026-12-27").length, 1);
});

const base = { fecha_desde: "2027-01-23", fecha_hasta: "2027-01-23", hora_inicio: "18:00", hora_fin: "21:00" };

test("libre cuando no hay nada", () => {
  assert.equal(A.evaluar(base, { pedidos: [], bloqueos: [], actividades: [] }).estado, "libre");
});

test("tocarse en el borde no es pisarse", () => {
  const p = { id: "p1", estado: "aprobado", titulo: "Otro", ...base, hora_inicio: "21:00", hora_fin: "23:00" };
  assert.equal(A.evaluar(base, { pedidos: [p] }).estado, "libre");
});

test("pedido aprobado que se pisa → condicionada y frena aprobar", () => {
  const p = { id: "p1", estado: "aprobado", titulo: "Torneo", ...base, hora_inicio: "20:00", hora_fin: "23:00" };
  const r = A.evaluar(base, { pedidos: [p] });
  assert.equal(r.estado, "condicionada");
  assert.equal(r.conflictos[0].desde, "20:00");
  assert.equal(A.choquesQueFrenan(r.conflictos).length, 1);
});

test("pedido pendiente que se pisa → condicionada pero no frena", () => {
  const p = { id: "p1", estado: "pendiente", titulo: "Acto", ...base };
  const r = A.evaluar(base, { pedidos: [p] });
  assert.equal(r.estado, "condicionada");
  assert.equal(A.choquesQueFrenan(r.conflictos).length, 0);
});

test("inviables y el mismo pedido no cuentan", () => {
  const ps = [
    { id: "x", estado: "inviable", ...base },
    { id: "z", estado: "aprobado", ...base },
  ];
  assert.equal(A.evaluar({ ...base, id: "z" }, { pedidos: ps }).estado, "libre");
});

test("bloqueo de día entero → bloqueada", () => {
  const b = { id: "b1", titulo: "Ensayos Poncho", desde: "2027-01-20", hasta: "2027-01-31" };
  const r = A.evaluar(base, { bloqueos: [b] });
  assert.equal(r.estado, "bloqueada");
  assert.equal(r.conflictos[0].desde, "00:00");
});

test("bloqueo con horario solo bloquea esas horas", () => {
  const b = { id: "b1", titulo: "Mantenimiento", desde: "2027-01-23", hasta: "2027-01-23", hora_inicio: "08:00", hora_fin: "12:00" };
  assert.equal(A.evaluar(base, { bloqueos: [b] }).estado, "libre");
});

test("actividad fija → condicionada, no frena", () => {
  const a = { id: "a1", nombre: "Deporte social", dias: ["sab"], hora_inicio: "17:00", hora_fin: "19:00", activa: true };
  const r = A.evaluar(base, { actividades: [a] });
  assert.equal(r.estado, "condicionada");
  assert.equal(r.conflictos[0].tipo, "actividad");
  assert.equal(A.choquesQueFrenan(r.conflictos).length, 0);
});

test("el día de armado también ocupa", () => {
  const conArmado = { ...base, armado: true, armado_fecha: "2027-01-22", armado_hora_inicio: "09:00", armado_hora_fin: "13:00" };
  const otro = { id: "p2", estado: "aprobado", titulo: "Clínica", fecha_desde: "2027-01-22", fecha_hasta: "2027-01-22", hora_inicio: "10:00", hora_fin: "11:00" };
  const r = A.evaluar(conArmado, { pedidos: [otro] });
  assert.equal(r.estado, "condicionada");
  assert.equal(r.conflictos[0].fecha, "2027-01-22");
});

test("evento de varios días encuentra choques en cada día, sin repetir", () => {
  const largo = { ...base, fecha_hasta: "2027-01-25" };
  const a = { id: "a1", nombre: "Taller", dias: ["sab", "lun"], hora_inicio: "18:00", hora_fin: "19:00", activa: true };
  const r = A.evaluar(largo, { actividades: [a] });
  assert.deepEqual(r.conflictos.map((c) => c.fecha), ["2027-01-23", "2027-01-25"]);
});

test("varios espacios: choca solo lo del mismo espacio, y cada uno con su horario", () => {
  const p = { espacios: ["a", "b"], usos: [{ espacio: "b", hora_inicio: "09:00", hora_fin: "10:00" }], fecha_desde: "2026-12-14", fecha_hasta: "2026-12-14", hora_inicio: "18:00", hora_fin: "20:00" };
  assert.deepEqual(A.ocupacionesDePedido(p).map((o) => [o.espacio, A.hhmm(o.ini)]), [["a", "18:00"], ["b", "09:00"]]);
  const otro = (espacio, h) => ({ id: "x", estado: "aprobado", espacio, fecha_desde: "2026-12-14", fecha_hasta: "2026-12-14", hora_inicio: h, hora_fin: "21:00" });
  assert.equal(A.evaluar(p, { pedidos: [otro("b", "18:00")] }).estado, "libre");
  assert.equal(A.evaluar(p, { pedidos: [otro("a", "18:00")] }).conflictos[0].espacio, "a");
  assert.equal(A.evaluar(p, { bloqueos: [{ id: "b1", espacios: ["b"], desde: "2026-12-14", hasta: "2026-12-14" }] }).conflictos.length, 1);
  assert.deepEqual(A.limitesDePedido(p), { inicio: "2026-12-14 09:00", fin: "2026-12-14 20:00" });
});

test("días sueltos y días sacados: se ordenan, se validan y ocupan solo lo suyo", () => {
  const f = (fecha, a = "18:00", b = "20:00") => ({ fecha, hora_inicio: a, hora_fin: b });
  const p = A.ordenarFechas({ espacio: "a", dias_semana: ["lun"], fechas: [f("2026-12-16", "10:00", "11:00"), f("2026-12-14")] });
  assert.deepEqual([p.fecha_desde, p.fecha_hasta, p.hora_inicio, p.dias_semana], ["2026-12-14", "2026-12-16", "18:00", []]);
  assert.deepEqual(A.validarHorario(p), []);
  assert.deepEqual(A.ocupacionesDePedido(p).map((o) => [o.fecha, A.hhmm(o.ini)]), [["2026-12-14", "18:00"], ["2026-12-16", "10:00"]]);
  assert.match(A.validarHorario(A.ordenarFechas({ fechas: [f("2026-12-14"), f("2026-12-14")] })).join(), /repetido/);
  assert.match(A.validarHorario(A.ordenarFechas({ fechas: [f("2026-12-14"), f("2026-12-15", "", "")] })).join(), /su horario/);
  assert.equal(A.ordenarFechas({ fechas: [f("2026-12-14")] }).fechas.length, 0, "uno solo es un día común");

  const c = { espacio: "a", hora_inicio: "18:00", hora_fin: "20:00", fecha_desde: "2026-12-14", fecha_hasta: "2026-12-18" };
  const uno = A.ordenarFechas({ ...c, sin_fechas: ["2026-12-15", "2026-12-15", "2027-01-01"] });
  assert.deepEqual(uno.sin_fechas, ["2026-12-15"]);
  assert.deepEqual(A.fechasDePedido(uno), ["2026-12-14", "2026-12-16", "2026-12-17", "2026-12-18"]);
  const punta = A.ordenarFechas({ ...c, sin_fechas: ["2026-12-14", "2026-12-18"] });
  assert.deepEqual([punta.fecha_desde, punta.fecha_hasta, punta.sin_fechas], ["2026-12-15", "2026-12-17", []]);
  assert.match(A.validarHorario(A.ordenarFechas({ ...c, fecha_hasta: "2026-12-15", sin_fechas: ["2026-12-14", "2026-12-15"] })).join(), /al menos uno/);
  const semanal = A.ordenarFechas({ ...c, dias_semana: ["lun"], fecha_hasta: "2027-01-04", sin_fechas: ["2026-12-14"] });
  assert.equal(semanal.fecha_desde, "2026-12-21");
  assert.deepEqual(A.validarHorario(semanal), []);
});
