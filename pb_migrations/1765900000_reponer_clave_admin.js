/// <reference path="../pb_data/types.d.ts" />

/**
 * Una sola vez (16/12/2026): Emiliano perdió su contraseña de administrador.
 * Le vuelve a poner la clave provisoria de Dokploy (ESPACIOS_ADMIN_CLAVE) y le
 * pide elegir una nueva al entrar, igual que la primera vez.
 * Si falta alguna variable o el usuario, no hace nada.
 */
migrate(
  (app) => {
    const email = String($os.getenv("ESPACIOS_ADMIN_EMAIL") || "").trim().toLowerCase();
    const clave = String($os.getenv("ESPACIOS_ADMIN_CLAVE") || "").trim();
    if (!email || clave.length < 10) {
      console.log("[migración] reponer clave: faltan variables, no se toca nada.");
      return;
    }
    let u = null;
    try {
      u = app.findFirstRecordByData("usuarios", "email", email);
    } catch (_) {
      u = null;
    }
    if (!u) {
      console.log("[migración] reponer clave: no encontré el usuario, no se toca nada.");
      return;
    }
    u.setPassword(clave);
    u.set("debe_cambiar_clave", true);
    u.set("activo", true);
    app.save(u);
    console.log("[migración] clave provisoria repuesta para el administrador.");
  },
  (app) => {
    /* nada que deshacer */
  }
);
