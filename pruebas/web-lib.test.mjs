// Pruebas de las cuentas y textos que arman las pantallas (sin pantalla ni
// servidor), y de que la pantalla y el servidor usen las mismas opciones.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import vm from "node:vm";
import { build } from "esbuild";
import { JSDOM } from "jsdom";
import { arrancar, SUPER } from "./servidor.mjs";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const lib = join(raiz, "web", "src", "lib");
const require = createRequire(import.meta.url);

// Las librerías de la pantalla están en TypeScript: se empaquetan para Node.
const dir = mkdtempSync(join(tmpdir(), "espacios-lib-"));
const entrada = join(dir, "entrada.ts");
writeFileSync(
  entrada,
  ["alertas", "mensajes", "catalogos", "formularioPedido", "dondeCuando", "ui", "contraprestacion", "comodato", "auth"].map((m) => `export * as ${m} from ${JSON.stringify(join(lib, m))};`).join("\n"),
);
const salida = join(dir, "libs.mjs");
await build({ entryPoints: [entrada], bundle: true, format: "esm", platform: "node", outfile: salida, logLevel: "silent", define: { "import.meta.env": "{}" } });
const { alertas, mensajes, catalogos, formularioPedido: fp, dondeCuando: dc, ui, contraprestacion: contra, comodato, auth } = await import(pathToFileURL(salida).href);

/* ───────────── La pantalla y el servidor hablan igual ───────────── */

/** Las opciones fijas tal como quedaron en la base después de todas las migraciones. */
async function opcionesDeLaBase() {
  const srv = await arrancar();
  try {
    const s = await srv.api("POST", "/api/collections/_superusers/auth-with-password", { cuerpo: { identity: SUPER.email, password: SUPER.clave } });
    assert.equal(s.status, 200, "no entró la cuenta de sistema de la prueba");
    const r = await srv.api("GET", "/api/collections?perPage=200", { token: s.datos.token });
    const tablas = Object.fromEntries(r.datos.items.map((c) => [c.name, c.fields]));
    return (tabla, campo) => {
      const f = tablas[tabla]?.find((x) => x.name === campo);
      assert.ok(f, `falta ${tabla}.${campo}`);
      return [...f.values].sort();
    };
  } finally {
    await srv.cerrar();
  }
}
const base = await opcionesDeLaBase();
const claves = (o) => Object.keys(o).sort();

test("los catálogos de la pantalla tienen las mismas opciones que la base", () => {
  assert.deepEqual(claves(catalogos.TIPOS_INSTITUCION), base("esp_instituciones", "tipo"));
  assert.deepEqual(claves(catalogos.TIPOS_EVENTO), base("esp_pedidos", "tipo_evento"));
  assert.deepEqual(claves(auth.NOMBRE_ROL), base("usuarios", "rol"));
  assert.deepEqual(claves(catalogos.PRIORIDADES), base("esp_necesidades", "prioridad"));
  assert.deepEqual(claves(catalogos.TIPOS_ESPACIO), base("esp_espacios", "tipo"));
  assert.deepEqual(claves(catalogos.CARACTERISTICAS), base("esp_espacios", "caracteristicas"));
  assert.deepEqual(claves(catalogos.AREAS), base("esp_actividades", "area"));
  assert.deepEqual(claves(catalogos.DIAS), base("esp_actividades", "dias"));
  assert.deepEqual(claves(catalogos.ESTADOS_TAREA), base("esp_tareas", "estado"));
  assert.deepEqual([...catalogos.ORDEN_ESTADOS].sort(), base("esp_pedidos", "estado"));
  assert.deepEqual(claves(catalogos.ESTADOS), base("esp_pedidos", "estado"));
});

test("las listas editables: nombres nuevos, orden, y lo destildado se lee pero no se ofrece", () => {
  const de = (t) => Object.entries(t).map(([clave, nombre]) => ({ clave, nombre, activa: true }));
  const antes = { tipo_evento: de(catalogos.TIPOS_EVENTO), prioridad: de(catalogos.PRIORIDADES) };
  catalogos.ponerListas({ tipo_evento: [{ clave: "clinica", nombre: "Clínica" }, { clave: "deportivo", nombre: "Deportes" }, { clave: "escolar", nombre: "Escolar", activa: false }], prioridad: [{ clave: "ya", nombre: "Ya" }, { clave: "baja", nombre: "Baja" }] });
  assert.equal(catalogos.nombreDe(catalogos.TIPOS_EVENTO, "deportivo"), "Deportes");
  assert.equal(catalogos.nombreDe(catalogos.TIPOS_EVENTO, "escolar"), "Escolar");
  assert.deepEqual(Object.keys(catalogos.ofrecidas("tipo_evento")), ["clinica", "deportivo"]);
  assert.deepEqual(Object.keys(catalogos.ofrecidas("tipo_evento", ["escolar"])), ["clinica", "deportivo", "escolar"], "lo ya elegido sigue estando");
  const n = (nombre, prioridad) => ({ id: nombre, nombre, clase: "fija", prioridad, sede: "s1" });
  assert.deepEqual(contra.ordenar([n("b", "baja"), n("a", "ya")], "s1").map((x) => x.nombre), ["a", "b"], "la prioridad sigue el orden de la lista");
  catalogos.ponerListas(antes);
  catalogos.ponerListas(null);
  assert.equal(catalogos.TIPOS_EVENTO.evaluaciones, "Evaluaciones");
});

test("los pasos entre estados son los mismos en la pantalla y en el servidor", () => {
  const codigo = readFileSync(join(raiz, "pb_hooks", "lib_pedidos.js"), "utf8");
  const bloque = codigo.match(/const PASOS = (\{[\s\S]*?\n\});/);
  assert.ok(bloque, "no encontré PASOS en el servidor");
  const delServidor = vm.runInNewContext(`(${bloque[1]})`);
  assert.deepEqual(catalogos.PASOS, JSON.parse(JSON.stringify(delServidor)));
  globalThis.__hooks = join(raiz, "pb_hooks");
  const P = require(join(raiz, "pb_hooks", "lib_pedidos.js"));
  assert.deepEqual([...catalogos.CONFIRMADOS].sort(), [...P.CONFIRMADOS].sort());
  const reabrir = vm.runInNewContext(`(${codigo.match(/const REABRIR = (\{.*?\});/)[1]})`);
  assert.deepEqual(Object.entries(catalogos.REABRIR).map(([k, v]) => `${k}>${v}`), Object.entries(reabrir).map(([k, v]) => `${k}>${v.join()}`));
  assert.equal(catalogos.codigoCorto(12), P.codigoCorto(12));
  for (const [k, v] of Object.entries(P.NOMBRE_ESTADO)) assert.equal(catalogos.ESTADOS[k].nombre, v, `nombre de ${k}`);
});

test("las secciones del historial son las que escribe el servidor", () => {
  const codigo = readFileSync(join(raiz, "pb_hooks", "lib_historial.js"), "utf8");
  for (const s of catalogos.SECCIONES) assert.ok(codigo.includes(`"${s}"`), `el servidor no escribe la sección «${s}»`);
});

/* ───────────── WhatsApp y mensajes ───────────── */

test("arma el número de WhatsApp de los teléfonos como los escribe la gente", () => {
  const casos = {
    "0383 15-4567890": "5493834567890",
    "383 4567890": "5493834567890",
    "(0383) 154567890": "5493834567890",
    "+54 9 383 456-7890": "5493834567890",
    "+54 383 4567890": "5493834567890",
    "0054 9 383 4567890": "5493834567890",
    "011 15 2345 6789": "5491123456789",
    "3834567890": "5493834567890",
    "4567890": "", // sin código de área: no se adivina
    "": "",
    "sin teléfono": "",
  };
  for (const [entrada, esperado] of Object.entries(casos)) assert.equal(mensajes.numeroWhatsApp(entrada), esperado, entrada);
  assert.equal(mensajes.enlaceWhatsApp("4567890", "hola"), "", "sin número no hay botón");
  assert.match(mensajes.enlaceWhatsApp("3834567890", "hola qué tal"), /^https:\/\/wa\.me\/5493834567890\?text=hola%20qu%C3%A9%20tal$/);
});

test("el correo solo se arma con una dirección válida", () => {
  assert.equal(mensajes.enlaceCorreo("no es correo", "a", "b"), "");
  assert.match(mensajes.enlaceCorreo("marta@club.org", "Pedido N° 1", "Hola"), /^mailto:marta%40club\.org\?subject=Pedido%20N%C2%B0%201&body=Hola$/);
});

const PEDIDO = {
  numero: 7,
  titulo: "Torneo infantil",
  solicitante_nombre: "Marta Gómez",
  fecha_desde: "2026-09-12",
  fecha_hasta: "2026-09-12",
  hora_inicio: "17:00",
  hora_fin: "21:00",
  contra_detalle: "Pintar las líneas",
  contra_exenta: false,
};
const DATOS = { organismo: "Secretaría de Deportes y Recreación", espacio: "Cancha 1", sede: "Poli Capital", seguimiento: "https://x/seguimiento/?c=abc", lugar_convenio: "la Secretaría" };
const M = require(join(raiz, "pb_hooks", "lib_mensajes.js"));

test("los mensajes a la institución: ni un no por escrito, ni qué se pide a cambio", () => {
  const m = (cambios) => M.institucion({ ...PEDIDO, codigo: "E-007", ...cambios }, DATOS);
  for (const estado of catalogos.ORDEN_ESTADOS) {
    const r = m({ estado });
    if (estado === "inviable") {
      assert.equal(r, null, "un inviable no se escribe: se llama");
      continue;
    }
    assert.match(r.texto, /^Hola Marta:/);
    assert.match(r.texto, /E-007/);
    assert.match(r.texto, /el sábado 12\/09, de 17:00 a 21:00/);
    assert.match(r.texto, /https:\/\/x\/seguimiento\/\?c=abc/);
    assert.doesNotMatch(r.texto + r.asunto, /undefined|null|NaN|Pintar las líneas/, estado);
  }
  assert.match(m({ estado: "pendiente", responder_antes: "2026-08-20" }).texto, /respondemos antes del jueves 20\/08/);
  const ok = m({ estado: "aprobado", convenio_vence: "2026-08-30", seguro_vence: "2026-09-09", riesgo: true }).texto;
  assert.match(ok, /Firmar el comodato hasta el domingo 30\/08, en la Secretaría/);
  assert.match(ok, /seguro de espectadores y el de la actividad hasta el miércoles 09\/09/);
  assert.match(ok, /sujeto a una contraprestación/);
  assert.doesNotMatch(m({ estado: "aprobado", contra_exenta: true }).texto, /contraprestación/);
  assert.match(m({ estado: "evaluacion", fecha_hasta: "2026-09-13" }).texto, /del sábado 12\/09 al domingo 13\/09/);
  assert.match(M.recordatorio({ ...PEDIDO, codigo: "E-007", contra_entrega_vence: "2026-09-10" }, DATOS, "entrega"), /contraprestación acordada, hasta el jueves 10\/09/);
});

test("la pantalla y el correo escriben igual las fechas", () => {
  const semanal = { ...PEDIDO, fecha_desde: "2026-09-01", fecha_hasta: "2026-12-19", dias_semana: ["mar", "jue", "sab"] };
  assert.equal(mensajes.cuando(semanal), "los martes, jueves y sábados, del martes 01/09 al sábado 19/12, de 17:00 a 21:00");
  assert.equal(mensajes.cuando(semanal), M.cuando(semanal));
  assert.equal(mensajes.cuando(PEDIDO), M.cuando(PEDIDO));
  assert.equal(mensajes.diaCorto("2027-01-01"), M.dia("2027-01-01"));
  // Días sueltos, con el mismo horario o cada uno con el suyo; y días sacados.
  const f = (fecha, a = "17:00", b = "21:00") => ({ fecha, hora_inicio: a, hora_fin: b });
  const sueltos = { ...PEDIDO, fecha_desde: "2026-09-07", fecha_hasta: "2026-09-09", fechas: [f("2026-09-07"), f("2026-09-09")] };
  assert.equal(mensajes.cuando(sueltos), "los días lunes 07/09 y miércoles 09/09, de 17:00 a 21:00");
  const distintos = { ...sueltos, fechas: [f("2026-09-07"), f("2026-09-09", "10:00", "12:00")] };
  assert.equal(mensajes.cuando(distintos), "el lunes 07/09 de 17:00 a 21:00 y el miércoles 09/09 de 10:00 a 12:00");
  const corridos = { ...PEDIDO, fecha_desde: "2026-09-07", fecha_hasta: "2026-09-11", sin_fechas: ["2026-09-08", "2026-09-10"] };
  assert.equal(mensajes.cuando(corridos), "del lunes 07/09 al viernes 11/09, menos el martes 08/09 y el jueves 10/09, de 17:00 a 21:00");
  for (const x of [sueltos, distintos, corridos, { ...semanal, sin_fechas: ["2026-09-03"] }]) assert.equal(mensajes.cuando(x), M.cuando(x));
  const usos = { ...PEDIDO, usos: [{ espacio: "a", que: "Partidos" }, { espacio: "b", hora_inicio: "09:00", hora_fin: "10:00" }, { espacio: "c" }] };
  assert.deepEqual(mensajes.detalleEspacios(usos, (id) => id), ["a: Partidos", "b: de 09:00 a 10:00"]);
  assert.deepEqual(M.detalleEspacios(usos, { a: "a", b: "b", c: "c" }), ["a: Partidos", "b: de 09:00 a 10:00"]);
  assert.match(mensajes.cuandoCorto({ ...sueltos, fechas: ["01", "03", "05", "08"].map((d) => f("2026-09-" + d)) }), /^4 días sueltos/);
});

test("aviso al profe de una actividad que se suspende", () => {
  const t = mensajes.mensajeTaller({ nombre: "Escuela de vóley", responsable_nombre: "Ana Pérez" }, PEDIDO, DATOS, ["2026-09-12"]);
  assert.match(t, /^Hola Ana, /);
  assert.match(t, /sábado 12\/09 de 17:00 a 21:00 Cancha 1 \(Poli Capital\)/);
  assert.match(t, /«Escuela de vóley» no se va a poder hacer/);
  assert.match(mensajes.mensajeTaller({ nombre: "X" }, PEDIDO, DATOS, []), /^Hola, te escribimos/);
  // Con horario propio en ese espacio, se avisa ese.
  const p = { ...PEDIDO, usos: [{ espacio: "e2", hora_inicio: "09:00", hora_fin: "10:00" }] };
  assert.match(mensajes.mensajeTaller({ nombre: "X" }, p, DATOS, ["2026-09-12", "2026-09-13"], "e2"), /sábado 12\/09, domingo 13\/09 de 09:00 a 10:00/);
});

/* ───────────── Contraprestación y comodato ───────────── */

const NEC = (id, c) => ({ id, nombre: id, clase: "fija", prioridad: "media", cantidad: 1, sede: "s1", cubierta: false, ...c });

test("contraprestación: la cuenta de referencia", () => {
  assert.equal(contra.horasDe(PEDIDO), 4);
  assert.equal(contra.horasDe({ ...PEDIDO, fecha_hasta: "2026-09-13", hora_fin: "18:30" }), 3);
  assert.deepEqual(contra.referencia(PEDIDO, [{ id: "e1", nombre: "Cancha", valor_hora: 20000 }], 50), {
    total: 80000, porcentaje: 50, pedir: 40000, renglones: [{ nombre: "Cancha", horas: 4, valorHora: 20000, total: 80000 }], sinValor: [],
  });
  // Varios espacios: se suman las horas de cada uno, con su horario y su valor.
  const varios = { ...PEDIDO, usos: [{ espacio: "e2", hora_inicio: "09:00", hora_fin: "10:30" }] };
  const r = contra.referencia(varios, [{ id: "e1", nombre: "Cancha", valor_hora: 20000 }, { id: "e2", nombre: "SUM", valor_hora: 10000 }, { id: "e3", nombre: "Pista" }], 50);
  assert.deepEqual([r.total, r.pedir, r.sinValor, r.renglones.map((x) => x.horas)], [95000, 47500, ["Pista"], [4, 1.5]]);
  // Días sueltos, cada uno con sus horas; un día sacado no se cuenta.
  assert.equal(contra.horasDe({ ...PEDIDO, fecha_desde: "2026-09-07", fecha_hasta: "2026-09-09", fechas: [{ fecha: "2026-09-07", hora_inicio: "09:00", hora_fin: "10:00" }, { fecha: "2026-09-09", hora_inicio: "09:00", hora_fin: "12:00" }] }), 4);
  assert.equal(contra.horasDe({ ...PEDIDO, fecha_desde: "2026-09-07", fecha_hasta: "2026-09-11", sin_fechas: ["2026-09-09"] }), 16);
  // Todos los martes y jueves de tres semanas: 6 veces de 4 horas.
  assert.equal(contra.horasDe({ ...PEDIDO, fecha_desde: "2026-09-01", fecha_hasta: "2026-09-17", dias_semana: ["mar", "jue"] }), 24);
  assert.equal(contra.porcentajeDe({ porcentaje_contra: 50, porcentajes_contra: { estado: 0 } }, "estado"), 0);
  assert.equal(contra.porcentajeDe({ porcentaje_contra: 50 }, "club"), 50);
  assert.equal(contra.referencia(PEDIDO, [{ id: "e1", nombre: "Cancha" }], 50), null, "sin valor por hora no se inventa nada");
});

test("contraprestación: propone lo urgente primero y no se pasa del valor", () => {
  const lista = [
    NEC("Lavandina", { prioridad: "alta", valor: 3000, cantidad: 10 }),
    NEC("Tribuna", { clase: "variable", valor: 900000 }),
    NEC("Canilla", { clase: "variable", valor: 15000, cantidad: 2, recibido: 1 }),
    NEC("Escoba", { prioridad: "baja", valor: 5000 }),
    NEC("Cubierta", { clase: "variable", valor: 100, cubierta: true }),
  ];
  assert.deepEqual(contra.ordenar(lista.slice(0, 4), "s1").map((n) => n.nombre), ["Canilla", "Tribuna", "Lavandina", "Escoba"]);
  const p = contra.proponer(lista, 40000, "s1");
  assert.deepEqual(p.map((i) => [i.nombre, i.cantidad]), [["Canilla", 1], ["Lavandina", 8]]);
  assert.ok(contra.totalDe(p) <= 40000);
  const ya = new Map([["Canilla", { cantidad: 1, codigos: ["E-003"] }]]);
  assert.deepEqual(contra.proponer(lista, 16000, "s1", ya).map((i) => [i.nombre, i.cantidad]), [["Lavandina", 5]], "no pide dos veces lo mismo");
  assert.deepEqual(contra.proponer([lista[1]], 40000).map((i) => i.nombre), ["Tribuna"], "si nada entra, propone lo primero");
  assert.equal(contra.enPalabras(p), "1 × Canilla, 8 × Lavandina");
});

test("comodato: se completa con el pedido y no dice qué se pide a cambio", () => {
  const cfg = {
    organismo: "Secretaría", comodato_inventariables: false,
    comodato_texto: "COMODATO {codigo} {anio}\n\nEntre {organismo} y {institucion}, por {responsable}: {espacio}, {sede}, {cuando}. {armado} Para {personas}. {inventariables} {otra}",
  };
  const p = { ...PEDIDO, institucion_nombre: "Club Norte", asistentes: 80, contra_items: [{ nombre: "Marcador", cantidad: 1, inventariable: true }] };
  const t = comodato.completarComodato(cfg, p, "Cancha 1", "Poli", "2026-08-01");
  assert.match(t, /^COMODATO E-007 2026/);
  assert.match(t, /Entre la Secretaría y Club Norte, por Marta Gómez: Cancha 1, Poli, el sábado 12\/09\/2026, de 17:00 a 21:00/);
  const semanal = comodato.completarComodato(cfg, { ...p, fecha_desde: "2026-09-01", fecha_hasta: "2027-03-02", dias_semana: ["mar"] }, "C", "P", "2026-08-01");
  assert.match(semanal, /del martes 01\/09\/2026 al martes 02\/03\/2027/);
  assert.match(t, /80 personas/);
  assert.match(t, /\{otra\}/, "lo que no conoce lo deja a la vista");
  assert.doesNotMatch(t, /Marcador|Pintar/);
  assert.match(comodato.completarComodato({ ...cfg, comodato_inventariables: true }, p, "Cancha 1", "Poli", "2026-08-01", ["1 Marcador"]), /pasan al inventario de la Secretaría: 1 Marcador\./);
});

/* ───────────── Alertas del Inicio ───────────── */

const HOY = "2026-08-10";
const ped = (n, c) => ({ ...PEDIDO, numero: n, estado: "pendiente", fecha_desde: "2026-09-01", fecha_hasta: "2026-09-01", ...c });

test("urgencias y plazos", () => {
  assert.equal(alertas.urgenciaDe("2026-08-09", HOY), "vencido");
  assert.equal(alertas.urgenciaDe(HOY, HOY), "hoy");
  assert.equal(alertas.urgenciaDe("2026-08-12", HOY), "pronto");
  assert.equal(alertas.urgenciaDe("2026-08-13", HOY), "normal");
  assert.equal(alertas.urgenciaDe(undefined, HOY), "normal");
  assert.equal(alertas.textoPlazo("2026-08-07", HOY), "venció hace 3 días");
  assert.equal(alertas.textoPlazo("2026-08-09", HOY), "venció ayer");
  assert.equal(alertas.textoPlazo(HOY, HOY), "vence hoy");
  assert.equal(alertas.textoPlazo("2026-08-11", HOY), "vence mañana");
  assert.equal(alertas.textoPlazo("2026-08-20", HOY), "faltan 10 días");
  assert.equal(alertas.sumarDias("2026-12-31", 1), "2027-01-01");
  assert.equal(alertas.sumarDias("2028-03-01", -1), "2028-02-29");
  assert.equal(alertas.diasEntre("2026-02-27", "2026-03-02"), 3);
  // 01:30 de la mañana en hora universal todavía es el día anterior en Catamarca.
  assert.equal(alertas.diaEnCatamarca("2026-08-11 01:30:00.000Z"), "2026-08-10");
  assert.equal(alertas.diaEnCatamarca(""), "");
});

test("para responder: el más apurado primero, y si el evento llega antes manda el evento", () => {
  const lista = alertas.paraResponder(
    [
      ped(1, { responder_antes: "2026-08-20" }),
      ped(2, { responder_antes: "2026-08-20", fecha_desde: "2026-08-12", fecha_hasta: "2026-08-12" }),
      ped(3, { estado: "aprobado" }),
      ped(4, { estado: "evaluacion", responder_antes: "2026-08-09" }),
    ],
    HOY,
  );
  assert.deepEqual(lista.map((a) => a.pedido.numero), [4, 2, 1]);
  assert.equal(lista[0].urgencia, "vencido");
  assert.equal(lista[1].fecha, "2026-08-11");
  assert.equal(lista[1].urgencia, "pronto");
});

test("avisar, llamar, comodatos, seguros y contraprestaciones", () => {
  const num = (l) => l.map((a) => [a.pedido.numero, a.urgencia]);
  const decididos = [
    ped(1, { estado: "aprobado", avisado: false, estado_desde: "2026-08-07 15:00:00.000Z" }),
    ped(2, { estado: "aprobado", avisado: true }),
    ped(3, { estado: "inviable", avisado: false, estado_desde: "2026-08-10 15:00:00.000Z" }),
    ped(4, { estado: "inviable", avisado: false, fecha_desde: "2026-08-01", fecha_hasta: "2026-08-01" }),
    ped(5, { estado: "pendiente", avisado: false }),
    ped(6, { estado: "inviable", avisado: false, se_bajo: true }),
  ];
  assert.deepEqual(num(alertas.faltaAvisar(decididos, HOY)), [[1, "vencido"]]);
  assert.deepEqual(num(alertas.faltaLlamar(decididos, HOY)), [[3, "hoy"]], "no se llama por un evento que ya pasó ni a quien se bajó");

  assert.deepEqual(
    num(alertas.comodatosPorFirmar([
      ped(1, { estado: "aprobado", convenio_vence: "2026-08-12" }),
      ped(2, { estado: "aprobado", convenio_firmado: true }),
      ped(4, { estado: "aprobado", convenio_vence: "2026-08-30" }),
    ], HOY)),
    [[1, "pronto"], [4, "normal"]],
  );
  assert.deepEqual(
    num(alertas.segurosPorPresentar([
      ped(1, { estado: "aprobado", seguro_vence: "2026-08-15" }),
      ped(2, { estado: "aprobado", seguro_vence: "2026-08-30" }),
      ped(3, { estado: "aprobado", seguro_vence: "2026-08-09", seguro_presentado: true }),
    ], HOY)),
    [[1, "pronto"]],
  );
  assert.deepEqual(
    num(alertas.contraPorEntregar([
      ped(1, { estado: "aprobado", contra_entrega_vence: "2026-08-09" }),
      ped(2, { estado: "aprobado", contra_entrega_vence: "2026-08-09", contra_entregada: true }),
      ped(3, { estado: "inviable", contra_entrega_vence: "2026-08-09" }),
      ped(4, { estado: "finalizado", contra_entrega_vence: "2026-08-01" }),
      ped(5, { estado: "aprobado", contra_entrega_vence: "2026-08-15" }),
      ped(6, { estado: "aprobado", contra_entrega_vence: "2026-09-15" }),
    ], HOY)),
    [[4, "vencido"], [1, "vencido"], [5, "pronto"]],
  );
});

test("qué falta para completar un evento", () => {
  const f = (c) => alertas.faltaParaCompletar(ped(1, { estado: "finalizado", ...c }));
  const firmado = { convenio_firmado: true, seguro_no_va: true };
  assert.equal(f({}).length, 4);
  assert.deepEqual(f({ ...firmado, contra_entregada: true, devolucion: "con_danos" }), ["resolver los daños"]);
  assert.deepEqual(f({ ...firmado, contra_exenta: true, devolucion: "bien" }), []);
  assert.deepEqual(f({ ...firmado, contra_entregada: true, devolucion: "con_danos", danos_resueltos: true }), []);
  assert.equal(alertas.contraDefinida(ped(1, { contra_detalle: "" })), false);
  assert.equal(alertas.contraDefinida(ped(1, { contra_detalle: "", contra_items: [{ nombre: "x", cantidad: 1 }] })), true);
});

test("próximos eventos: cuenta el día de armado y los de varios días", () => {
  const lista = alertas.proximos(
    [
      ped(1, { estado: "aprobado", fecha_desde: "2026-08-12", fecha_hasta: "2026-08-12", hora_inicio: "18:00" }),
      ped(2, { estado: "aprobado", fecha_desde: "2026-08-12", fecha_hasta: "2026-08-12", hora_inicio: "09:00" }),
      ped(3, { estado: "en_proceso", fecha_desde: "2026-08-08", fecha_hasta: "2026-08-11" }),
      ped(4, { estado: "aprobado", fecha_desde: "2026-08-18", fecha_hasta: "2026-08-18", armado: true, armado_fecha: "2026-08-16" }),
      ped(5, { estado: "aprobado", fecha_desde: "2026-08-17", fecha_hasta: "2026-08-17" }),
      ped(6, { estado: "evaluacion", fecha_desde: "2026-08-12", fecha_hasta: "2026-08-12" }),
      ped(7, { estado: "aprobado", fecha_desde: "2026-08-01", fecha_hasta: "2026-08-09" }),
    ],
    HOY,
  );
  assert.deepEqual(lista.map((p) => p.numero), [3, 2, 1, 4]);
});

test("tareas abiertas de una persona", () => {
  const t = (id, c) => ({ id, estado: "por_hacer", ...c });
  const lista = alertas.tareasAbiertas(
    [t("a", { responsable: "u1", vence: "2026-08-15" }), t("b", { responsable: "u2" }), t("c", { vence: "2026-08-11" }), t("d", { responsable: "u1", estado: "hecha" })],
    "u1",
    HOY,
  );
  assert.deepEqual(lista.map((x) => [x.tarea.id, x.urgencia]), [["c", "pronto"], ["a", "normal"]]);
  assert.deepEqual(alertas.tareasAbiertas([t("c", {})], "u1", HOY, false), []);
});

/* ───────────── Formulario ───────────── */

test("el formulario arma el cuerpo y la consulta de disponibilidad", () => {
  const { window } = new JSDOM(`<form>
    <input name="institucion_nombre" value="  Club Norte "><input name="institucion_tipo" value="club">
    <input name="solicitante_nombre" value="Ana"><input name="solicitante_telefono" value="383">
    <input name="titulo" value="Fiesta"><input name="tipo_evento" value="otro"><input type="checkbox" name="espacios" value="e1" checked><input type="checkbox" name="espacios" value="e2">
    <input name="fecha_desde" value="2026-09-01"><input name="fecha_hasta" value="2026-09-05">
    <input name="hora_inicio" value="10:00"><input name="hora_fin" value="12:00"><input name="asistentes" value="80">
    <input type="checkbox" name="necesidades" value="sillas" checked><input type="checkbox" name="necesidades" value="sonido">
    <input type="radio" name="forma" value="dia" checked><input type="radio" name="forma" value="corridos">
    <input type="checkbox" name="armado" value="si" checked><input name="armado_fecha" value="2026-08-31">
    <input name="armado_hora_inicio" value="18:00"><input name="armado_hora_fin" value="20:00">
    <input name="sitio_web" value="">
  </form>`);
  globalThis.FormData = window.FormData;
  const c = fp.cuerpoDelFormulario(window.document.querySelector("form"));
  assert.equal(c.institucion_nombre, "Club Norte");
  assert.equal(c.fecha_hasta, "2026-09-01", "si no marcó varios días, termina el mismo día");
  assert.equal(c.asistentes, 80);
  assert.deepEqual(c.necesidades, ["sillas"]);
  assert.equal(c.armado, true);
  assert.equal(c.cobra_entrada, false);
  assert.ok(!("institucion" in c) && !("pedido_por" in c));
  const q = dc.consultaDisponibilidad(c);
  assert.deepEqual(q, {
    clase: "evento", horarios: [], recesos: [], espacios: ["e1"], usos: [], fechas: [], sin_fechas: [], fecha_desde: "2026-09-01", fecha_hasta: "2026-09-01", hora_inicio: "10:00", hora_fin: "12:00",
    armado: true, armado_fecha: "2026-08-31", armado_hora_inicio: "18:00", armado_hora_fin: "20:00", dias_semana: [],
  });
  assert.equal(dc.consultaDisponibilidad({ ...c, hora_fin: "09:00" }), null, "termina antes de empezar");
  assert.equal(dc.consultaDisponibilidad({ ...c, espacios: [] }), null);
  assert.equal(dc.consultaDisponibilidad({ ...c, armado_fecha: "" }), null);
  assert.equal(fp.normalizar("  Club Atlético  ÑANDÚ!! "), "club atletico nandu");
});

test("ayudas de pantalla: texto seguro y fechas", () => {
  assert.equal(ui.esc(`<b onclick="x">&'</b>`), "&lt;b onclick=&quot;x&quot;&gt;&amp;&#39;&lt;/b&gt;");
  assert.equal(ui.esc(undefined), "");
  assert.equal(ui.sumarDias("2026-12-30", 3), "2027-01-02");
  const mes = ui.mesDe("2026-02-15");
  assert.equal(mes.length, 42);
  assert.ok(mes.includes("2026-02-01") && mes.includes("2026-02-28"));
  assert.equal(new Date(mes[0] + "T12:00:00Z").getUTCDay(), 1, "la grilla arranca en lunes");
  assert.equal(ui.enlace("/calendario", { mes: "2026-08", espacio: undefined }), "/calendario/?mes=2026-08");
});
