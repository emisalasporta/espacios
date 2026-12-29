// Los avisos automáticos por correo, contra un servidor de correo de mentira.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { arrancar, ADMIN, SUPER, dentroDe } from "./servidor.mjs";

let S, T, esp, buzon, servidor;
const recibidos = [];

/** Un servidor de correo mínimo que guarda lo que le mandan. */
function servidorDeCorreo() {
  return new Promise((listo) => {
    const s = net.createServer((c) => {
      let datos = false;
      let cuerpo = "";
      let para = [];
      c.write("220 prueba\r\n");
      let resto = "";
      c.on("error", () => {});
      c.on("data", (d) => {
        resto += d.toString("utf8");
        let i;
        while ((i = resto.indexOf("\r\n")) >= 0) {
          const l = resto.slice(0, i);
          resto = resto.slice(i + 2);
          if (datos) {
            if (l === ".") {
              datos = false;
              // El panel técnico avisa cada ingreso suyo: no interesa acá.
              if (!para.includes(SUPER.email)) recibidos.push({ para, cuerpo });
              cuerpo = "";
              para = [];
              c.write("250 ok\r\n");
            } else cuerpo += l + "\n";
            continue;
          }
          const v = l.toUpperCase();
          if (v.startsWith("EHLO") || v.startsWith("HELO")) c.write("250 prueba\r\n");
          else if (v.startsWith("RCPT")) {
            para.push(l.match(/<([^>]+)>/)[1]);
            c.write("250 ok\r\n");
          } else if (v === "DATA") {
            datos = true;
            c.write("354 dale\r\n");
          } else if (v === "QUIT") c.end("221 chau\r\n");
          else c.write("250 ok\r\n");
        }
      });
    });
    s.listen(0, "127.0.0.1", () => listo(s));
  });
}

/** El texto de un correo, sin la codificación. */
function legible(m) {
  const partes = m.cuerpo.split(/\n\n/);
  const q = (t) => t.replace(/=\n/g, "").replace(/(=[0-9A-F]{2})+/g, (x) => Buffer.from(x.replace(/=/g, ""), "hex").toString("utf8"));
  const b = partes.map((p) => (/^[A-Za-z0-9+/=\n]{40,}$/.test(p.trim()) ? Buffer.from(p.replace(/\n/g, ""), "base64").toString("utf8") : q(p)));
  const asunto = (m.cuerpo.match(/^Subject: (.*(?:\n .*)*)/m)?.[1] ?? "").replace(/\n /g, "").replace(/=\?utf-8\?q\?(.*?)\?=/gi, (_, x) => q(x.replace(/_/g, " ")));
  return { asunto, texto: b.join("\n\n") };
}

before(async () => {
  servidor = await servidorDeCorreo();
  buzon = servidor.address().port;
  S = await arrancar({ entorno: { CORREO_SERVIDOR: "127.0.0.1", CORREO_PUERTO: String(buzon), CORREO_REMITENTE: "espacios@prueba.local" } });
  T = (await S.entrar(ADMIN.email, ADMIN.clave)).token;
  const sede = (await S.api("POST", "/api/collections/esp_sedes/records", { token: T, cuerpo: { nombre: "Poli Sur", activa: true, encargado_nombre: "Rosa Paz", encargado_email: "rosa@prueba.local" } })).datos.id;
  esp = (await S.api("POST", "/api/collections/esp_espacios/records", { token: T, cuerpo: { sede, nombre: "Playón", tipo: "playon", activo: true, en_formulario: true } })).datos.id;
  const cfg = (await S.api("GET", "/api/collections/esp_config/records", { token: T })).datos.items[0];
  const r = await S.api("PATCH", `/api/collections/esp_config/records/${cfg.id}`, { token: T, cuerpo: { correo_avisos: "equipo@prueba.local; jefa@prueba.local", lugar_convenio: "la Secretaría, de 8 a 13" } });
  assert.equal(r.datos.correo_avisos, "equipo@prueba.local, jefa@prueba.local");
});
after(() => {
  S?.cerrar();
  servidor?.close();
});

const despachar = async (cuantos) => {
  const antes = recibidos.length;
  await S.correrTarea("espacios_correos");
  for (let i = 0; i < 60 && recibidos.length < antes + cuantos; i++) await new Promise((r) => setTimeout(r, 50));
  return recibidos.slice(antes).map((m) => ({ para: m.para, ...legible(m) }));
};
let id;
const cambiar = (cuerpo) => S.api("PATCH", `/api/collections/esp_pedidos/records/${id}`, { token: T, cuerpo });

test("al entrar un pedido salen el acuse a la institución y el aviso al equipo", async () => {
  const r = await S.api("POST", "/api/espacios/pedidos", {
    cuerpo: {
      institucion_nombre: "Club Norte", institucion_tipo: "club", solicitante_nombre: "Ana Pérez", solicitante_telefono: "3834000000", solicitante_email: "ana@club.test",
      acepta_condiciones: true, titulo: "Torneo de otoño", tipo_evento: "deportivo", asistentes: 90, espacio: esp, fecha_desde: dentroDe(20), hora_inicio: "09:00", hora_fin: "12:00",
    },
  });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.correo, true);
  assert.equal(r.datos.codigo_corto, "E-001");
  const m = await despachar(2);
  assert.equal(m.length, 2);
  const acuse = m.find((x) => x.para[0] === "ana@club.test");
  assert.equal(acuse.asunto, "Recibimos tu pedido E-001");
  assert.match(acuse.texto, /te respondemos antes del/);
  assert.match(acuse.texto, /30 días de anticipación/);
  assert.match(acuse.texto, /https:\/\/espacios\.prueba\/seguimiento\/\?c=/);
  const equipo = m.find((x) => x.para.includes("equipo@prueba.local"));
  assert.deepEqual(equipo.para.sort(), ["equipo@prueba.local", "jefa@prueba.local"]);
  assert.match(equipo.texto, /Torneo de otoño/);
  id = (await S.api("GET", "/api/collections/esp_pedidos/records", { token: T })).datos.items[0].id;
});

test("en evaluación y aprobado también, y aprobado queda avisado solo", async () => {
  await cambiar({ estado: "evaluacion" });
  let m = await despachar(1);
  assert.equal(m[0].asunto, "Estamos evaluando tu pedido E-001");
  await cambiar({ estado: "aprobado", contra_detalle: "Veinte litros de pintura" });
  m = await despachar(1);
  assert.equal(m[0].asunto, "Tu pedido E-001 está aprobado");
  assert.match(m[0].texto, /Firmar el comodato/);
  assert.match(m[0].texto, /la Secretaría, de 8 a 13/);
  assert.doesNotMatch(m[0].texto, /pintura/);
  const p = await S.api("GET", `/api/collections/esp_pedidos/records/${id}`, { token: T });
  assert.equal(p.datos.avisado, true);
});

test("inviable no manda ningún correo: queda para llamar", async () => {
  await cambiar({ estado: "inviable", motivo: "Se suspendió" });
  assert.equal((await despachar(0)).length, 0);
  const c = await S.api("GET", `/api/collections/esp_correos/records?filter=${encodeURIComponent("estado='en_cola'")}`, { token: T });
  assert.equal(c.datos.totalItems, 0);
  const p = await S.api("GET", `/api/collections/esp_pedidos/records/${id}`, { token: T });
  assert.equal(p.datos.avisado, false);
});

test("el resumen del lunes le llega a cada encargado y al equipo", async () => {
  await S.correrTarea("espacios_semana");
  const m = await despachar(2);
  assert.deepEqual(m.map((x) => x.para[0]).sort(), ["equipo@prueba.local", "rosa@prueba.local"]);
  assert.match(m.find((x) => x.para[0] === "rosa@prueba.local").texto, /Hola Rosa/);
});

test("si el servicio de correo se cae, queda anotado y se reintenta", async () => {
  await new Promise((r) => servidor.close(r));
  const r = await S.api("POST", "/api/espacios/correo-prueba", { token: T });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  await S.correrTarea("espacios_correos");
  const c = (await S.api("GET", `/api/collections/esp_correos/records?filter=${encodeURIComponent("tipo='prueba'")}`, { token: T })).datos.items[0];
  assert.equal(c.estado, "en_cola");
  assert.equal(c.intentos, 1);
  assert.ok(c.error);
});

test("sin correo se puede pedir igual: no queda nada esperando y el enlace funciona", async () => {
  const r = await S.api("POST", "/api/espacios/pedidos", {
    cuerpo: {
      institucion_nombre: "Barrio Sur", institucion_tipo: "organizacion_social", solicitante_nombre: "Luz Díaz", solicitante_telefono: "3834555666", solicitante_email: "",
      acepta_condiciones: true, titulo: "Festival", tipo_evento: "cultural", asistentes: 40, espacio: esp, fecha_desde: dentroDe(60), hora_inicio: "09:00", hora_fin: "12:00",
    },
  });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.correo, false);
  const p = (await S.api("GET", "/api/collections/esp_pedidos/records?sort=-numero", { token: T })).datos.items[0];
  for (const estado of ["evaluacion", "aprobado"]) assert.equal((await S.api("PATCH", `/api/collections/esp_pedidos/records/${p.id}`, { token: T, cuerpo: { estado } })).status, 200);
  const cola = (await S.api("GET", `/api/espacios/pedidos/${p.id}/ayuda`, { token: T })).datos;
  assert.deepEqual(cola.correos, []);
  assert.match(cola.mensaje.texto, /está aprobado/, "queda escrito para mandarlo por WhatsApp");
  assert.equal((await S.api("GET", `/api/espacios/seguimiento/${r.datos.codigo}`)).datos.estado, "aprobado");
  // Un correo mal escrito sí se avisa.
  const mal = await S.api("POST", "/api/espacios/pedidos", { cuerpo: { solicitante_email: "luz@" } });
  assert.match(mal.datos.message, /correo no parece válido/);
});
