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

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const lib = join(raiz, "web", "src", "lib");
const require = createRequire(import.meta.url);

// Las librerías de la pantalla están en TypeScript: se empaquetan para Node.
const dir = mkdtempSync(join(tmpdir(), "espacios-lib-"));
const entrada = join(dir, "entrada.ts");
writeFileSync(
  entrada,
  ["alertas", "mensajes", "catalogos", "formularioPedido", "ui"].map((m) => `export * as ${m} from ${JSON.stringify(join(lib, m))};`).join("\n"),
);
const salida = join(dir, "libs.mjs");
await build({ entryPoints: [entrada], bundle: true, format: "esm", platform: "node", outfile: salida, logLevel: "silent", define: { "import.meta.env": "{}" } });
const { alertas, mensajes, catalogos, formularioPedido: fp, ui } = await import(pathToFileURL(salida).href);

/* ───────────── La pantalla y el servidor hablan igual ───────────── */

/** Corre la migración contra una base de mentira para leer qué opciones guarda. */
function opcionesDeLaBase() {
  const tablas = {};
  class Collection {
    constructor(o) {
      Object.assign(this, o);
      this.fields = Object.assign([...(o.fields ?? [])], {
        getByName: (n) => this.fields.find((f) => f.name === n) ?? {},
        add: (f) => this.fields.push(f),
      });
      this.authAlert = {};
    }
  }
  class Record {
    set() {}
  }
  const app = {
    findCollectionByNameOrId: (n) => {
      if (!tablas[n]) throw new Error("no existe");
      return tablas[n];
    },
    save: (c) => {
      if (c instanceof Collection) tablas[c.name] = c;
    },
    // Los ajustes generales no interesan acá: cualquier cosa que se toque existe.
    settings: () => {
      const vivo = () => new Proxy({}, { get: (o, k) => (k in o ? o[k] : (o[k] = vivo())) });
      return vivo();
    },
  };
  const codigo = readFileSync(join(raiz, "pb_migrations", "1765700000_estructura_inicial.js"), "utf8");
  vm.runInNewContext(codigo, { migrate: (subir) => subir(app), Collection, Record });
  const valores = (tabla, campo) => {
    const f = tablas[tabla]?.fields.find((x) => x.name === campo);
    assert.ok(f, `falta ${tabla}.${campo}`);
    return [...f.values].sort();
  };
  return valores;
}
const base = opcionesDeLaBase();
const claves = (o) => Object.keys(o).sort();

test("los catálogos de la pantalla tienen las mismas opciones que la base", () => {
  assert.deepEqual(claves(catalogos.TIPOS_INSTITUCION), base("esp_instituciones", "tipo"));
  assert.deepEqual(claves(catalogos.TIPOS_EVENTO), base("esp_pedidos", "tipo_evento"));
  assert.deepEqual(claves(catalogos.NECESIDADES), base("esp_pedidos", "necesidades"));
  assert.deepEqual(claves(catalogos.TIPOS_ESPACIO), base("esp_espacios", "tipo"));
  assert.deepEqual(claves(catalogos.CARACTERISTICAS), base("esp_espacios", "caracteristicas"));
  assert.deepEqual(claves(catalogos.AREAS), base("esp_actividades", "area"));
  assert.deepEqual(claves(catalogos.DIAS), base("esp_actividades", "dias"));
  assert.deepEqual(claves(catalogos.ESTADOS_TAREA), base("esp_tareas", "estado"));
  assert.deepEqual([...catalogos.ORDEN_ESTADOS].sort(), base("esp_pedidos", "estado"));
  assert.deepEqual(claves(catalogos.ESTADOS), base("esp_pedidos", "estado"));
});

test("los pasos entre estados son los mismos en la pantalla y en el servidor", () => {
  const codigo = readFileSync(join(raiz, "pb_hooks", "lib_pedidos.js"), "utf8");
  const bloque = codigo.match(/const PASOS = (\{[\s\S]*?\n\});/);
  assert.ok(bloque, "no encontré PASOS en el servidor");
  const delServidor = vm.runInNewContext(`(${bloque[1]})`);
  assert.deepEqual(catalogos.PASOS, JSON.parse(JSON.stringify(delServidor)));
  globalThis.__hooks = join(raiz, "pb_hooks");
  const P = require(join(raiz, "pb_hooks", "lib_pedidos.js"));
  assert.deepEqual(claves(catalogos.TIPOS_INSTITUCION), [...P.TIPOS_INSTITUCION].sort());
  assert.deepEqual(claves(catalogos.TIPOS_EVENTO), [...P.TIPOS_EVENTO].sort());
  assert.deepEqual(claves(catalogos.NECESIDADES), [...P.NECESIDADES].sort());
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

test("el mensaje a la institución dice lo justo en cada estado", () => {
  const m = (cambios) => mensajes.mensajeInstitucion({ ...PEDIDO, ...cambios }, DATOS).texto;
  for (const estado of catalogos.ORDEN_ESTADOS) {
    const t = m({ estado });
    assert.match(t, /^Hola Marta, te escribimos de la Secretaría de Deportes y Recreación por el pedido N° 7/);
    assert.match(t, /el sábado 12\/09, de 17:00 a 21:00/);
    assert.match(t, /https:\/\/x\/seguimiento\/\?c=abc$/);
    assert.doesNotMatch(t, /undefined|null|NaN/, estado);
  }
  assert.match(m({ estado: "pendiente", responder_antes: "2026-08-20" }), /Te respondemos antes del jueves 20\/08/);
  const viable = m({ estado: "viable", convenio_vence: "2026-08-30", contra_entrega_vence: "2026-09-10" });
  assert.match(viable, /falta firmar el convenio antes del domingo 30\/08 en la Secretaría/);
  assert.match(viable, /contraprestación se pide: Pintar las líneas/);
  assert.match(viable, /Se entrega hasta el jueves 10\/09/);
  assert.doesNotMatch(m({ estado: "viable", contra_exenta: true }), /convenio|contraprestación/, "exento: no se pide nada");
  assert.match(m({ estado: "aprobado" }), /Te recordamos la contraprestación: Pintar las líneas/);
  assert.doesNotMatch(m({ estado: "aprobado", contra_entregada: true }), /contraprestación/);
  const no = m({ estado: "inviable", motivo: "Hay un torneo provincial", alternativa: "El domingo 13" });
  assert.match(no, /Motivo: Hay un torneo provincial/);
  assert.match(no, /Te proponemos: El domingo 13/);
  assert.match(m({ estado: "viable", fecha_hasta: "2026-09-13" }), /del sábado 12\/09 al domingo 13\/09/);
});

test("recordatorios y aviso al taller", () => {
  const p = { ...PEDIDO, estado: "viable", convenio_vence: "2026-08-30", contra_entrega_vence: "2026-09-10" };
  assert.match(mensajes.recordatorio(p, DATOS, "convenio"), /falta firmar el convenio antes del domingo 30\/08 en la Secretaría/);
  assert.match(mensajes.recordatorio(p, DATOS, "entrega"), /contraprestación: Pintar las líneas \(hasta el jueves 10\/09\)/);
  const t = mensajes.mensajeTaller({ nombre: "Escuela de vóley", responsable_nombre: "Ana Pérez" }, p, DATOS, ["2026-09-12"]);
  assert.match(t, /^Hola Ana, /);
  assert.match(t, /sábado 12\/09 de 17:00 a 21:00 Cancha 1 \(Poli Capital\)/);
  assert.match(t, /«Escuela de vóley» no se va a poder hacer/);
  assert.match(mensajes.mensajeTaller({ nombre: "X" }, p, DATOS, []), /^Hola, te escribimos/);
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

test("falta avisar, convenios y contraprestaciones", () => {
  const avisar = alertas.faltaAvisar(
    [
      ped(1, { estado: "viable", avisado: false, estado_desde: "2026-08-07 15:00:00.000Z" }),
      ped(2, { estado: "viable", avisado: true }),
      ped(3, { estado: "aprobado", avisado: false, estado_desde: "2026-08-10 15:00:00.000Z" }),
      ped(4, { estado: "inviable", avisado: false, fecha_desde: "2026-08-01", fecha_hasta: "2026-08-01" }),
      ped(5, { estado: "pendiente", avisado: false }),
    ],
    HOY,
  );
  assert.deepEqual(avisar.map((a) => [a.pedido.numero, a.urgencia]), [[1, "vencido"], [3, "hoy"]]);

  const conv = alertas.conveniosPorFirmar(
    [
      ped(1, { estado: "viable", convenio_vence: "2026-08-12" }),
      ped(2, { estado: "viable", convenio_firmado: true }),
      ped(3, { estado: "viable", contra_exenta: true }),
      ped(4, { estado: "viable", convenio_vence: "2026-08-30" }),
    ],
    HOY,
  );
  assert.deepEqual(conv.map((a) => [a.pedido.numero, a.urgencia]), [[1, "pronto"], [4, "normal"]]);

  const contra = alertas.contraPorEntregar(
    [
      ped(1, { estado: "aprobado", contra_entrega_vence: "2026-08-09" }),
      ped(2, { estado: "aprobado", contra_entrega_vence: "2026-08-09", contra_entregada: true }),
      ped(3, { estado: "inviable", contra_entrega_vence: "2026-08-09" }),
      ped(4, { estado: "viable" }),
    ],
    HOY,
  );
  assert.deepEqual(contra.map((a) => [a.pedido.numero, a.urgencia]), [[1, "vencido"]]);
});

test("próximos eventos: cuenta el día de armado y los de varios días", () => {
  const lista = alertas.proximos(
    [
      ped(1, { estado: "aprobado", fecha_desde: "2026-08-12", fecha_hasta: "2026-08-12", hora_inicio: "18:00" }),
      ped(2, { estado: "aprobado", fecha_desde: "2026-08-12", fecha_hasta: "2026-08-12", hora_inicio: "09:00" }),
      ped(3, { estado: "aprobado", fecha_desde: "2026-08-08", fecha_hasta: "2026-08-11" }),
      ped(4, { estado: "aprobado", fecha_desde: "2026-08-18", fecha_hasta: "2026-08-18", armado: true, armado_fecha: "2026-08-16" }),
      ped(5, { estado: "aprobado", fecha_desde: "2026-08-17", fecha_hasta: "2026-08-17" }),
      ped(6, { estado: "viable", fecha_desde: "2026-08-12", fecha_hasta: "2026-08-12" }),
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
    <input name="titulo" value="Fiesta"><input name="tipo_evento" value="otro"><input name="espacio" value="e1">
    <input name="fecha_desde" value="2026-09-01"><input name="fecha_hasta" value="2026-09-05">
    <input name="hora_inicio" value="10:00"><input name="hora_fin" value="12:00"><input name="asistentes" value="80">
    <input type="checkbox" name="necesidades" value="sillas" checked><input type="checkbox" name="necesidades" value="sonido">
    <input type="checkbox" name="varios_dias" value="si">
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
  const q = fp.consultaDisponibilidad(c);
  assert.deepEqual(q, {
    espacio: "e1", fecha_desde: "2026-09-01", fecha_hasta: "2026-09-01", hora_inicio: "10:00", hora_fin: "12:00",
    armado: true, armado_fecha: "2026-08-31", armado_hora_inicio: "18:00", armado_hora_fin: "20:00",
  });
  assert.equal(fp.consultaDisponibilidad({ ...c, hora_fin: "09:00" }), null, "termina antes de empezar");
  assert.equal(fp.consultaDisponibilidad({ ...c, espacio: "" }), null);
  assert.equal(fp.consultaDisponibilidad({ ...c, armado_fecha: "" }), null);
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
