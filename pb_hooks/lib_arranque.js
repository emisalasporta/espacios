/// <reference path="../pb_data/types.d.ts" />

/**
 * Configuración del servidor a partir de las variables de entorno de Dokploy.
 * Ninguna clave queda escrita en el repositorio. Si una variable no está, esa
 * parte no se toca.
 *
 *   ESPACIOS_SUPER_EMAIL / ESPACIOS_SUPER_CLAVE
 *       El superusuario del panel técnico (/_/). Queda como el único.
 *
 *   ESPACIOS_URL
 *       La dirección pública, ej. https://espacios.emilianosalasporta.cloud
 *
 *   ESPACIOS_ADMIN_EMAIL / ESPACIOS_ADMIN_NOMBRE / ESPACIOS_ADMIN_CLAVE
 *       El primer usuario administrador de la plataforma. Se crea SOLO si
 *       todavía no hay ningún usuario, y entra con contraseña provisoria
 *       (tiene que elegir una propia la primera vez).
 *
 *   RESPALDO_S3_ENDPOINT / RESPALDO_S3_BUCKET / RESPALDO_S3_REGION /
 *   RESPALDO_S3_ACCESS_KEY / RESPALDO_S3_SECRET / RESPALDO_CONSERVAR
 *       Copia de seguridad diaria fuera del servidor.
 *
 *   CORREO_SERVIDOR / CORREO_PUERTO / CORREO_USUARIO / CORREO_CLAVE /
 *   CORREO_REMITENTE / CORREO_NOMBRE
 *       Los avisos automáticos por correo. Sin estas variables la plataforma
 *       no manda nada: arma el mensaje y lo manda una persona.
 */

function env(nombre) {
  return String($os.getenv(nombre) || "").trim();
}

function superusuario(app) {
  const email = env("ESPACIOS_SUPER_EMAIL");
  const clave = env("ESPACIOS_SUPER_CLAVE");
  if (!email || !clave) return;
  if (clave.length < 12) {
    console.log("[arranque] ESPACIOS_SUPER_CLAVE es demasiado corta (mínimo 12): no se toca el superusuario.");
    return;
  }
  let su = null;
  try {
    su = app.findAuthRecordByEmail("_superusers", email);
  } catch (_) {
    su = null;
  }
  if (!su) {
    su = new Record(app.findCollectionByNameOrId("_superusers"));
    su.set("email", email);
    su.setPassword(clave);
    app.save(su);
    console.log("[arranque] superusuario creado: " + email);
  } else if (!su.validatePassword(clave)) {
    su.setPassword(clave);
    app.save(su);
    console.log("[arranque] contraseña del superusuario actualizada.");
  }
  const otros = app.findRecordsByFilter("_superusers", "email != {:e}", "", 50, 0, { e: email });
  for (let i = 0; i < otros.length; i++) {
    try {
      app.delete(otros[i]);
    } catch (err) {
      console.log("[arranque] no se pudo borrar un superusuario viejo — " + err);
    }
  }
}

function primerAdministrador(app) {
  const email = env("ESPACIOS_ADMIN_EMAIL").toLowerCase();
  const clave = env("ESPACIOS_ADMIN_CLAVE");
  const nombre = env("ESPACIOS_ADMIN_NOMBRE") || "Administrador";
  if (!email || !clave) return;
  const hay = app.findRecordsByFilter("usuarios", "id != ''", "", 1, 0);
  if (hay.length) return;
  if (clave.length < 10) {
    console.log("[arranque] ESPACIOS_ADMIN_CLAVE es demasiado corta (mínimo 10): no se crea el administrador.");
    return;
  }
  const u = new Record(app.findCollectionByNameOrId("usuarios"));
  u.set("email", email);
  u.set("nombre", nombre);
  u.set("rol", "admin");
  u.set("activo", true);
  u.set("verified", true);
  u.set("debe_cambiar_clave", true);
  u.setPassword(clave);
  app.save(u);
  console.log("[arranque] primer administrador creado: " + email);
}

function ajustes(app) {
  const settings = app.settings();
  let cambio = false;
  const poner = (o, k, v) => {
    if (o[k] !== v) {
      o[k] = v;
      cambio = true;
    }
  };
  const url = env("ESPACIOS_URL").replace(/\/+$/, "");
  if (url) poner(settings.meta, "appURL", url);

  const s3 = {
    endpoint: env("RESPALDO_S3_ENDPOINT"),
    bucket: env("RESPALDO_S3_BUCKET"),
    region: env("RESPALDO_S3_REGION"),
    accessKey: env("RESPALDO_S3_ACCESS_KEY"),
    secret: env("RESPALDO_S3_SECRET"),
  };
  const alguna = s3.endpoint || s3.bucket || s3.accessKey || s3.secret;
  const todas = s3.endpoint && s3.bucket && s3.region && s3.accessKey && s3.secret;
  if (todas) {
    const b = settings.backups.s3;
    poner(b, "enabled", true);
    poner(b, "endpoint", s3.endpoint);
    poner(b, "bucket", s3.bucket);
    poner(b, "region", s3.region);
    poner(b, "accessKey", s3.accessKey);
    poner(b, "secret", s3.secret);
    poner(b, "forcePathStyle", true);
  } else if (alguna) {
    console.log("[arranque] faltan variables RESPALDO_S3_*: las copias quedan en el servidor.");
  }
  if (url || alguna || env("ESPACIOS_SUPER_EMAIL")) {
    poner(settings.backups, "cron", "0 6 * * *");
    poner(settings.backups, "cronMaxKeep", parseInt(env("RESPALDO_CONSERVAR"), 10) || 14);
  }
  const correo = {
    host: env("CORREO_SERVIDOR"),
    port: parseInt(env("CORREO_PUERTO"), 10) || 587,
    username: env("CORREO_USUARIO"),
    password: String($os.getenv("CORREO_CLAVE") || "").trim(),
  };
  const remitente = env("CORREO_REMITENTE") || correo.username;
  if (correo.host && remitente && (!correo.username || correo.password)) {
    poner(settings.smtp, "enabled", true);
    poner(settings.smtp, "host", correo.host);
    poner(settings.smtp, "port", correo.port);
    poner(settings.smtp, "username", correo.username);
    poner(settings.smtp, "password", correo.password);
    // 465 cifra desde el principio; los demás puertos cifran al conectar.
    poner(settings.smtp, "tls", correo.port === 465);
    poner(settings.meta, "senderAddress", remitente);
    poner(settings.meta, "senderName", env("CORREO_NOMBRE") || "Secretaría de Deportes y Recreación");
  } else if (settings.smtp.enabled) {
    poner(settings.smtp, "enabled", false);
  }
  if (!correo.host && (correo.username || correo.password)) console.log("[arranque] falta CORREO_SERVIDOR: el correo automático queda apagado.");
  if (cambio) {
    app.save(settings);
    console.log("[arranque] configuración del servidor aplicada.");
  }
}

function aplicar(app) {
  superusuario(app);
  primerAdministrador(app);
  ajustes(app);
}

module.exports = { aplicar };
