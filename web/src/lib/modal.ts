/**
 * Ventanas emergentes con formulario (crear / editar) y confirmaciones.
 * Un solo lugar para que todas se vean y se comporten igual.
 */
import { esc, mensajeDeError, campoInvalido } from "./ui";

type OpcionesModal = {
  titulo: string;
  /** HTML de los campos (va adentro de un <form>). */
  cuerpo: string;
  textoGuardar?: string;
  /** Se llama con el formulario; si tira un error, se muestra y la ventana queda abierta. */
  alGuardar?: (form: HTMLFormElement) => Promise<void> | void;
  /** Si viene, aparece "Eliminar" a la izquierda (con confirmación). */
  alBorrar?: () => Promise<void> | void;
  textoBorrar?: string;
  confirmarBorrar?: string;
  /** Para enganchar comportamiento a los campos recién dibujados. */
  alAbrir?: (form: HTMLFormElement, dlg: HTMLDialogElement) => void;
  ancho?: "chico" | "normal";
  soloLectura?: boolean;
};

export function abrirModal(o: OpcionesModal): HTMLDialogElement {
  const dlg = document.createElement("dialog");
  dlg.className = "modal";
  if (o.ancho === "chico") dlg.style.maxWidth = "min(480px, 94vw)";
  dlg.innerHTML = `
    <form method="dialog" novalidate>
      <div class="modal-head"><h3>${esc(o.titulo)}</h3><button type="button" class="modal-cerrar" aria-label="Cerrar" data-cerrar>×</button></div>
      <div class="modal-body">
        <div class="login-error hidden" data-error role="alert"></div>
        ${o.cuerpo}
      </div>
      <div class="modal-foot">
        ${o.alBorrar ? `<button type="button" class="btn btn-danger" data-borrar>${esc(o.textoBorrar ?? "Eliminar")}</button>` : ""}
        <button type="button" class="btn btn-ghost" data-cerrar>${o.soloLectura || !o.alGuardar ? "Cerrar" : "Cancelar"}</button>
        ${o.alGuardar && !o.soloLectura ? `<button type="submit" class="btn btn-primary" data-guardar>${esc(o.textoGuardar ?? "Guardar")}</button>` : ""}
      </div>
    </form>`;
  document.body.appendChild(dlg);
  const form = dlg.querySelector("form")!;
  const caja = dlg.querySelector<HTMLElement>("[data-error]")!;
  const error = (t: string) => {
    caja.textContent = t;
    caja.classList.remove("hidden");
    caja.scrollIntoView({ block: "nearest" });
  };

  dlg.querySelectorAll("[data-cerrar]").forEach((b) => b.addEventListener("click", () => dlg.close()));
  dlg.addEventListener("close", () => dlg.remove());

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!o.alGuardar) return dlg.close();
    caja.classList.add("hidden");
    if (!form.checkValidity()) {
      const mal = campoInvalido(form);
      error(mal.texto);
      mal.campo?.focus();
      return;
    }
    const boton = dlg.querySelector<HTMLButtonElement>("[data-guardar]");
    if (boton) {
      boton.disabled = true;
      boton.dataset.texto = boton.textContent ?? "";
      boton.textContent = "Guardando…";
    }
    try {
      await o.alGuardar(form);
      dlg.close();
    } catch (err) {
      error(mensajeDeError(err));
    } finally {
      if (boton && dlg.open) {
        boton.disabled = false;
        boton.textContent = boton.dataset.texto ?? "Guardar";
      }
    }
  });

  dlg.querySelector("[data-borrar]")?.addEventListener("click", async () => {
    if (!(await confirmar(o.confirmarBorrar ?? "¿Seguro que querés eliminarlo? No se puede deshacer."))) return;
    try {
      await o.alBorrar!();
      dlg.close();
    } catch (err) {
      error(mensajeDeError(err));
    }
  });

  o.alAbrir?.(form, dlg);
  dlg.showModal();
  form.querySelector<HTMLElement>("input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea")?.focus();
  return dlg;
}

/** Pregunta de sí o no, con botones claros. */
export function confirmar(texto: string, si = "Sí, seguir", no = "No"): Promise<boolean> {
  return new Promise((resolver) => {
    const dlg = document.createElement("dialog");
    dlg.className = "modal";
    dlg.style.maxWidth = "min(440px, 94vw)";
    dlg.innerHTML = `
      <div class="modal-body"><p style="margin:0;line-height:1.55">${esc(texto)}</p></div>
      <div class="modal-foot">
        <button type="button" class="btn btn-ghost" data-no>${esc(no)}</button>
        <button type="button" class="btn btn-primary" data-si>${esc(si)}</button>
      </div>`;
    document.body.appendChild(dlg);
    let respuesta = false;
    dlg.querySelector("[data-si]")!.addEventListener("click", () => {
      respuesta = true;
      dlg.close();
    });
    dlg.querySelector("[data-no]")!.addEventListener("click", () => dlg.close());
    dlg.addEventListener("close", () => {
      dlg.remove();
      resolver(respuesta);
    });
    dlg.showModal();
  });
}

/** Lee un formulario como objeto plano (las casillas repetidas, como lista). */
export function valores(form: HTMLFormElement): Record<string, string | string[] | boolean> {
  const salida: Record<string, string | string[] | boolean> = {};
  const fd = new FormData(form);
  const multiples = new Set<string>();
  form.querySelectorAll<HTMLInputElement>("input[type=checkbox][name]").forEach((c) => {
    if (c.dataset.bool !== undefined) salida[c.name] = c.checked;
    else multiples.add(c.name);
  });
  form.querySelectorAll<HTMLSelectElement>("select[multiple][name]").forEach((s) => multiples.add(s.name));
  for (const n of multiples) salida[n] = fd.getAll(n).map(String);
  for (const [k, v] of fd.entries()) {
    if (multiples.has(k) || typeof salida[k] === "boolean") continue;
    salida[k] = String(v).trim();
  }
  return salida;
}

/** Atajo para escribir un campo en los modales. */
export function campo(etiqueta: string, control: string, ayuda = "", ancho = false): string {
  return `<label class="field${ancho ? " ancho" : ""}"><span>${esc(etiqueta)}</span>${control}${ayuda ? `<small>${esc(ayuda)}</small>` : ""}</label>`;
}
