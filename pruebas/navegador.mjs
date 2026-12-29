// "Navegador" de prueba para las pantallas, sin Chrome.
//
// Abre una página ya armada (web/dist, servida por un PocketBase de prueba)
// dentro de jsdom y corre sus scripts de verdad contra ese servidor. Así se
// prueba lo mismo que ve una persona: que la pantalla cargue sin errores,
// que muestre lo que tiene que mostrar y que los botones hagan lo que dicen.
//
// jsdom no corre módulos de JavaScript, así que los scripts de cada página se
// juntan en uno solo con esbuild (igual que los cargaría el navegador, en el
// mismo orden y compartiendo las mismas piezas).
import { JSDOM, VirtualConsole } from "jsdom";
import { build } from "esbuild";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
export const DIST = join(raiz, "web", "dist");

const paquetes = new Map();

async function scriptsDe(html) {
  const fuentes = [...html.matchAll(/<script type="module" src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  const clave = fuentes.join("|");
  if (paquetes.has(clave)) return paquetes.get(clave);
  const entrada = fuentes.map((f) => `import ${JSON.stringify(join(DIST, f))};`).join("\n");
  const r = await build({
    stdin: { contents: entrada, resolveDir: DIST, loader: "js" },
    bundle: true,
    format: "iife",
    write: false,
    platform: "browser",
    target: "es2022",
    logLevel: "silent",
  });
  const codigo = r.outputFiles[0].text;
  paquetes.set(clave, codigo);
  return codigo;
}

/**
 * Abre `ruta` en el servidor `url`. `sesion` = { token, record } (o nada).
 * Devuelve { window, document, errores, redirigio, esperar, texto, clic, ... }.
 */
export async function abrir(url, ruta, sesion, { memoria } = {}) {
  const base = new URL(ruta, url).href;
  const res = await fetch(base);
  let html = await res.text();
  const codigo = await scriptsDe(html);
  html = html.replace(/<script type="module" src="[^"]+"><\/script>/g, "");

  const errores = [];
  const redirecciones = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => {
    const m = String(e?.message ?? e);
    // jsdom no navega: tomamos nota de adónde quiso ir la página.
    if (m.includes("Not implemented: navigation")) return;
    if (m.includes("Could not parse CSS")) return;
    errores.push("jsdom: " + m);
  });
  vc.on("error", (...a) => errores.push("console.error: " + a.map(String).join(" ")));

  const dom = new JSDOM(html, { url: base, runScripts: "outside-only", pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window;

  // Lo que jsdom no trae y las pantallas usan.
  const nativeFetch = globalThis.fetch;
  w.fetch = (u, opciones = {}) => {
    const o = { ...opciones };
    if (o.signal) {
      const c = new AbortController();
      if (o.signal.aborted) c.abort();
      else o.signal.addEventListener("abort", () => c.abort());
      o.signal = c.signal;
    }
    if (o.body && typeof o.body !== "string" && o.body.constructor?.name === "FormData") {
      const fd = new FormData();
      for (const [k, v] of o.body.entries()) fd.append(k, v);
      o.body = fd;
    }
    return nativeFetch(new URL(String(u), base).href, o).catch((e) => {
      if (e?.name === "AbortError") throw new w.DOMException("abortado", "AbortError");
      throw e;
    });
  };
  w.HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  w.HTMLDialogElement.prototype.close = function () {
    if (!this.hasAttribute("open")) return;
    this.removeAttribute("open");
    this.dispatchEvent(new w.Event("close"));
  };
  w.Element.prototype.scrollIntoView = function () {};
  w.scrollTo = () => {};
  w.TextEncoder = TextEncoder;
  w.TextDecoder = TextDecoder;
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  const portapapeles = { texto: "" };
  Object.defineProperty(w.navigator, "clipboard", {
    value: { writeText: async (t) => void (portapapeles.texto = t) },
  });
  w.HTMLCanvasElement.prototype.getContext = function () {
    return new Proxy({}, { get: (_, k) => (k === "canvas" ? this : () => ({ data: [] })) });
  };
  w.HTMLCanvasElement.prototype.toDataURL = () => "data:image/png;base64,";
  // Adónde quiere ir la página (location.href = ...).
  const espia = (u) => redirecciones.push(new URL(String(u), base).pathname + new URL(String(u), base).search);
  w.addEventListener("error", (e) => errores.push("error: " + (e.error?.stack ?? e.message)));
  w.addEventListener("unhandledrejection", (e) => errores.push("promesa: " + (e.reason?.stack ?? e.reason)));

  if (memoria) for (const [k, v] of Object.entries(memoria)) w.localStorage.setItem(k, v);
  if (sesion) w.localStorage.setItem("pocketbase_auth", JSON.stringify({ token: sesion.token, record: sesion.record }));
  w.sessionStorage.setItem("espacios_ultimo_refresh", String(Date.now()));

  // location.href = "..." en jsdom no navega: lo anotamos en vez de perderlo.
  const codigoConEspia = codigo.replace(/\blocation\.href\s*=(?!=)/g, "__ir__ =");
  w.__redirecciones = redirecciones;
  Object.defineProperty(w, "__ir__", { set: espia, get: () => base });
  w.eval(codigoConEspia);

  const esperar = async (cond, ms = 6000, que = "") => {
    const fin = Date.now() + ms;
    for (;;) {
      let v;
      try {
        v = cond();
      } catch (_) {
        v = false;
      }
      if (v) return v;
      if (Date.now() > fin) throw new Error(`No apareció a tiempo: ${que || cond.toString()}\nErrores: ${errores.join("\n")}\nPantalla: ${w.document.body.textContent.replace(/\s+/g, " ").slice(0, 1500)}`);
      await new Promise((r) => setTimeout(r, 25));
    }
  };
  const $ = (sel) => w.document.querySelector(sel);
  const $$ = (sel) => [...w.document.querySelectorAll(sel)];
  const texto = (sel = "body") => ($(sel)?.textContent ?? "").replace(/\s+/g, " ").trim();
  const clic = (el) => {
    if (typeof el === "string") el = $(el);
    if (!el) throw new Error("No está el elemento para hacer clic");
    el.click();
  };
  /** Botón (o enlace) por su texto. */
  const boton = (t, raizSel = "body") =>
    [...w.document.querySelector(raizSel).querySelectorAll("button, a")].find((b) => b.textContent.replace(/\s+/g, " ").trim() === t);
  const modal = () => $("dialog[open]");
  /** Completa campos de un formulario por nombre. */
  const completar = (form, datos) => {
    for (const [k, v] of Object.entries(datos)) {
      const els = [...form.querySelectorAll(`[name="${k}"]`)];
      if (!els.length) throw new Error("No hay campo " + k);
      for (const el of els) {
        if (el.type === "radio" && el.value !== v) continue;
        if (el.type === "radio") el.checked = true;
        else if (el.type === "checkbox") el.checked = Array.isArray(v) ? v.includes(el.value) : !!v;
        else el.value = v;
        el.dispatchEvent(new w.Event("input", { bubbles: true }));
        el.dispatchEvent(new w.Event("change", { bubbles: true }));
      }
    }
  };
  const enviar = (form) => form.dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
  const cerrar = () => w.close();
  return { window: w, document: w.document, errores, redirecciones, portapapeles, esperar, $, $$, texto, clic, boton, modal, completar, enviar, cerrar };
}

/** Deja a una persona lista para usar las pantallas (ya cambió su clave). */
export async function sesionLista(srv, email, clave) {
  const s = await srv.entrar(email, clave);
  if (s.usuario.debe_cambiar_clave) {
    const nueva = clave + "x";
    const r = await srv.api("PATCH", `/api/collections/usuarios/records/${s.usuario.id}`, {
      token: s.token,
      cuerpo: { oldPassword: clave, password: nueva, passwordConfirm: nueva },
    });
    if (r.status !== 200) throw new Error("no pudo cambiar la clave: " + JSON.stringify(r.datos));
    const s2 = await srv.entrar(email, nueva);
    return { token: s2.token, record: s2.usuario, clave: nueva };
  }
  return { token: s.token, record: s.usuario, clave };
}
