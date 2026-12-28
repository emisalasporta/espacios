/// <reference path="../pb_data/types.d.ts" />

/**
 * Las páginas se piden siempre de nuevo (el servidor contesta «no cambió» si
 * es la misma): así, al publicar una versión, nadie queda viendo la anterior.
 * Los archivos de /_astro/ cambian de nombre cuando cambian: esos se guardan.
 */
routerUse((e) => {
  const ruta = e.request.url.path;
  if (ruta.indexOf("/api/") !== 0 && ruta.indexOf("/_/") !== 0) {
    e.response.header().set("Cache-Control", ruta.indexOf("/_astro/") === 0 ? "public, max-age=31536000, immutable" : "no-cache");
  }
  // Quien ya había entrado puede tener guardadas páginas de una versión vieja.
  // Una sola vez por navegador, se le pide que las descarte.
  if (String(e.request.header.get("Cookie") || "").indexOf("espacios_al_dia=1") < 0) {
    e.response.header().set("Clear-Site-Data", '"cache"');
    e.response.header().add("Set-Cookie", "espacios_al_dia=1; Path=/; Max-Age=31536000; Secure; HttpOnly; SameSite=Lax");
  }
  return e.next();
});
