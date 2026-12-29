/**
 * El formulario de pedido. Lo usan dos pantallas:
 *   /pedir/          el público (instituciones), sin sesión
 *   /pedidos/nuevo/  el equipo, cuando el pedido llega por otro lado
 *                    (una llamada, una nota, un pedido de una autoridad)
 *
 * Lo primero es qué se pide: un evento o una actividad de todas las semanas.
 * Según eso cambian los campos. El equipo, además, puede cargar una actividad
 * ya acordada: va directo a Actividades fijas, sin evaluarla.
 *
 * El servidor vuelve a validar todo: acá solo se ayuda a llenarlo bien y se
 * avisa en el momento si el horario está libre.
 */
import { pb, type Clase, type Disponibilidad, type Institucion, type OpcionNecesidad } from "./pocketbase";
import {
  casillas, catalogoNecesidades, codigoCorto, nombreDe, ofrecidas, opciones, CARACTERISTICAS, TIPOS_ESPACIO,
} from "./catalogos";
import { activarDondeCuando, consultaDisponibilidad, htmlCuando, htmlDonde, leerDondeCuando, type DondeCuando } from "./dondeCuando";
import { SI_ACORDADA, avisarCapacidad, casoDe, mostrarSegun, segun } from "./clase";
import { sumarDias } from "./alertas";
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
  /** Si los correos automáticos están andando: solo entonces se prometen. */
  correo?: boolean;
  instituciones?: Institucion[];
  /** Con qué arranca: lo que venía eligiendo quien abre el formulario. */
  clase?: Clase;
  /** Puede cargar actividades ya acordadas (el equipo, no la mesa). */
  directa?: boolean;
  destino?: "evaluar" | "directa";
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
    disciplina: t("disciplina"),
    area: t("area"),
    dirigida: t("dirigida"),
    contacto2_nombre: t("contacto2_nombre"),
    contacto2_telefono: t("contacto2_telefono"),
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

/** Lo mismo, como lo guarda Actividades fijas (para lo que ya está acordado). */
export function cuerpoDeActividad(form: HTMLFormElement, institucion = ""): Record<string, unknown> {
  const c = cuerpoDelFormulario(form);
  return {
    nombre: c.titulo, institucion, activa: true,
    responsable_nombre: c.solicitante_nombre, responsable_telefono: c.solicitante_telefono, responsable_email: c.solicitante_email,
    ...semanaDeActividad(leerDondeCuando(form)),
    ...Object.fromEntries(["disciplina", "area", "dirigida", "contacto2_nombre", "contacto2_telefono", "cobra_entrada", "necesidades", "necesidades_detalle", "descripcion"].map((k) => [k, c[k]])),
    asistentes: c.asistentes || 0, valor_entrada: c.valor_entrada || 0,
  };
}

export function semanaDeActividad(l: DondeCuando): Record<string, unknown> {
  const { espacios, usos, horarios, recesos, hora_inicio, hora_fin } = l;
  return { espacios, usos, horarios, recesos, hora_inicio, hora_fin, dias: l.dias_semana, desde: l.fecha_desde, hasta: l.fecha_hasta };
}

/** Caja con el resultado de la consulta de disponibilidad. */
export function cajaDisponibilidad(d: Disponibilidad, modo: Modo, directa = false): string {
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
  if (!directa && !d.anticipacion_ok && d.dias_faltan >= 0) {
    html += `<p class="disp-nota">Faltan ${d.dias_faltan} días y se pide con ${d.dias_anticipacion} de anticipación. ${
      modo === "publico" ? "Podés mandarlo igual, pero puede que no lleguemos a evaluarlo." : "Se puede cargar igual."
    }</p>`;
  }
  if (modo === "equipo" && d.conflictos?.length) {
    html += `<ul class="disp-lista">${d.conflictos
      .slice(0, 12)
      .map((c) => {
        const que = c.tipo === "actividad" ? "Actividad" : c.tipo === "bloqueo" ? "Bloqueo" : `${c.extra?.clase === "actividad" ? "Actividad" : "Evento"} ${codigoCorto(c.extra?.numero)}`;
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

  const inicial = datos.clase ?? "evento";
  const opcion = (nombre: string, valor: string, elegido: boolean, titulo: string, ayuda: string) =>
    `<label class="chk opcion"><input type="radio" name="${nombre}" value="${valor}" ${elegido ? "checked" : ""}/> <span><b>${titulo}</b><small>${ayuda}</small></span></label>`;

  return `
  <fieldset class="bloque">
    <legend><span class="num">1</span> ${equipo ? "Qué es" : "Qué querés pedir"}</legend>
    <div class="opciones dos" role="radiogroup" aria-label="Qué es">
      ${opcion("clase", "evento", inicial === "evento", "Un evento", "Tiene fecha: un torneo, una muestra, una charla.")}
      ${opcion("clase", "actividad", inicial === "actividad", "Una actividad", "Se hace todas las semanas: una escuelita, un entrenamiento.")}
    </div>
    ${
      equipo && datos.directa
        ? `<div data-para="actividad"><div class="opciones dos" role="radiogroup" aria-label="Cómo entra">
      ${opcion("destino", "evaluar", datos.destino !== "directa", "La piden", "Entra para evaluarla, como un evento.")}
      ${opcion("destino", "directa", datos.destino === "directa", "Ya está acordada", "De la Secretaría o de un instituto. Va directo a Actividades fijas.")}
    </div></div>`
        : ""
    }
  </fieldset>

  <fieldset class="bloque">
    <legend><span class="num">2</span> Dónde</legend>
    ${htmlDonde(datos.sedes)}
    <div class="espacio-info hidden" data-espacio-info></div>
  </fieldset>

  <fieldset class="bloque">
    <legend><span class="num">3</span> Cuándo</legend>
    ${htmlCuando({}, datos.hoy, "Necesitamos entrar antes a armar")}
    <div data-disponibilidad aria-live="polite"></div>
  </fieldset>

  <fieldset class="bloque">
    <legend><span class="num">4</span> Qué van a hacer</legend>
    <div class="form-grid">
      ${campo(segun({ evento: "Nombre del evento", actividad: "Nombre de la actividad" }), `<input name="titulo" required minlength="2" maxlength="150" />`, "", "ancho")}
      <div data-para="evento">${campo("Tipo de evento", `<select name="tipo_evento" required>${opciones(ofrecidas("tipo_evento"), "", "Elegí…")}</select>`)}</div>
      <div data-para="actividad">${campo("Disciplina" + SI_ACORDADA, `<select name="disciplina" required>${opciones(ofrecidas("disciplina"), "", "Elegí…")}</select>`)}</div>
      ${campo(segun({ evento: "Cuántas personas esperan", actividad: "Cuántas personas van" }) + SI_ACORDADA, `<input type="number" name="asistentes" required min="1" max="100000" step="1" inputmode="numeric" />`)}
      <div data-para="actividad">${campo("A quiénes está dirigida", `<input name="dirigida" maxlength="200" placeholder="Ej.: de 6 a 12 años, adultos mayores" />`, "Opcional.")}</div>
      ${equipo ? `<div data-para="actividad">${campo("De qué área", `<select name="area">${opciones(ofrecidas("area"), "", "Elegí…")}</select>`, "Opcional.")}</div>` : ""}
      ${campo(segun({ evento: "Contanos un poco más", actividad: "Contanos un poco más", directa: "Observaciones" }), `<textarea name="descripcion" maxlength="600" rows="2"></textarea>`, "Opcional.", "ancho")}
    </div>
    <div class="disp warn hidden" data-capacidad role="status"></div>
    <div class="opciones">
      <label class="chk"><input type="checkbox" name="cobra_entrada" value="si" /> ${segun({ evento: "Se cobra entrada o inscripción", actividad: "Se cobra cuota o inscripción" })}</label>
      <div data-para="evaluar"><label class="chk"><input type="checkbox" name="riesgo" value="si" /> Hay actividades de riesgo</label></div>
    </div>
    <div class="form-grid hidden" data-entrada>
      ${campo(segun({ evento: "Valor de la entrada ($)", actividad: "Valor de la cuota ($)" }), `<input type="number" name="valor_entrada" min="0" step="1" inputmode="numeric" />`)}
    </div>
    <div data-para="evaluar"><p class="nota hidden" data-riesgo>Acrobacia aérea, trabajo en altura, vehículos y similares. Necesitan un seguro propio.</p></div>
    <div class="sub-titulo">Qué necesitan</div>
    <div class="checklist">${casillas("necesidades", catalogoNecesidades(datos.necesidades))}</div>
    <div class="form-grid" style="margin-top:14px">
      ${campo("Cantidades y detalles", `<input name="necesidades_detalle" maxlength="500" placeholder="Ej.: 80 sillas y 2 mesas largas" />`, "Opcional.")}
      <div data-para="evento">${campo("Algo que tenga que estar listo antes", `<input name="requisitos_previos" maxlength="500" placeholder="Ej.: probar el sonido el día anterior" />`, "Opcional.")}</div>
    </div>
  </fieldset>

  <fieldset class="bloque">
    <legend><span class="num">5</span> ${equipo ? segun({ evento: "Quién lo pide", actividad: "Quién la pide", directa: "Quién está a cargo" }) : "Quiénes son"}</legend>
    <div class="form-grid">
      ${institucion}
      ${campo(segun({ evento: "Responsable", actividad: "Responsable", directa: "Profe o encargado" }), `<input name="solicitante_nombre" required minlength="2" maxlength="120" autocomplete="name" />`)}
      <div data-para="evaluar">${campo("Cargo", `<input name="solicitante_cargo" maxlength="120" />`, "Opcional.")}</div>
      ${campo("Teléfono", `<input type="tel" name="solicitante_telefono" required maxlength="40" autocomplete="tel" placeholder="Con código de área" />`)}
      ${campo("Correo", `<input type="email" name="solicitante_email" maxlength="150" autocomplete="email" />`, equipo ? `Opcional.${datos.correo ? " Si lo tiene, ahí le llegan los avisos." : ""}` : datos.correo ? "Opcional. Si lo dejás, ahí te llegan los avisos." : "Opcional. Te avisamos por teléfono o por WhatsApp.")}
      <div data-para="actividad">${campo("Otra persona de contacto", `<input name="contacto2_nombre" maxlength="120" />`, "Opcional.")}</div>
      <div data-para="actividad">${campo("Su teléfono", `<input type="tel" name="contacto2_telefono" maxlength="40" />`, "Opcional.")}</div>
      ${equipo ? `<div data-para="evaluar">${campo("Cuándo llegó la nota", `<input type="date" name="recibido_el" value="${esc(datos.hoy)}" max="${esc(datos.hoy)}" />`, "De ahí corren los plazos.")}</div>` : ""}
      ${equipo ? `<div data-para="evaluar">${campo("Cómo llegó", `<input name="pedido_por" maxlength="120" placeholder="Ej.: nota en mesa de entrada, lo pidió el secretario" />`, "Opcional. Queda anotado.")}</div>` : ""}
      ${equipo ? `<div data-para="evaluar">${campo("Nota en papel", `<input type="file" name="nota" accept="application/pdf,image/jpeg,image/png,image/webp" multiple />`, "Una foto o el escaneo, hasta 5 archivos.")}</div>` : ""}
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

  const elegidos = () => {
    const ids = new FormData(form).getAll("espacios").map(String);
    return datos.espacios.filter((e) => ids.includes(e.id));
  };
  const revisarCapacidad = avisarCapacidad(form, datos.espacios);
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
  /* Lo que cambia entre un evento, una actividad pedida y una ya acordada. */
  const segunCaso = () => {
    const c = casoDe(form);
    mostrarSegun(form, c);
    // Lo ya acordado se carga con lo mínimo; el resto se completa cuando se sepa.
    for (const n of ["disciplina", "asistentes"]) (form.elements.namedItem(n) as HTMLInputElement).required = !c.directa;
    pedirInstitucion();
  };
  let pedirInstitucion = () => {};
  form.addEventListener("change", (ev) => {
    if (["clase", "destino"].includes((ev.target as HTMLInputElement).name)) segunCaso();
  });
  alternar("cobra_entrada", "[data-entrada]");
  alternar("riesgo", "[data-riesgo]");

  // En el equipo: si el nombre coincide con una institución cargada, se usa esa.
  if (modo === "equipo") {
    const nombre = form.elements.namedItem("institucion_nombre") as HTMLInputElement;
    const id = form.elements.namedItem("institucion") as HTMLInputElement;
    const tipo = form.elements.namedItem("institucion_tipo") as HTMLSelectElement;
    pedirInstitucion = () => {
      const clave = normalizar(nombre.value);
      const hallada = (datos.instituciones ?? []).find((i) => normalizar(i.nombre) === clave);
      const { directa } = casoDe(form);
      id.value = hallada?.id ?? "";
      if (hallada?.tipo) tipo.value = hallada.tipo;
      // Una actividad de la propia Secretaría no lleva institución.
      nombre.required = !directa;
      nombre.placeholder = directa ? "Vacío: es de la Secretaría" : "Elegí de la lista o escribí una nueva";
      tipo.required = !hallada && (!directa || !!clave);
    };
    nombre.addEventListener("input", () => pedirInstitucion());
  }

  let reloj = 0;
  let ultima = "";
  function consultar() {
    window.clearTimeout(reloj);
    reloj = window.setTimeout(async () => {
      const { directa } = casoDe(form);
      const pedido = leerDondeCuando(form);
      if (directa) {
        // Sin fechas o desde antes: se mira de hoy en adelante, hasta seis meses.
        if (pedido.fecha_desde < datos.hoy) pedido.fecha_desde = datos.hoy;
        const tope = sumarDias(pedido.fecha_desde, 180);
        if (!pedido.fecha_hasta || pedido.fecha_hasta > tope) pedido.fecha_hasta = tope;
      }
      const q = consultaDisponibilidad(pedido);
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
        if (clave === ultima) caja.innerHTML = cajaDisponibilidad(d, modo, directa);
      } catch (e) {
        if (clave === ultima) caja.innerHTML = `<div class="disp bad"><p>${esc(mensajeDeError(e))}</p></div>`;
      }
    }, 350);
  }
  segunCaso();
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
