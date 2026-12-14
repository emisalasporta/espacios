// @ts-check
import { defineConfig } from "astro/config";

/**
 * Sitio estático, igual que el sistema DPRD.
 *
 * Las páginas se arman una vez (HTML, JS y CSS) y todos los datos se piden
 * desde el navegador a la API de PocketBase. PocketBase sirve las pantallas
 * y los datos juntos: en el servidor corre UN solo programa.
 *
 * `npm run build` deja todo en web/dist; el Dockerfile lo copia a pb_public.
 */
export default defineConfig({
  output: "static",
  trailingSlash: "ignore",
  server: {
    port: 4321,
    host: true,
  },
});
