/// <reference path="../pb_data/types.d.ts" />

/**
 * Correos que manda la plataforma. Se anotan primero en `esp_correos` y los
 * manda una tarea que corre cada minuto: así quien pide no espera, y si el
 * servicio de correo falla se vuelve a intentar.
 *
 * Si el correo no está configurado (variables CORREO_* en Dokploy), no se
 * anota nada: la ficha muestra el mensaje listo para mandarlo a mano.
 */

const M = require(`${__hooks}/lib_mensajes.js`);
const P = require(`${__hooks}/lib_pedidos.js`);
const A = require(`${__hooks}/lib_agenda.js`);

const MAX_INTENTOS = 5;

function activo(app) {
  const s = app.settings();
  return !!(s.smtp.enabled && s.smtp.host && s.meta.senderAddress);
}

function esCorreo(x) {
  return /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(x);
}

/** "a@x.com, b@y.com" → lista sin repetidos ni errores. */
function direcciones(t) {
  const salida = [];
  const l = String(t || "").split(/[\s,;]+/);
  for (let i = 0; i < l.length; i++) {
    const x = l[i].trim().toLowerCase();
    if (x && esCorreo(x) && salida.indexOf(x) < 0) salida.push(x);
  }
  return salida;
}

function encolar(app, datos) {
  if (!activo(app)) return null;
  const para = direcciones(datos.para);
  if (!para.length) return null;
  const r = new Record(app.findCollectionByNameOrId("esp_correos"));
  if (datos.pedido) r.set("pedido", datos.pedido);
  r.set("tipo", datos.tipo);
  r.set("para", para.join(", "));
  r.set("asunto", String(datos.asunto).slice(0, 300));
  r.set("texto", String(datos.texto).slice(0, 20000));
  r.set("estado", "en_cola");
  r.set("intentos", 0);
  app.save(r);
  return r;
}

function base(app) {
  return String(app.settings().meta.appURL || "").replace(/\/+$/, "");
}

/** Un pedido guardado, con los datos que usan los mensajes. */
function datosDePedido(r) {
  const o = P.pedidoPlano(r);
  o.codigo = P.codigoCorto(r.getInt("numero"));
  const textos = ["solicitante_nombre", "responder_antes", "convenio_vence", "seguro_vence", "contra_entrega_vence"];
  for (let i = 0; i < textos.length; i++) o[textos[i]] = r.getString(textos[i]);
  const marcas = ["convenio_firmado", "seguro_presentado", "seguro_no_va", "contra_exenta", "contra_entregada", "riesgo"];
  for (let i = 0; i < marcas.length; i++) o[marcas[i]] = r.getBool(marcas[i]);
  o.asistentes = r.getInt("asistentes");
  return o;
}

/** Lo que rodea al pedido: lugar, enlaces, contacto y si se pisa con algo. */
function contexto(app, r, cfg) {
  const plano = P.pedidoPlano(r);
  const l = P.lugarDe(app, plano.espacios);
  const url = base(app);
  let sePisa = false;
  try {
    sePisa = P.disponibilidad(app, plano).conflictos.length > 0;
  } catch (_) {
    sePisa = false;
  }
  return {
    organismo: cfg.organismo,
    espacio: l.espacio,
    sede: l.sede,
    detalle: M.detalleEspacios(plano, l.nombres),
    lugar_convenio: cfg.lugar_convenio,
    seguimiento: `${url}/seguimiento/?c=${r.getString("codigo")}`,
    ficha: `${url}/pedidos/ficha/?id=${r.id}`,
    contacto: [cfg.contacto_telefono, cfg.contacto_email].filter((x) => x).join(" · "),
    se_pisa: sePisa,
    poca_anticipacion: r.getInt("dias_al_entrar") < cfg.dias_anticipacion,
    dias_anticipacion: cfg.dias_anticipacion,
  };
}

/** El mensaje que le corresponde a la institución ahora (o null: va por teléfono). */
function mensajeActual(app, r) {
  const cfg = P.config(app);
  return M.institucion(datosDePedido(r), contexto(app, r, cfg));
}

/** Correo automático a la institución: al entrar, al evaluar, al aprobar y si cambia algo ya aprobado. */
function avisarInstitucion(app, r, cambio) {
  const e = r.getString("estado");
  if (["pendiente", "evaluacion", "aprobado"].indexOf(e) < 0) return null;
  const m = M.institucion(datosDePedido(r), Object.assign(contexto(app, r, P.config(app)), { cambio: !!cambio }));
  if (!m) return null;
  return encolar(app, { pedido: r.id, tipo: e, para: r.getString("solicitante_email"), asunto: m.asunto, texto: m.texto });
}

/** Correo interno: entró un pedido (por el formulario o por la mesa). */
function avisarEquipo(app, r) {
  const cfg = P.config(app);
  if (!cfg.correo_avisos) return null;
  const p = datosDePedido(r);
  const m = M.pedidoNuevo(p, contexto(app, r, cfg));
  return encolar(app, { pedido: r.id, tipo: "equipo", para: cfg.correo_avisos, asunto: m.asunto, texto: m.texto });
}

function escaparHtml(t) {
  return String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Texto simple → correo prolijo, con los enlaces tocables. */
function aHtml(texto) {
  const parrafos = escaparHtml(texto)
    .replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" style="color:#3259b1">${u}</a>`)
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px">${p.replace(/\n/g, "<br>")}</p>`)
    .join("");
  return (
    `<div style="background:#eff1f7;padding:24px 12px;font-family:Segoe UI,Helvetica,Arial,sans-serif">` +
    `<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;border-top:5px solid #222a59;padding:26px 28px;color:#182634;font-size:15px;line-height:1.55">${parrafos}</div></div>`
  );
}

/** El pedido cambió de estado mientras el correo esperaba: ya no hay que mandarlo. */
function yaNoVa(app, c) {
  const tipo = c.getString("tipo");
  if (!c.getString("pedido") || ["pendiente", "evaluacion", "aprobado"].indexOf(tipo) < 0) return false;
  try {
    const e = app.findRecordById("esp_pedidos", c.getString("pedido")).getString("estado");
    if (e === "inviable") return true;
    return tipo === "aprobado" ? P.CONFIRMADOS.indexOf(e) < 0 : P.CONFIRMADOS.indexOf(e) >= 0;
  } catch (_) {
    return true;
  }
}

/** Manda lo que está en la cola. Lo llama la tarea de cada minuto. */
function despachar(app) {
  if (!activo(app)) return 0;
  const cola = app.findRecordsByFilter("esp_correos", "estado = 'en_cola'", "created", 15, 0);
  const s = app.settings();
  let mandados = 0;
  for (let i = 0; i < cola.length; i++) {
    const c = cola[i];
    if (yaNoVa(app, c)) {
      app.delete(c);
      continue;
    }
    try {
      const msg = new MailerMessage({
        from: { address: s.meta.senderAddress, name: s.meta.senderName },
        to: direcciones(c.getString("para")).map((x) => ({ address: x })),
        subject: c.getString("asunto"),
        text: c.getString("texto"),
        html: aHtml(c.getString("texto")),
      });
      app.newMailClient().send(msg);
      c.set("estado", "enviado");
      c.set("enviado_en", new DateTime());
      c.set("error", "");
      app.save(c);
      mandados++;
      if (c.getString("tipo") === "aprobado" && c.getString("pedido")) marcarAvisado(app, c.getString("pedido"));
    } catch (err) {
      const n = c.getInt("intentos") + 1;
      c.set("intentos", n);
      c.set("error", String(err).slice(0, 500));
      if (n >= MAX_INTENTOS) c.set("estado", "fallo");
      app.save(c);
      console.log("[correo] no se pudo mandar — " + err);
    }
  }
  return mandados;
}

/** El correo de «aprobado» salió: ya está avisado. */
function marcarAvisado(app, pedidoId) {
  try {
    const r = app.findRecordById("esp_pedidos", pedidoId);
    if (r.getBool("avisado") || P.CONFIRMADOS.indexOf(r.getString("estado")) < 0) return;
    r.set("avisado", true);
    r.set("avisado_en", new DateTime());
    app.saveNoValidate(r);
  } catch (err) {
    console.log("[correo] no se pudo marcar como avisado — " + err);
  }
}

module.exports = {
  activo, direcciones, encolar, base, datosDePedido, contexto, mensajeActual,
  avisarInstitucion, avisarEquipo, despachar, aHtml, hoy: A.hoy,
};
