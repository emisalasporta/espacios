// Arranca un PocketBase de prueba, limpio, con las migraciones y los ganchos
// de la plataforma. Cada archivo de pruebas usa el suyo.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
export const A = require(join(raiz, "pb_hooks", "lib_agenda.js"));

export const ADMIN = { email: "admin@prueba.local", clave: "claveadmin123" };

let puertoLibre = 8150 + Math.floor(Math.random() * 400);

export const SUPER = { email: "soporte@prueba.local", clave: "clavedesoporte123" };

export async function arrancar({ publico, entorno } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "espacios-"));
  const puerto = puertoLibre++;
  const binario = existsSync(join(raiz, "pocketbase")) ? join(raiz, "pocketbase") : "/tmp/pbbin/pocketbase";
  const proc = spawn(binario, [
    "serve", `--http=127.0.0.1:${puerto}`, `--dir=${dir}`,
    `--hooksDir=${join(raiz, "pb_hooks")}`, `--migrationsDir=${join(raiz, "pb_migrations")}`,
    ...(publico ? [`--publicDir=${publico}`] : []),
  ], {
    env: {
      ...process.env,
      ESPACIOS_ADMIN_EMAIL: ADMIN.email,
      ESPACIOS_ADMIN_CLAVE: ADMIN.clave,
      ESPACIOS_ADMIN_NOMBRE: "Emi Prueba",
      ESPACIOS_SUPER_EMAIL: SUPER.email,
      ESPACIOS_SUPER_CLAVE: SUPER.clave,
      ESPACIOS_URL: "https://espacios.prueba",
      ...entorno,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  proc.stdout.on("data", (d) => (log += d));
  proc.stderr.on("data", (d) => (log += d));
  const url = `http://127.0.0.1:${puerto}`;
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(url + "/api/health");
      if (r.ok) break;
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 100));
  }
  let ip = 1;
  const api = async (metodo, ruta, { token, cuerpo, ipFija } = {}) => {
    const h = { "Content-Type": "application/json" };
    if (token) h.Authorization = token;
    // Cada pedido "llega" desde otra dirección, para que el límite de
    // intentos no se mezcle entre pruebas (salvo que se pida una fija).
    h["X-Forwarded-For"] = ipFija || `10.0.${Math.floor(ip / 250)}.${(ip++ % 250) + 1}`;
    const r = await fetch(url + ruta, { method: metodo, headers: h, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
    const texto = await r.text();
    let datos = null;
    try {
      datos = JSON.parse(texto);
    } catch (_) {
      datos = texto;
    }
    return { status: r.status, datos };
  };
  const entrar = async (email, clave) => {
    const r = await api("POST", "/api/collections/usuarios/auth-with-password", { cuerpo: { identity: email, password: clave } });
    if (r.status !== 200) throw new Error("no pudo entrar " + email + ": " + JSON.stringify(r.datos));
    return { token: r.datos.token, usuario: r.datos.record };
  };
  /** Corre ahora una de las tareas que el sistema hace por horario. */
  const correrTarea = async (id) => {
    const s = await api("POST", "/api/collections/_superusers/auth-with-password", { cuerpo: { identity: SUPER.email, password: SUPER.clave } });
    const r = await api("POST", `/api/crons/${id}`, { token: s.datos.token });
    if (r.status !== 204) throw new Error("no corrió " + id + ": " + JSON.stringify(r.datos));
    await new Promise((r) => setTimeout(r, 400));
  };
  const cerrar = () => {
    proc.kill("SIGTERM");
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch (_) {}
  };
  return { url, api, entrar, cerrar, correrTarea, dir, log: () => log };
}

/** Fecha a N días de hoy (hora de Argentina). */
export const dentroDe = (n) => A.sumarDias(A.hoy(), n);
