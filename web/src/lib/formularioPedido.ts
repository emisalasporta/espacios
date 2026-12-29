/**
 * El formulario de pedido. Lo usan dos pantallas:
 *   /pedir/          el público (instituciones), sin sesión
 *   /pedidos/nuevo/  el equipo, cuando el pedido llega por otro lado
 *                    (una llamada, una nota, un pedido de una autoridad)
 *
 * El servidor vuelve a validar todo: acá solo se ayuda a llenarlo bien y se
 * avisa en el momento si el horario está libre.
 */
import { pb, type Disponibilidad, type Institucion, type OpcionNecesidad } from "./pocketbase";
import {
  casillas, catalogoNecesidades, codigoCorto, nombreDe, ofrecidas, opciones, CARACTERISTICAS, TIPOS_ESPACIO,
} from "./catalogos";
import { activarDondeCuando, consultaDisponibilidad, htmlCuando, htmlDonde, leerDondeCuando } from "./dondeCuando";
import { diaCorto, enLista } from "./mensajes";
import { esc, mensajeDeError } from "./ui";

export type SedePublica = { id: string; nombre: string; direccion?: string };
export type EspacioPublico = {
  id: string;
  nombre: string;
  sede: string;
  tipo: string;
  capacidad?: number;
  caracteristicas: string[];
  /** Si hoy está cerrado, hasta qué día. */
  cerrado_hasta?: string;
};
export type DatosFormulario = {
  hoy: string;
  dias_anticipacion: number;
  sedes: SedePublica[];
  espacios: EspacioPublico[];
  necesidades: OpcionNecesidad[];
  condiciones?: string;
  instituciones?: Institucion[];
};
export type Modo = "publico" | "equipo";

/** Arma el cuerpo que espera POST /api/espacios/pedidos a partir del formulario. */
export function cuerpoDelFormulario(form: HTMLFormElement): Record<string, unknown> {
  const fd = new FormData(form);
  const t = (k: string) => String(fd.get(k) ?? "").trim();
  const lugar = leerDondeCuando(form);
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
    ...lugar,
    se_repite: lugar.forma === "semanal",
    asistentes: t("asistentes") === "" ? "" : Number(t("asistentes")),
    cobra_entrada: fd.get("cobra_entrada") === "si",
    valor_entrada: fd.get("cobra_entrada") === "si" && t("valor_entrada") !== "" ? Number(t("valor_entrada")) : "",
    riesgo: fd.get("riesgo") === "si",
    requisitos_previos: t("requisitos_previos"),
    acepta_condiciones: fd.get("acepta_condiciones") === "si",
    necesidades: fd.getAll("necesidades").map(String),
    necesidades_detalle: t("necesidades_detalle"),
    sitio_web: t("sitio_web"),
  };
  if (t("institucion")) cuerpo.institucion = t("institucion");
  if (t("pedido_por")) cuerpo.pedido_por = t("pedido_por");
  if (t("recibido_el")) cuerpo.recibido_el = t("recibido_el");
  return cuerpo;
}

/** Caja con el resultado de la consulta de disponibilidad. */
export function cajaDisponibilidad(d: Disponibilidad, modo: Modo): string {
  const tono = d.estado === "libre" ? "good" : d.estado === "condicionada" ? "warn" : "bad";
  const titulo =
    d.estado === "libre" ? "Figura libre" : d.estado === "condicionada" ? "Ese horario ya tiene algo" : "Fecha reservada por la Secretaría";
  const mensaje =
    modo === "equipo" && d.estado === "condicionada" ? "En ese horario ya hay actividades u otros eventos. Se puede cargar igual." : d.mensaje;
  let html = `<div class="disp ${tono}"><b>${titulo}</b><p>${esc(mensaje)}</p>`;
  if (d.cuales?.length) {
    // Cuál se pisa y qué días: el resto está libre.
    html += `<ul class="disp-lista">${d.cuales
      .map((c) => `<li><b>${esc(c.nombre)}:</b> ${esc(enLista([...c.fechas.slice(0, 6).map(diaCorto), ...(c.fechas.length > 6 ? [`${c.fechas.length - 6} días más`] : [])]))}</li>`)
      .join("")}</ul>`;
  }
  if (!d.anticipacion_ok && d.dias_faltan >= 0) {
    html += `<p class="disp-nota">Faltan ${d.dias_faltan} días y se pide con ${d.dias_anticipacion} de anticipación. ${
      modo === "publico" ? "Podés mandarlo igual, pero puede que no lleguemos a evaluarlo." : "Se puede cargar igual."
    }</p>`;
  }
  if (modo === "equipo" && d.conflictos?.length) {
    html += `<ul class="disp-lista">${d.conflictos
      .slice(0, 12)
      .map((c) => {
        const que = c.tipo === "actividad" ? "Actividad" : c.tipo === "bloqueo" ? "Bloqueo" : `Evento ${codigoCorto(c.extra?.numero)}`;
        const quien = c.extra?.responsable_nombre || c.extra?.institucion || "";
        const donde = d.cuales && new Set(d.cuales.map((x) => x.espacio)).size > 1 ? d.cuales.find((x) => x.espacio === c.espacio)?.nombre : "";
        return `<li><b>${esc(que)}:</b> ${esc(c.titulo)}${donde ? ` · ${esc(donde)}` : ""} · ${esc(c.fecha.slice(8, 10))}/${esc(c.fecha.slice(5, 7))} ${esc(c.desde)}–${esc(
          c.hasta,
        )}${quien ? ` · ${esc(quien)}` : ""}</li>`;
      })
      .join("")}</ul>`;
  }
  return html + `</div>`;
}

function campo(etiqueta: string, control: string, ayuda = "", ancho = ""): string {
  if (ayuda.startsWith("Opcional.")) {
    etiqueta += ` <span class="opcional">(opcional)</span>`;
    ayuda = ayuda.slice(9).trim();
  }
  return `<label class="field${ancho ? " " + ancho : ""}"><span>${etiqueta}</span>${control}${ayuda ? `<small>${ayuda}</small>` : ""}</label>`;
}

/** El HTML del formulario completo. */
export function htmlFormulario(datos: DatosFormulario, modo: Modo): string {
  const equipo = modo === "equipo";

  const institucion = equipo
    ? `
      ${campo(
        "Institución",
        `<input name="institucion_nombre" list="listaInstituciones" required minlength="2" maxlength="150" autocomplete="off" placeholder="Elegí de la lista o escribí una nueva" />
         <datalist id="listaInstituciones">${(datos.instituciones ?? []).map((i) => `<option value="${esc(i.nombre)}"></option>`).join("")}</datalist>
         <input type="hidden" name="institucion" />`,
      )}
      ${campo("Tipo", `<select name="institucion_tipo" required>${opciones(ofrecidas("tipo_institucion"), "", "Elegí…")}</select>`)}`
    : `
      ${campo("Institución", `<input name="institucion_nombre" required minlength="2" maxlength="150" autocomplete="organization" />`, "Si es a título personal, poné tu nombre.")}
      ${campo("Tipo", `<select name="institucion_tipo" required>${opciones(ofrecidas("tipo_institucion"), "", "Elegí…")}</select>`)}`;

  return `
  <fieldset class="bloque">
    <legend><span class="num">1</span> Dónde</legend>
    ${htmlDonde(datos.sedes)}
    <div class="espacio-info hidden" data-espacio-info></div>
  </fieldset>

  <fieldset class="bloque">
    <legend><span class="num">2</span> Cuándo</legend>
    ${htmlCuando({}, datos.hoy, "Necesitamos entrar antes a armar")}
    <div data-disponibilidad aria-live="polite"></div>
  </fieldset>

  <fieldset class="bloque">
    <legend><span class="num">3</span> Qué van a hacer</legend>
    <div class="form-grid">
      ${campo("Nombre del evento", `<input name="titulo" required minlength="2" maxlength="150" />`, "", "ancho")}
      ${campo("Tipo de actividad", `<select name="tipo_evento" required>${opciones(ofrecidas("tipo_evento"), "", "Elegí…")}</select>`)}
      ${campo("Cuántas personas esperan", `<input type="number" name="asistentes" required min="1" max="100000" step="1" inputmode="numeric" />`)}
      ${campo("Contanos un poco más", `<textarea name="descripcion" maxlength="600" rows="2"></textarea>`, "Opcional.", "ancho")}
    </div>
    <div class="disp warn hidden" data-capacidad role="status"></div>
    <div class="opciones">
      <label class="chk"><input type="checkbox" name="cobra_entrada" value="si" /> Se cobra entrada o inscripción</label>
      <label class="chk"><input type="checkbox" name="riesgo" value="si" /> Hay actividades de riesgo</label>
    </div>
    <div class="form-grid hidden" data-entrada>
      ${campo("Valor de la entrada ($)", `<input type="number" name="valor_entrada" min="0" step="1" inputmode="numeric" />`)}
    </div>
    <p class="nota hidden" data-riesgo>Acrobacia aérea, trabajo en altura, vehículos y similares. Necesitan un seguro propio, además del de espectadores.</p>
    <div class="sub-titulo">Qué necesitan</div>
    <div class="checklist">${casillas("necesidades", catalogoNecesidades(datos.necesidades))}</div>
    <div class="form-grid" style="margin-top:14px">
      ${campo("Cantidades y detalles", `<input name="necesidades_detalle" maxlength="500" placeholder="Ej.: 80 sillas y 2 mesas largas" />`, "Opcional.")}
      ${campo("Algo que tenga que estar listo antes", `<input name="requisitos_previos" maxlength="500" placeholder="Ej.: probar el sonido el día anterior" />`, "Opcional.")}
    </div>
  </fieldset>

  <fieldset class="bloque">
    <legend><span class="num">4</span> ${equipo ? "Quién lo pide" : "Quiénes son"}</legend>
    <div class="form-grid">
      ${institucion}
      ${campo("Responsable", `<input name="solicitante_nombre" required minlength="2" maxlength="120" autocomplete="name" />`)}
      ${campo("Cargo", `<input name="solicitante_cargo" maxlength="120" />`, "Opcional.")}
      ${campo("Teléfono", `<input type="tel" name="solicitante_telefono" required maxlength="40" autocomplete="tel" placeholder="Con código de área" />`)}
      ${campo("Correo", `<input type="email" name="solicitante_email" ${equipo ? "" : "required"} maxlength="150" autocomplete="email" />`, equipo ? "Pedíselo: ahí le llegan los avisos." : "Ahí te contamos cómo va el pedido.")}
      ${equipo ? campo("Cuándo llegó la nota", `<input type="date" name="recibido_el" value="${esc(datos.hoy)}" max="${esc(datos.hoy)}" />`, "De ahí corren los plazos.") : ""}
      ${equipo ? campo("Cómo llegó", `<input name="pedido_por" maxlength="120" placeholder="Ej.: nota en mesa de entrada, lo pidió el secretario" />`, "Opcional. Queda anotado.") : ""}
      ${equipo ? campo("Nota en papel", `<input type="file" name="nota" accept="application/pdf,image/jpeg,image/png,image/webp" multiple />`, "Una foto o el escaneo, hasta 5 archivos.") : ""}
    </div>
    <div data-antecedentes></div>
    ${equipo ? "" : `<div class="trampa" aria-hidden="true"><label>No completar <input name="sitio_web" tabindex="-1" autocomplete="off" /></label></div>`}
  </fieldset>
  ${
    equipo
      ? ""
      : `<div class="condiciones">
      <details><summary>Condiciones de uso</summary><ul>${(datos.condiciones ?? "")
        .split(/\n+/)
        .filter((x) => x.trim())
        .map((x) => `<li>${esc(x.trim())}</li>`)
        .join("")}</ul></details>
      <label class="chk"><input type="checkbox" name="acepta_condiciones" value="si" required /> Leí y acepto las condiciones de uso</label>
    </div>`
  }`;
}

/**
 * Le da vida al formulario: sede → espacios, mostrar/ocultar partes y la
 * consulta de disponibilidad en el momento.
 */
export function activarFormulario(form: HTMLFormElement, datos: DatosFormulario, modo: Modo): void {
  const info = form.querySelector<HTMLElement>("[data-espacio-info]")!;
  const caja = form.querySelector<HTMLElement>("[data-disponibilidad]")!;

  const avisoCapacidad = form.querySelector<HTMLElement>("[data-capacidad]")!;
  const personas = form.elements.namedItem("asistentes") as HTMLInputElement;
  const elegidos = () => {
    const ids = new FormData(form).getAll("espacios").map(String);
    return datos.espacios.filter((e) => ids.includes(e.id));
  };
  const revisarCapacidad = () => {
    const l = elegidos();
    // Entre varios se suman los lugares, si todos tienen su capacidad cargada.
    const cabe = l.length && l.every((e) => e.capacidad) ? l.reduce((t, e) => t + e.capacidad!, 0) : 0;
    const pasa = !!cabe && Number(personas.value) > cabe;
    avisoCapacidad.classList.toggle("hidden", !pasa);
    avisoCapacidad.innerHTML = pasa
      ? `<p>${l.length > 1 ? `Entre todos, esos espacios son para ${cabe} personas.` : `Ese espacio es para ${cabe} personas.`} Se puede pedir igual, pero hay que evaluarlo.</p>`
      : "";
  };
  personas.addEventListener("input", revisarCapacidad);
  const mostrarInfo = () => {
    revisarCapacidad();
    const l = elegidos();
    const s = datos.sedes.find((x) => x.id === l[0]?.sede);
    const datosDe = (e: EspacioPublico) => [nombreDe(TIPOS_ESPACIO, e.tipo), e.capacidad ? `hasta ${e.capacidad} personas` : ""].filter(Boolean).join(" · ");
    const renglon = (e: EspacioPublico) =>
      `<div class="ei-linea">${l.length > 1 ? `<b>${esc(e.nombre)}</b> · ` : ""}${esc([datosDe(e), l.length === 1 ? (s?.direccion ?? "") : ""].filter(Boolean).join(" · "))}</div>${
        l.length === 1 && e.caracteristicas?.length
          ? `<div class="ei-chips">${e.caracteristicas.map((c) => `<span class="pill neutral">${esc(nombreDe(CARACTERISTICAS, c))}</span>`).join("")}</div>`
          : ""
      }`;
    info.innerHTML = l.map(renglon).join("") + (l.length > 1 && s?.direccion ? `<div class="ei-linea">${esc(s.direccion)}</div>` : "");
    info.classList.toggle("hidden", !l.length);
  };

  const alternar = (casilla: string, selector: string) => {
    const c = form.elements.namedItem(casilla) as HTMLInputElement;
    const zona = form.querySelector<HTMLElement>(selector)!;
    const aplicar = () => zona.classList.toggle("hidden", !c.checked);
    c.addEventListener("change", aplicar);
    aplicar();
  };
  alternar("cobra_entrada", "[data-entrada]");
  alternar("riesgo", "[data-riesgo]");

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
      const q = consultaDisponibilidad(leerDondeCuando(form));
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
  activarDondeCuando(form, {
    sedes: datos.sedes,
    espacios: datos.espacios,
    alCambiar: () => {
      mostrarInfo();
      consultar();
    },
  });
  mostrarInfo();
}

export function normalizar(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
