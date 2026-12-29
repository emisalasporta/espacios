/**
 * Dónde y cuándo es un evento. Lo usan el formulario (público y del equipo) y
 * la ventana para editar un evento: es la misma pieza en los tres lugares.
 *
 *  - Dónde: uno o varios espacios de una sede.
 *  - Cuándo: UNA de cuatro formas (un día, varios seguidos, días sueltos o
 *    todas las semanas). En las que son de corrido se pueden sacar días.
 *  - Una actividad (campo `clase`) es siempre de todas las semanas: puede tener
 *    otro horario según el día y recesos. Si ya está acordada (`destino`
 *    directa), empieza y termina cuando haga falta, o no tiene fin.
 *  - Con más de un espacio: qué se hace en cada uno y, si hace falta, su
 *    propio horario.
 *
 * Todo lo elegido queda en los campos: `leerDondeCuando` lo arma desde ahí.
 */
import type { Clase, FechaSuelta, HorarioDia, Receso, UsoEspacio } from "./pocketbase";
import { DIAS, opcionesHora } from "./catalogos";
import { diasDe } from "./alertas";
import { diaCorto } from "./mensajes";
import { esc, fecha as fechaCorta } from "./ui";

export type LugarSede = { id: string; nombre: string };
export type LugarEspacio = { id: string; nombre: string; sede: string; cerrado_hasta?: string };

export type DondeCuando = {
  clase: Clase;
  horarios: HorarioDia[];
  recesos: Receso[];
  forma: Forma;
  espacios: string[];
  usos: UsoEspacio[];
  fecha_desde: string;
  fecha_hasta: string;
  hora_inicio: string;
  hora_fin: string;
  dias_semana: string[];
  fechas: FechaSuelta[];
  sin_fechas: string[];
  armado: boolean;
  armado_fecha: string;
  armado_hora_inicio: string;
  armado_hora_fin: string;
};
type Previo = Partial<Omit<DondeCuando, "espacios" | "forma" | "clase">> & { espacio?: string; espacios?: string[] };

export type Forma = "dia" | "corridos" | "sueltos" | "semanal";
const FORMAS: Record<Forma, string> = { dia: "Un día", corridos: "Varios días seguidos", sueltos: "Días sueltos", semanal: "Todas las semanas" };

export function formaDe(p: Previo): Forma {
  if (p.fechas?.length) return "sueltos";
  if (p.dias_semana?.length) return "semanal";
  return p.fecha_hasta && p.fecha_hasta !== p.fecha_desde ? "corridos" : "dia";
}

const campo = (etiqueta: string, control: string, ayuda = "") =>
  `<label class="field"><span>${etiqueta}</span>${control}${ayuda ? `<small>${ayuda}</small>` : ""}</label>`;

export function htmlDonde(sedes: LugarSede[], sede = ""): string {
  const una = sedes.length === 1;
  return `<div data-donde>
      ${campo(
        "Sede",
        `<select name="sede" ${una ? "disabled" : ""} required>${una ? "" : '<option value="">Elegí…</option>'}${sedes
          .map((s) => `<option value="${esc(s.id)}" ${s.id === sede ? "selected" : ""}>${esc(s.nombre)}</option>`)
          .join("")}</select>`,
      )}
      <div class="field" style="margin-top:14px"><span>Espacios</span><small>Podés elegir más de uno.</small>
        <div class="opciones espacios" data-lista-espacios></div></div>
    </div>`;
}

const renglonFecha = (x: Partial<FechaSuelta>, minimo: string) => `<div class="dia-suelto" data-suelto>
    <div class="form-grid tres">
      ${campo("Día", `<input type="date" name="suelto_fecha" required ${minimo ? `min="${esc(minimo)}"` : ""} value="${esc(x.fecha ?? "")}" />`)}
      ${campo("Desde", `<select name="suelto_desde" required>${opcionesHora(x.hora_inicio)}</select>`)}
      ${campo("Hasta", `<select name="suelto_hasta" required>${opcionesHora(x.hora_fin)}</select>`)}
    </div>
    <button type="button" class="btn btn-sm btn-ghost" data-quitar-suelto aria-label="Quitar este día">×</button></div>`;

const renglonReceso = (x: Partial<Receso>) => `<div class="dia-suelto" data-receso>
    <div class="form-grid">
      ${campo("Desde el", `<input type="date" name="receso_desde" required value="${esc(x.desde ?? "")}" />`)}
      ${campo("Hasta el", `<input type="date" name="receso_hasta" required value="${esc(x.hasta ?? "")}" />`)}
    </div>
    <button type="button" class="btn btn-sm btn-ghost" data-quitar-receso aria-label="Quitar este receso">×</button></div>`;

const DIA_ENTERO: Record<string, string> = { lun: "Lunes", mar: "Martes", mie: "Miércoles", jue: "Jueves", vie: "Viernes", sab: "Sábado", dom: "Domingo" };

/** `minimo`: el primer día que se puede elegir (vacío al editar algo ya cargado). */
export function htmlCuando(p: Previo, minimo: string, textoArmado: string): string {
  const forma = formaDe(p);
  const min = minimo ? `min="${esc(minimo)}"` : "";
  const primera = p.fechas?.[0];
  return `<div data-cuando data-minimo="${esc(minimo)}">
    <div class="opciones formas" data-de-evento role="radiogroup" aria-label="Cuándo es">${Object.entries(FORMAS)
      .map(([k, v]) => `<label class="chk chico"><input type="radio" name="forma" value="${k}" ${k === forma ? "checked" : ""}/> ${v}</label>`)
      .join("")}</div>
    <div class="form-grid tres">
      ${campo("Día", `<input type="date" name="fecha_desde" required ${min} value="${esc(p.fecha_desde ?? "")}" />`)}
      ${campo("Desde", `<select name="hora_inicio" required>${opcionesHora(primera?.hora_inicio ?? p.hora_inicio)}</select>`)}
      ${campo("Hasta", `<select name="hora_fin" required>${opcionesHora(primera?.hora_fin ?? p.hora_fin)}</select>`)}
    </div>
    <div data-forma="sueltos">
      <div data-sueltos>${(p.fechas ?? []).slice(1).map((x) => renglonFecha(x, minimo)).join("")}</div>
      <button type="button" class="btn btn-sm" data-sumar-suelto style="margin-top:12px">Agregar otro día</button>
    </div>
    <div class="form-grid tres" data-forma="corridos">
      ${campo("Último día", `<input type="date" name="fecha_hasta" ${min} value="${esc(forma === "corridos" ? (p.fecha_hasta ?? "") : "")}" />`, "Mismo horario cada día.")}
    </div>
    <div data-forma="semanal">
      <div class="sub-titulo">Qué días</div>
      <div class="opciones dias">${Object.entries(DIAS)
        .map(([k, v]) => `<label class="chk chico"><input type="checkbox" name="dias_semana" value="${k}" ${p.dias_semana?.includes(k) ? "checked" : ""}/> ${v}</label>`)
        .join("")}</div>
      <div class="form-grid tres" style="margin-top:14px">${campo("Hasta el día", `<input type="date" name="repite_hasta" ${min} value="${esc(forma === "semanal" ? (p.fecha_hasta ?? "") : "")}" />`, "Hasta un año.")}</div>
      <p class="nota" data-de-evento style="margin:10px 0 0">¿Es una escuelita o un entrenamiento? Elegí «Una actividad» arriba.</p>
    </div>
    <div data-de-actividad>
      <div class="opciones"><label class="chk"><input type="checkbox" name="otro_horario" value="si" ${p.horarios?.length ? "checked" : ""}/> El horario cambia según el día</label></div>
      <div class="horarios" data-horarios></div>
      <div class="sub-titulo">Recesos <span class="opcional">(opcional)</span></div>
      <p class="nota" style="margin:0">Vacaciones o fechas en que no se hace. Esos días el lugar figura libre.</p>
      <div data-recesos>${(p.recesos ?? []).map(renglonReceso).join("")}</div>
      <button type="button" class="btn btn-sm" data-sumar-receso style="margin-top:12px">Agregar un receso</button>
    </div>
    <div class="sacar hidden" data-sacar>
      <select data-elegir-sacar aria-label="Sacar un día"></select>
      <div class="sacados" data-sacados>${(p.sin_fechas ?? []).map(sacado).join("")}</div>
    </div>
    <div class="hidden" data-en-cada></div>
    <div class="opciones" data-de-evento><label class="chk"><input type="checkbox" name="armado" value="si" data-bool ${p.armado ? "checked" : ""}/> ${textoArmado}</label></div>
    <div class="form-grid tres" data-armado>
      ${campo("Día de armado", `<input type="date" name="armado_fecha" ${min} value="${esc(p.armado_fecha ?? "")}" />`)}
      ${campo("Desde", `<select name="armado_hora_inicio">${opcionesHora(p.armado_hora_inicio)}</select>`)}
      ${campo("Hasta", `<select name="armado_hora_fin">${opcionesHora(p.armado_hora_fin)}</select>`)}
    </div>
  </div>`;
}

const sacado = (f: string) =>
  `<span class="pill neutral" data-sacado>Sin el ${esc(diaCorto(f))}<input type="hidden" name="sin_fechas" value="${esc(f)}" /><button type="button" data-devolver aria-label="Volver a poner el ${esc(diaCorto(f))}">×</button></span>`;

/** Lo elegido, listo para mandar. Los días sueltos van en orden. */
export function leerDondeCuando(form: HTMLFormElement): DondeCuando {
  const fd = new FormData(form);
  const t = (k: string) => String(fd.get(k) ?? "").trim();
  const fija = t("clase") === "actividad";
  const forma = (fija ? "semanal" : t("forma") || "dia") as Forma;
  const armado = !fija && fd.get("armado") === "si";
  const deCada = (sel: string, a: string, b: string) =>
    fija ? [...form.querySelectorAll<HTMLElement>(sel)].map((r) => ({ r, a: r.querySelector<HTMLInputElement>(`[name="${a}"]`)!.value, b: r.querySelector<HTMLInputElement>(`[name="${b}"]`)!.value })) : [];
  const espacios = fd.getAll("espacios").map(String).filter(Boolean);
  let desde = t("fecha_desde");
  let hasta = desde;
  let inicio = t("hora_inicio");
  let fin = t("hora_fin");
  let fechas: FechaSuelta[] = [];
  if (forma === "sueltos") {
    const horas = fd.getAll("suelto_desde").map(String);
    const finales = fd.getAll("suelto_hasta").map(String);
    fechas = [{ fecha: desde, hora_inicio: inicio, hora_fin: fin }, ...fd.getAll("suelto_fecha").map((f, i) => ({ fecha: String(f), hora_inicio: horas[i], hora_fin: finales[i] }))].sort((a, b) =>
      a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0,
    );
    desde = fechas[0].fecha;
    hasta = fechas[fechas.length - 1].fecha;
    inicio = fechas[0].hora_inicio;
    fin = fechas[0].hora_fin;
  } else if (forma === "corridos") hasta = t("fecha_hasta");
  else if (forma === "semanal") hasta = t("repite_hasta");
  const usos: UsoEspacio[] = [];
  if (espacios.length > 1)
    form.querySelectorAll<HTMLElement>("[data-uso]").forEach((r) => {
      const v = (n: string) => r.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${n}"]`)?.value.trim() ?? "";
      const propio = !!r.querySelector<HTMLInputElement>('[name="uso_otro"]')?.checked;
      const u = { espacio: r.dataset.uso!, que: v("uso_que"), hora_inicio: propio ? v("uso_desde") : "", hora_fin: propio ? v("uso_hasta") : "" };
      if (u.que || propio) usos.push(u);
    });
  return {
    clase: fija ? "actividad" : "evento",
    horarios: deCada("[data-horario]", "horario_desde", "horario_hasta").map((x) => ({ dia: x.r.dataset.horario!, hora_inicio: x.a, hora_fin: x.b })),
    recesos: deCada("[data-receso]", "receso_desde", "receso_hasta").map((x) => ({ desde: x.a, hasta: x.b })),
    forma,
    espacios,
    usos,
    fecha_desde: desde,
    fecha_hasta: hasta,
    hora_inicio: inicio,
    hora_fin: fin,
    dias_semana: forma === "semanal" ? fd.getAll("dias_semana").map(String) : [],
    fechas,
    sin_fechas: !fija && (forma === "corridos" || forma === "semanal") ? fd.getAll("sin_fechas").map(String) : [],
    armado,
    armado_fecha: armado ? t("armado_fecha") : "",
    armado_hora_inicio: armado ? t("armado_hora_inicio") : "",
    armado_hora_fin: armado ? t("armado_hora_fin") : "",
  };
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^\d{2}:\d{2}$/;

/** Lo que necesita /api/espacios/disponibilidad, o null si todavía falta algo. */
export function consultaDisponibilidad(d: DondeCuando): Omit<DondeCuando, "forma"> | null {
  const horario = (a: string, b: string) => HORA.test(a) && HORA.test(b) && b > a;
  if (!d.espacios.length || !FECHA.test(d.fecha_desde) || !FECHA.test(d.fecha_hasta) || d.fecha_hasta < d.fecha_desde) return null;
  if (!horario(d.hora_inicio, d.hora_fin)) return null;
  if (d.fechas.some((f, i) => !FECHA.test(f.fecha) || !horario(f.hora_inicio, f.hora_fin) || d.fechas[i - 1]?.fecha === f.fecha)) return null;
  if (d.forma === "semanal" && !d.dias_semana.length) return null;
  if (d.horarios.some((h) => !horario(h.hora_inicio, h.hora_fin))) return null;
  if (d.recesos.some((r) => !FECHA.test(r.desde) || !FECHA.test(r.hasta) || r.hasta < r.desde)) return null;
  if (d.usos.some((u) => (u.hora_inicio || u.hora_fin) && !horario(u.hora_inicio ?? "", u.hora_fin ?? ""))) return null;
  if (d.armado && (!FECHA.test(d.armado_fecha) || !HORA.test(d.armado_hora_inicio) || !HORA.test(d.armado_hora_fin))) return null;
  const { clase, horarios, recesos, espacios, usos, fecha_desde, fecha_hasta, hora_inicio, hora_fin, dias_semana, fechas, sin_fechas, armado, armado_fecha, armado_hora_inicio, armado_hora_fin } = d;
  return { clase, horarios, recesos, espacios, usos: usos.filter((u) => u.hora_inicio), fecha_desde, fecha_hasta, hora_inicio, hora_fin, dias_semana, fechas, sin_fechas, armado, armado_fecha, armado_hora_inicio, armado_hora_fin };
}

/** Le da vida a las dos partes. `alCambiar` se llama con cada cambio. */
export function activarDondeCuando(
  form: HTMLFormElement,
  o: { sedes: LugarSede[]; espacios: LugarEspacio[]; previo?: Previo; alCambiar: () => void },
): void {
  const uno = <T extends HTMLElement>(s: string) => form.querySelector<T>(s)!;
  const entrada = (n: string) => form.elements.namedItem(n) as HTMLInputElement;
  const sede = uno<HTMLSelectElement>('[name="sede"]');
  const lista = uno("[data-lista-espacios]");
  const cuando = uno("[data-cuando]");
  const minimo = cuando.dataset.minimo ?? "";
  const valorDe = (n: string) => String(new FormData(form).get(n) ?? "");
  const esFija = () => valorDe("clase") === "actividad";
  /** Ya acordada: puede venir de antes y no tener fin. */
  const esLibre = () => esFija() && valorDe("destino") === "directa";
  const formaActual = () => (esFija() ? "semanal" : (form.querySelector<HTMLInputElement>('[name="forma"]:checked')?.value ?? "dia")) as Forma;
  const elegidos = () => [...lista.querySelectorAll<HTMLInputElement>('[name="espacios"]:checked')].map((c) => c.value);

  /* ── Dónde ── */
  const obligar = () => {
    // Hace falta al menos uno: mientras no haya, todos figuran como obligatorios.
    const falta = !elegidos().length;
    lista.querySelectorAll<HTMLInputElement>("input").forEach((c) => (c.required = falta));
  };
  const pintarEspacios = (marcados: string[]) => {
    const suyos = o.espacios.filter((e) => e.sede === sede.value);
    if (suyos.length === 1) marcados = [suyos[0].id];
    lista.innerHTML = !sede.value
      ? `<p class="nota" style="margin:0">Elegí primero la sede.</p>`
      : suyos
          .map(
            (e) =>
              `<label class="chk chico"><input type="checkbox" name="espacios" value="${esc(e.id)}" ${marcados.includes(e.id) ? "checked" : ""}/> ${esc(e.nombre)}${
                e.cerrado_hasta ? ` <small>(no disponible hasta el ${esc(fechaCorta(e.cerrado_hasta))})</small>` : ""
              }</label>`,
          )
          .join("");
    obligar();
  };

  /* ── En cada espacio ── */
  const enCada = uno("[data-en-cada]");
  const memoria = new Map<string, UsoEspacio>((o.previo?.usos ?? []).map((u) => [u.espacio, u]));
  const recordar = () => {
    enCada.querySelectorAll<HTMLElement>("[data-uso]").forEach((r) => {
      const v = (n: string) => r.querySelector<HTMLInputElement>(`[name="${n}"]`)!.value;
      const propio = r.querySelector<HTMLInputElement>('[name="uso_otro"]')!.checked;
      memoria.set(r.dataset.uso!, { espacio: r.dataset.uso!, que: v("uso_que"), hora_inicio: propio ? v("uso_desde") : "", hora_fin: propio ? v("uso_hasta") : "" });
    });
  };
  const pintarUsos = () => {
    recordar();
    const ids = elegidos();
    enCada.classList.toggle("hidden", ids.length < 2);
    enCada.innerHTML =
      ids.length < 2
        ? ""
        : `<div class="sub-titulo">En cada espacio</div>${ids
            .map((id) => {
              const e = o.espacios.find((x) => x.id === id);
              const u = memoria.get(id);
              const propio = !!u?.hora_inicio;
              return `<div class="uso" data-uso="${esc(id)}"><div class="uso-cab"><b>${esc(e?.nombre ?? "Espacio")}</b>
                  <label class="chk chico"><input type="checkbox" name="uso_otro" value="si" ${propio ? "checked" : ""}/> Otro horario</label></div>
                <div class="field"><input name="uso_que" maxlength="120" value="${esc(u?.que ?? "")}" placeholder="Qué van a hacer ahí (opcional)" aria-label="Qué van a hacer en ${esc(e?.nombre ?? "ese espacio")}" /></div>
                <div class="form-grid${propio ? "" : " hidden"}" data-uso-horas>
                  ${campo("Desde", `<select name="uso_desde" ${propio ? "required" : ""}>${opcionesHora(u?.hora_inicio)}</select>`)}
                  ${campo("Hasta", `<select name="uso_hasta" ${propio ? "required" : ""}>${opcionesHora(u?.hora_fin)}</select>`)}
                </div></div>`;
            })
            .join("")}`;
  };
  enCada.addEventListener("change", (ev) => {
    const el = ev.target as HTMLInputElement;
    const r = el.closest<HTMLElement>("[data-uso]")!;
    const horas = r.querySelector<HTMLElement>("[data-uso-horas]")!;
    const [a, b] = [...horas.querySelectorAll("select")];
    if (el.name === "uso_otro") {
      horas.classList.toggle("hidden", !el.checked);
      a.required = b.required = el.checked;
      if (el.checked && !a.value) {
        a.value = entrada("hora_inicio").value;
        b.value = entrada("hora_fin").value;
      }
    } else if (el === (a as unknown)) sugerirFin(a, b);
  });

  /* ── Cuándo ── */
  // La hora de fin empieza sugerida dos horas después de la de inicio.
  const sugerirFin = (ini: HTMLSelectElement, fin: HTMLSelectElement) => {
    if (!ini.value || (fin.value && fin.value > ini.value)) return;
    const l = [...fin.options].map((x) => x.value).filter((v) => v > ini.value);
    fin.value = l[Math.min(3, l.length - 1)] ?? "";
  };
  for (const [a, b] of [["hora_inicio", "hora_fin"], ["armado_hora_inicio", "armado_hora_fin"]])
    entrada(a).addEventListener("change", () => sugerirFin(entrada(a) as unknown as HTMLSelectElement, entrada(b) as unknown as HTMLSelectElement));

  const marcarDia = () => {
    // El día de la primera fecha viene marcado.
    const f = entrada("fecha_desde").value;
    if (esFija() || formaActual() !== "semanal" || !f) return;
    const d = ["dom", "lun", "mar", "mie", "jue", "vie", "sab"][new Date(f + "T12:00:00Z").getUTCDay()];
    form.querySelector<HTMLInputElement>(`[name="dias_semana"][value="${d}"]`)!.checked = true;
  };
  const sueltos = uno("[data-sueltos]");
  const sumarSuelto = () => {
    sueltos.insertAdjacentHTML("beforeend", renglonFecha({ hora_inicio: entrada("hora_inicio").value, hora_fin: entrada("hora_fin").value }, minimo));
  };
  /* ── De una actividad: el horario de cada día y los recesos ── */
  const horarios = uno("[data-horarios]");
  const recesos = uno("[data-recesos]");
  const deCadaDia = new Map<string, HorarioDia>((o.previo?.horarios ?? []).map((h) => [h.dia, h]));
  const pintarHorarios = () => {
    horarios.querySelectorAll<HTMLElement>("[data-horario]").forEach((r) => {
      const [a, b] = r.querySelectorAll("select");
      deCadaDia.set(r.dataset.horario!, { dia: r.dataset.horario!, hora_inicio: a.value, hora_fin: b.value });
    });
    const dias = esFija() && entrada("otro_horario").checked ? leerDondeCuando(form).dias_semana : [];
    // Cada día arranca con el horario general, para tocar solo el que cambia.
    horarios.innerHTML = dias
      .map((d) => {
        const h = deCadaDia.get(d);
        const nombre = DIA_ENTERO[d] ?? d;
        return `<div class="field horario-dia" data-horario="${esc(d)}"><span>${esc(nombre)}</span>
          <select name="horario_desde" required aria-label="${esc(nombre)}, desde">${opcionesHora(h?.hora_inicio || entrada("hora_inicio").value)}</select>
          <select name="horario_hasta" required aria-label="${esc(nombre)}, hasta">${opcionesHora(h?.hora_fin || entrada("hora_fin").value)}</select></div>`;
      })
      .join("");
  };

  const sacar = uno("[data-sacar]");
  const sacados = uno("[data-sacados]");
  const selSacar = uno<HTMLSelectElement>("[data-elegir-sacar]");
  const pintarSacar = () => {
    const d = leerDondeCuando(form);
    const f = formaActual();
    if (esFija()) return sacar.classList.add("hidden");
    const listo = (f === "corridos" || f === "semanal") && FECHA.test(d.fecha_desde) && FECHA.test(d.fecha_hasta) && d.fecha_hasta > d.fecha_desde && (f === "corridos" || d.dias_semana.length > 0);
    const tocan = listo ? diasDe({ ...d, sin_fechas: [] }) : [];
    // Lo sacado que ya no toca (cambió el rango o los días) se olvida.
    if (listo)
      sacados.querySelectorAll<HTMLElement>("[data-sacado]").forEach((x) => {
        if (!tocan.includes(x.querySelector("input")!.value)) x.remove();
      });
    const fuera = [...sacados.querySelectorAll("input")].map((x) => x.value);
    const quedan = tocan.filter((x) => !fuera.includes(x));
    sacar.classList.toggle("hidden", tocan.length < 3 && !fuera.length);
    selSacar.innerHTML = `<option value="">Sacar un día…</option>${quedan.map((x) => `<option value="${x}">${esc(diaCorto(x))}</option>`).join("")}`;
    selSacar.disabled = quedan.length < 2;
  };
  selSacar.addEventListener("change", (ev) => {
    ev.stopPropagation();
    if (!selSacar.value) return;
    sacados.insertAdjacentHTML("beforeend", sacado(selSacar.value));
    refrescar();
  });

  const pintarForma = () => {
    const f = formaActual();
    // Lo que no se ve queda apagado: así tampoco traba el envío.
    cuando.querySelectorAll<HTMLElement>("[data-forma]").forEach((z) => {
      z.classList.toggle("hidden", z.dataset.forma !== f);
      z.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input, select").forEach((i) => (i.disabled = z.dataset.forma !== f));
    });
    const fija = esFija();
    const libre = esLibre();
    for (const [sel, si] of [["[data-de-evento]", !fija], ["[data-de-actividad]", fija]] as const)
      cuando.querySelectorAll<HTMLElement>(sel).forEach((z) => {
        z.classList.toggle("hidden", !si);
        z.querySelectorAll<HTMLInputElement>("input, select").forEach((i) => (i.disabled = !si));
      });
    const rotulo = (n: string, texto: string, ayuda?: string) => {
      const c = entrada(n).closest(".field")!;
      c.querySelector("span")!.textContent = texto;
      if (ayuda) c.querySelector("small")!.textContent = ayuda;
    };
    rotulo("fecha_desde", fija ? "Empieza el" : f === "corridos" || f === "semanal" ? "Primer día" : "Día");
    rotulo("repite_hasta", fija ? "Termina el" : "Hasta el día", libre ? "Vacío: sin fecha de fin." : "Hasta un año.");
    entrada("fecha_desde").required = !libre;
    entrada("fecha_desde").min = libre ? "" : minimo;
    entrada("fecha_hasta").required = f === "corridos";
    entrada("repite_hasta").required = f === "semanal" && !libre;
    if (f === "sueltos" && !sueltos.children.length) sumarSuelto();
    if (f !== "sueltos") sueltos.innerHTML = "";
    marcarDia();
  };
  const pintarArmado = () => {
    const si = !esFija() && entrada("armado").checked;
    const z = uno("[data-armado]");
    z.classList.toggle("hidden", !si);
    z.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input, select").forEach((i) => {
      i.required = si;
      i.disabled = !si;
    });
  };
  const limites = () => {
    const f = entrada("fecha_desde").value;
    entrada("fecha_hasta").min = entrada("repite_hasta").min = f || (esLibre() ? "" : minimo);
    // El primer día de verdad (en los sueltos, puede no ser el primero que se escribió).
    const primero = leerDondeCuando(form).fecha_desde;
    if (primero) entrada("armado_fecha").max = primero;
    // Mientras no lo marquen, el día de armado sugerido acompaña al primero.
    if (primero && (!entrada("armado").checked || !entrada("armado_fecha").value)) entrada("armado_fecha").value = primero;
  };
  function refrescar() {
    pintarSacar();
    o.alCambiar();
  }

  form.addEventListener("change", (ev) => {
    const el = ev.target as HTMLInputElement;
    if (el.name === "sede") {
      pintarEspacios([]);
      pintarUsos();
    } else if (el.name === "espacios") {
      obligar();
      pintarUsos();
    } else if (el.name === "clase" || el.name === "destino") {
      pintarForma();
      pintarArmado();
      pintarHorarios();
      limites();
      refrescar();
    } else if (el.name === "dias_semana" || el.name === "otro_horario") pintarHorarios();
    else if (el.name === "horario_desde") {
      const [a, b] = [...el.closest("[data-horario]")!.querySelectorAll("select")];
      sugerirFin(a, b);
    } else if (el.name === "receso_desde") {
      const b = el.closest("[data-receso]")!.querySelector<HTMLInputElement>('[name="receso_hasta"]')!;
      b.min = el.value;
      if (!b.value || b.value < el.value) b.value = el.value;
    } else if (el.name === "forma") pintarForma();
    else if (el.name === "armado") pintarArmado();
    else if (el.name === "fecha_desde") marcarDia();
    else if (el.name === "hora_inicio" || el.name === "hora_fin") {
      // Los días sueltos que todavía no tienen horario toman el del primero.
      for (const [de, a] of [["hora_inicio", "suelto_desde"], ["hora_fin", "suelto_hasta"]])
        sueltos.querySelectorAll<HTMLSelectElement>(`[name="${a}"]`).forEach((s) => (s.value ||= entrada(de).value));
    } else if (el.name === "suelto_desde") {
      const [a, b] = [...el.closest("[data-suelto]")!.querySelectorAll("select")];
      sugerirFin(a, b);
    }
    if (el.closest("[data-donde], [data-cuando]")) {
      limites();
      refrescar();
    }
  });
  cuando.addEventListener("click", (ev) => {
    const b = (ev.target as HTMLElement).closest("button");
    if (!b) return;
    if (b.dataset.sumarSuelto !== undefined) {
      sumarSuelto();
      sueltos.lastElementChild!.querySelector("input")!.focus();
    } else if (b.dataset.sumarReceso !== undefined) {
      recesos.insertAdjacentHTML("beforeend", renglonReceso({}));
      recesos.lastElementChild!.querySelector("input")!.focus();
    } else if (b.dataset.quitarReceso !== undefined) b.closest("[data-receso]")!.remove();
    else if (b.dataset.quitarSuelto !== undefined) b.closest("[data-suelto]")!.remove();
    else if (b.dataset.devolver !== undefined) b.closest("[data-sacado]")!.remove();
    else return;
    limites();
    refrescar();
  });

  if (o.sedes.length === 1) sede.value = o.sedes[0].id;
  pintarEspacios(o.previo?.espacios?.length ? o.previo.espacios : o.previo?.espacio ? [o.previo.espacio] : []);
  pintarUsos();
  pintarForma();
  pintarArmado();
  pintarHorarios();
  pintarSacar();
}
