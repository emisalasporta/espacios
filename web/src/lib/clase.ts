/**
 * Un pedido puede ser un evento o una actividad de todas las semanas, y una
 * actividad ya acordada se carga directo, sin evaluarla. Los formularios traen
 * las partes de todos los casos y acá se muestra solo lo que corresponde:
 *
 *   data-para="evento" | "actividad" | "directa" | "evaluar"
 *   data-texto='{"evento":"…","actividad":"…","directa":"…"}'
 *
 * Lo que no se ve queda apagado: no traba el envío ni se manda.
 */
export type Caso = { fija: boolean; directa: boolean };

export function casoDe(form: HTMLFormElement): Caso {
  // Por la opción marcada y no por FormData: cuenta aunque todavía esté apagada.
  const de = (n: string) => form.querySelector<HTMLInputElement>(`[name="${n}"]:checked, [name="${n}"][type="hidden"]`)?.value;
  const fija = de("clase") === "actividad";
  return { fija, directa: fija && de("destino") === "directa" };
}

/** Lo que en una actividad ya acordada se puede dejar para después. */
export const SI_ACORDADA = ` <span class="opcional" data-para="directa">(opcional)</span>`;

/** Un rótulo que cambia según lo que se está cargando. */
export function segun(textos: { evento: string; actividad: string; directa?: string }): string {
  return `<span data-texto="${JSON.stringify(textos).replace(/&/g, "&amp;").replace(/"/g, "&quot;")}">${textos.evento}</span>`;
}

export function mostrarSegun(form: HTMLElement, c: Caso): void {
  const va: Record<string, boolean> = { evento: !c.fija, actividad: c.fija, directa: c.directa, evaluar: !c.directa };
  form.querySelectorAll<HTMLElement>("[data-para]").forEach((z) => {
    const si = va[z.dataset.para!];
    z.classList.toggle("hidden", !si);
    z.querySelectorAll<HTMLInputElement>("input, select, textarea").forEach((i) => (i.disabled = !si));
  });
  form.querySelectorAll<HTMLElement>("[data-texto]").forEach((z) => {
    const t = JSON.parse(z.dataset.texto!) as { evento: string; actividad: string; directa?: string };
    z.textContent = c.directa ? (t.directa ?? t.actividad) : c.fija ? t.actividad : t.evento;
  });
}

type Lugar = { id: string; capacidad?: number };
/** Avisa (sin frenar) si van más personas de las que entran en los espacios elegidos. */
export function avisarCapacidad(form: HTMLFormElement, espacios: Lugar[]): () => void {
  const aviso = form.querySelector<HTMLElement>("[data-capacidad]")!;
  const personas = form.elements.namedItem("asistentes") as HTMLInputElement;
  const revisar = () => {
    const ids = new FormData(form).getAll("espacios").map(String);
    const l = espacios.filter((e) => ids.includes(e.id));
    // Entre varios se suman los lugares, si todos tienen su capacidad cargada.
    const cabe = l.length && l.every((e) => e.capacidad) ? l.reduce((t, e) => t + e.capacidad!, 0) : 0;
    const pasa = !!cabe && Number(personas.value) > cabe;
    aviso.classList.toggle("hidden", !pasa);
    aviso.innerHTML = pasa
      ? `<p>${l.length > 1 ? `Entre todos, esos espacios son para ${cabe} personas.` : `Ese espacio es para ${cabe} personas.`} ${casoDe(form).directa ? "Se puede cargar igual." : "Se puede pedir igual, pero hay que evaluarlo."}</p>`
      : "";
  };
  personas.addEventListener("input", revisar);
  return revisar;
}
