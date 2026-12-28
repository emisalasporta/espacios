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
  return e.next();
});
