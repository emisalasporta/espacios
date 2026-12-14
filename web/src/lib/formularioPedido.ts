/**
 * El formulario de pedido. Lo usan dos pantallas:
 *   /pedir/          el público (instituciones), sin sesión
 *   /pedidos/nuevo/  el equipo, cuando el pedido llega por otro lado
 *                    (una llamada, una nota, un pedido de una autoridad)
 *
 * El servidor vuelve a validar todo: acá solo se ayuda a llenarlo bien y se
 * avisa en el momento si el horario está libre.
 */
import { pb, type Disponibilidad, type Institucion } from "./pocketbase";
import { casillas, nombreDe, opciones, CARACTERISTICAS, NECESIDADES, TIPOS_EVENTO, TIPOS_INSTITUCION, TIPOS_ESPACIO } from "./catalogos";
import { esc, mensajeDeError } from "./ui";

export type SedePublica = { id: string; nombre: string; direccion?: string };
export type EspacioPublico = {
  id: string;
  nombre: string;
  sede: string;
  tipo: string;
  capacidad?: number;
  caracteristicas: string[];
};
export type DatosFormulario = {
  hoy: string;
  dias_anticipacion: number;
  sedes: SedePublica[];
  espacios: EspacioPublico[];
  instituciones?: Institucion[];
};
export type Modo = "publico" | "equipo";

/** Arma el cuerpo que espera POST /api/espacios/pedidos a partir del formulario. */
export function cuerpoDelFormulario(form: HTMLFormElement): Record<string, unknown> {
  const fd = new FormData(form);
  const t = (k: string) => String(fd.get(k) ?? "").trim();
  const variosDias = fd.get("varios_dias") === "si";
  const armado = fd.get("armado") === "si";
  const cuerpo: Record<string, unknown> = {
    institucion_nombre: t("institucion_nombre"),
    institucion_tipo: t("institucion_tipo"),
    solicitante_nombre: t("solicitante_nombre"),
    solicitante_telefono: t("solicitante_telefono"),
    solicitante_email: t("solicitante_email"),
    solicitante_cargo: t("solicitante_cargo"),
    titulo: t("titulo"),
    tipo_evento: t("tipo_evento"),
    descripcion: t("descripcion"),
    espacio: t("espacio"),
    fecha_desde: t("fecha_desde"),
    fecha_hasta: variosDias ? t("fecha_hasta") : t("fecha_desde"),
    hora_inicio: t("hora_inicio"),
    hora_fin: t("hora_fin"),
    armado,
    armado_fecha: armado ? t("armado_fecha") : "",
    armado_hora_inicio: armado ? t("armado_hora_inicio") : "",
    armado_hora_fin: armado ? t("armado_hora_fin") : "",
    asistentes: t("asistentes") === "" ? "" : Number(t("asistentes")),
    cobra_entrada: fd.get("cobra_entrada") === "si",
    necesidades: fd.getAll("necesidades").map(String),
    necesidades_detalle: t("necesidades_detalle"),
    sitio_web: t("sitio_web"),
  };
  if (t("institucion")) cuerpo.institucion = t("institucion");
  if (t("pedido_por")) cuerpo.pedido_por = t("pedido_por");
  return cuerpo;
}

/** Lo que necesita /api/espacios/disponibilidad, o null si todavía falta algo. */
export function consultaDisponibilidad(c: Record<string, unknown>): Record<string, unknown> | null {
  const fecha = /^\d{4}-\d{2}-\d{2}$/;
  const hora = /^\d{2}:\d{2}$/;
  if (!c.espacio || !fecha.test(String(c.fecha_desde)) || !fecha.test(String(c.fecha_hasta))) return null;
  if (!hora.test(String(c.hora_inicio)) || !hora.test(String(c.hora_fin))) return null;
  if (String(c.hora_fin) <= String(c.hora_inicio)) return null;
  if (c.armado && (!fecha.test(String(c.armado_fecha)) || !hora.test(String(c.armado_hora_inicio)) || !hora.test(String(c.armado_hora_fin))))
    return null;
  return {
    espacio: c.espacio,
    fecha_desde: c.fecha_desde,
    fecha_hasta: c.fecha_hasta,
    hora_inicio: c.hora_inicio,
    hora_fin: c.hora_fin,
    armado: c.armado,
    armado_fecha: c.armado_fecha,
    armado_hora_inicio: c.armado_hora_inicio,
    armado_hora_fin: c.armado_hora_fin,
  };
}

/** Caja con el resultado de la consulta de disponibilidad. */
export function cajaDisponibilidad(d: Disponibilidad, modo: Modo): string {
  const tono = d.estado === "libre" ? "good" : d.estado === "condicionada" ? "warn" : "bad";
  const titulo =
    d.estado === "libre" ? "Figura libre" : d.estado === "condicionada" ? "Hay otras cosas en ese horario" : "Fecha reservada por la Secretaría";
  let html = `<div class="disp ${tono}"><b>${titulo}</b><p>${esc(d.mensaje)}</p>`;
  if (!d.anticipacion_ok && d.dias_faltan >= 0) {
    html += `<p class="disp-nota">Faltan ${d.dias_faltan} días y se pide con ${d.dias_anticipacion} de anticipación. ${
      modo === "publico" ? "Podés mandarlo igual, pero puede que no lleguemos a evaluarlo." : "Se puede cargar igual."
    }</p>`;
  }
  if (modo === "equipo" && d.conflictos?.length) {
    html += `<ul class="disp-lista">${d.conflictos
      .slice(0, 12)
      .map((c) => {
        const que = c.tipo === "actividad" ? "Actividad" : c.tipo === "bloqueo" ? "Bloqueo" : `Pedido N° ${c.extra?.numero ?? ""}`;
        const quien = c.extra?.responsable_nombre || c.extra?.institucion || "";
        return `<li><b>${esc(que)}:</b> ${esc(c.titulo)} · ${esc(c.fecha.slice(8, 10))}/${esc(c.fecha.slice(5, 7))} ${esc(c.desde)}–${esc(
          c.hasta,
        )}${quien ? ` · ${esc(quien)}` : ""}${c.estado && c.tipo === "pedido" ? ` (${esc(c.estado)})` : ""}</li>`;
      })
      .join("")}</ul>`;
  }
  return html + `</div>`;
}

function campo(etiqueta: string, control: string, ayuda = "", ancho = ""): string {
  return `<label class="field${ancho ? " " + ancho : ""}"><span>${etiqueta}</span>${control}${ayuda ? `<small>${ayuda}</small>` : ""}</label>`;
}

/** El HTML del formulario completo. */
export function htmlFormulario(datos: DatosFormulario, modo: Modo): string {
  const sedes = datos.sedes.map((s) => `<option value="${esc(s.id)}">${esc(s.nombre)}</option>`).join("");
  const unaSede = datos.sedes.length === 1;
  const minimo = datos.hoy;

  const institucion =
    modo === "equipo"
      ? `
      ${campo(
        "Institución",
        `<input name="institucion_nombre" list="listaInstituciones" required minlength="2" maxlength="150" autocomplete="off" placeholder="Escribí y elegí de la lista, o una nueva" />
         <datalist id="listaInstituciones">${(datos.instituciones ?? []).map((i) => `<option value="${esc(i.nombre)}"></option>`).join("")}</datalist>
         <input type="hidden" name="institucion" />`,
        "Si ya existe, se usa la misma (no se duplica).",
        "ancho",
      )}
      ${campo("Tipo de institución", `<select name="institucion_tipo" required>${opciones(TIPOS_INSTITUCION, "", "Elegí…")}</select>`)}
      ${campo("¿Quién lo pidió?", `<input name="pedido_por" maxlength="120" placeholder="Ej.: el secretario, por nota, por teléfono" />`, "Opcional. Queda anotado.")}`
      : `
      ${campo("Institución", `<input name="institucion_nombre" required minlength="2" maxlength="150" autocomplete="organization" />`, "Si es un pedido particular, poné tu nombre.", "ancho")}
      ${campo("Tipo", `<select name="institucion_tipo" required>${opciones(TIPOS_INSTITUCION, "", "Elegí…")}</select>`)}`;

  return `
  <fieldset class="bloque">
    <legend><span class="num">1</span> Qué espacio</legend>
    <div class="form-grid">
      ${campo("Sede", `<select name="sede" ${unaSede ? "disabled" : ""} required>${unaSede ? "" : '<option value="">Elegí…</option>'}${sedes}</select>`)}
      ${campo("Espacio", `<select name="espacio" required><option value="">Elegí primero la sede…</option></select>`)}
    </div>
    <div class="espacio-info hidden" data-espacio-info></div>
  </fieldset>

  <fieldset class="bloque">
    <legend><span class="num">2</span> Cuándo</legend>
    <div class="form-grid">
      ${campo("Día", `<input type="date" name="fecha_desde" required min="${esc(minimo)}" />`)}
      ${campo("Desde", `<input type="time" name="hora_inicio" required step="900" />`)}
      ${campo("Hasta", `<input type="time" name="hora_fin" required step="900" />`)}
    </div>
    <label class="chk"><input type="checkbox" name="varios_dias" value="si" /> Dura más de un día (mismo horario cada día)</label>
    <div class="form-grid hidden" data-varios-dias>
      ${campo("Último día", `<input type="date" name="fecha_hasta" min="${esc(minimo)}" />`)}
    </div>
    <label class="chk"><input type="checkbox" name="armado" value="si" /> Necesitamos entrar antes a armar</label>
    <div class="form-grid hidden" data-armado>
      ${campo("Día de armado", `<input type="date" name="armado_fecha" min="${esc(minimo)}" />`)}
      ${campo("Desde", `<input type="time" name="armado_hora_inicio" step="900" />`)}
      ${campo("Hasta", `<input type="time" name="armado_hora_fin" step="900" />`)}
    </div>
    <div data-disponibilidad aria-live="polite"></div>
  </fieldset>

  <fieldset class="bloque">
    <legend><span class="num">3</span> El evento</legend>
    <div class="form-grid">
      ${campo("Nombre del evento", `<input name="titulo" required minlength="2" maxlength="150" />`, "", "ancho")}
      ${campo("Tipo", `<select name="tipo_evento" required>${opciones(TIPOS_EVENTO, "", "Elegí…")}</select>`)}
      ${campo("Personas que esperan", `<input type="number" name="asistentes" required min="1" max="100000" step="1" inputmode="numeric" />`, "Aproximado.")}
      ${campo("Contanos un poco más", `<textarea name="descripcion" maxlength="600" rows="3"></textarea>`, "Opcional.", "ancho")}
    </div>
    <label class="chk"><input type="checkbox" name="cobra_entrada" value="si" /> Se cobra entrada o inscripción</label>
    <div class="sub-titulo">¿Qué van a necesitar?</div>
    <div class="checklist">${casillas("necesidades", NECESIDADES)}</div>
    ${campo("Detalle de lo que necesitan", `<input name="necesidades_detalle" maxlength="500" placeholder="Ej.: 80 sillas, 2 mesas largas" />`, "", "ancho")}
  </fieldset>

  <fieldset class="bloque">
    <legend><span class="num">4</span> ${modo === "equipo" ? "Quién lo pide" : "Quiénes son"}</legend>
    <div class="form-grid">
      ${institucion}
      ${campo("Nombre de contacto", `<input name="solicitante_nombre" required minlength="2" maxlength="120" autocomplete="name" />`)}
      ${campo("Cargo", `<input name="solicitante_cargo" maxlength="120" />`, "Opcional.")}
      ${campo("Teléfono (WhatsApp)", `<input type="tel" name="solicitante_telefono" required maxlength="40" autocomplete="tel" placeholder="Con código de área" />`)}
      ${campo("Correo", `<input type="email" name="solicitante_email" maxlength="150" autocomplete="email" />`, "Opcional.")}
    </div>
    ${modo === "publico" ? `<div class="trampa" aria-hidden="true"><label>No completar <input name="sitio_web" tabindex="-1" autocomplete="off" /></label></div>` : ""}
  </fieldset>`;
}

/**
 * Le da vida al formulario: sede → espacios, mostrar/ocultar partes y la
 * consulta de disponibilidad en el momento.
 */
export function activarFormulario(form: HTMLFormElement, datos: DatosFormulario, modo: Modo): void {
  const sede = form.elements.namedItem("sede") as HTMLSelectElement;
  const espacio = form.elements.namedItem("espacio") as HTMLSelectElement;
  const info = form.querySelector<HTMLElement>("[data-espacio-info]")!;
  const caja = form.querySelector<HTMLElement>("[data-disponibilidad]")!;

  const llenarEspacios = () => {
    const lista = datos.espacios.filter((e) => e.sede === sede.value);
    espacio.innerHTML = sede.value
      ? `<option value="">Elegí…</option>` + lista.map((e) => `<option value="${esc(e.id)}">${esc(e.nombre)}</option>`).join("")
      : `<option value="">Elegí primero la sede…</option>`;
    if (lista.length === 1) espacio.value = lista[0].id;
    mostrarInfo();
  };
  const mostrarInfo = () => {
    const e = datos.espacios.find((x) => x.id === espacio.value);
    if (!e) {
      info.classList.add("hidden");
      info.innerHTML = "";
      return;
    }
    const s = datos.sedes.find((x) => x.id === e.sede);
    const partes = [
      nombreDe(TIPOS_ESPACIO, e.tipo),
      e.capacidad ? `hasta ${e.capacidad} personas` : "",
      s?.direccion ?? "",
    ].filter(Boolean);
    info.innerHTML = `<div class="ei-linea">${esc(partes.join(" · "))}</div>${
      e.caracteristicas?.length
        ? `<div class="ei-chips">${e.caracteristicas.map((c) => `<span class="pill neutral">${esc(nombreDe(CARACTERISTICAS, c))}</span>`).join("")}</div>`
        : ""
    }`;
    info.classList.remove("hidden");
  };

  sede.addEventListener("change", () => {
    llenarEspacios();
    consultar();
  });
  espacio.addEventListener("change", () => {
    mostrarInfo();
    consultar();
  });
  if (datos.sedes.length === 1) {
    sede.value = datos.sedes[0].id;
    llenarEspacios();
  }

  const alternar = (casilla: string, selector: string) => {
    const c = form.elements.namedItem(casilla) as HTMLInputElement;
    const zona = form.querySelector<HTMLElement>(selector)!;
    const aplicar = () => {
      zona.classList.toggle("hidden", !c.checked);
      zona.querySelectorAll<HTMLInputElement>("input").forEach((i) => (i.required = c.checked));
    };
    c.addEventListener("change", () => {
      aplicar();
      consultar();
    });
    aplicar();
  };
  alternar("varios_dias", "[data-varios-dias]");
  alternar("armado", "[data-armado]");

  // El último día y el armado no pueden quedar antes / después del primero.
  const desde = form.elements.namedItem("fecha_desde") as HTMLInputElement;
  desde.addEventListener("change", () => {
    const hasta = form.elements.namedItem("fecha_hasta") as HTMLInputElement;
    hasta.min = desde.value || datos.hoy;
    const arm = form.elements.namedItem("armado_fecha") as HTMLInputElement;
    if (desde.value) arm.max = desde.value;
    if (!arm.value && desde.value) arm.value = desde.value;
  });

  // En el equipo: si el nombre coincide con una institución cargada, se usa esa.
  if (modo === "equipo") {
    const nombre = form.elements.namedItem("institucion_nombre") as HTMLInputElement;
    const id = form.elements.namedItem("institucion") as HTMLInputElement;
    const tipo = form.elements.namedItem("institucion_tipo") as HTMLSelectElement;
    nombre.addEventListener("input", () => {
      const clave = normalizar(nombre.value);
      const hallada = (datos.instituciones ?? []).find((i) => normalizar(i.nombre) === clave);
      id.value = hallada?.id ?? "";
      if (hallada?.tipo) tipo.value = hallada.tipo;
      tipo.required = !hallada;
    });
  }

  let reloj = 0;
  let ultima = "";
  function consultar() {
    window.clearTimeout(reloj);
    reloj = window.setTimeout(async () => {
      const q = consultaDisponibilidad(cuerpoDelFormulario(form));
      if (!q) {
        caja.innerHTML = "";
        ultima = "";
        return;
      }
      const clave = JSON.stringify(q);
      if (clave === ultima) return;
      ultima = clave;
      caja.innerHTML = `<div class="disp neutral"><p>Fijándonos si está libre…</p></div>`;
      try {
        const d = await pb.send<Disponibilidad>("/api/espacios/disponibilidad", { method: "POST", body: q });
        if (clave === ultima) caja.innerHTML = cajaDisponibilidad(d, modo);
      } catch (e) {
        if (clave === ultima) caja.innerHTML = `<div class="disp bad"><p>${esc(mensajeDeError(e))}</p></div>`;
      }
    }, 350);
  }
  form.addEventListener("change", (e) => {
    const n = (e.target as HTMLInputElement)?.name;
    if (["fecha_desde", "fecha_hasta", "hora_inicio", "hora_fin", "armado_fecha", "armado_hora_inicio", "armado_hora_fin"].includes(n))
      consultar();
  });
}

export function normalizar(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
