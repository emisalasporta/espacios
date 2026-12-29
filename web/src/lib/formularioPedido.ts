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
  casillas, catalogoNecesidades, codigoCorto, nombreDe, ofrecidas, opciones, opcionesHora, CARACTERISTICAS, DIAS, TIPOS_ESPACIO,
} from "./catalogos";
import { esc, fecha, mensajeDeError } from "./ui";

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
  const variosDias = fd.get("varios_dias") === "si";
  const repite = fd.get("se_repite") === "si";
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
    fecha_hasta: repite ? t("repite_hasta") : variosDias ? t("fecha_hasta") : t("fecha_desde"),
    se_repite: repite,
    dias_semana: repite ? fd.getAll("dias_semana").map(String) : [],
    hora_inicio: t("hora_inicio"),
    hora_fin: t("hora_fin"),
    armado,
    armado_fecha: armado ? t("armado_fecha") : "",
    armado_hora_inicio: armado ? t("armado_hora_inicio") : "",
    armado_hora_fin: armado ? t("armado_hora_fin") : "",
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

/** Lo que necesita /api/espacios/disponibilidad, o null si todavía falta algo. */
export function consultaDisponibilidad(c: Record<string, unknown>): Record<string, unknown> | null {
  const fecha = /^\d{4}-\d{2}-\d{2}$/;
  const hora = /^\d{2}:\d{2}$/;
  if (!c.espacio || !fecha.test(String(c.fecha_desde)) || !fecha.test(String(c.fecha_hasta))) return null;
  if (!hora.test(String(c.hora_inicio)) || !hora.test(String(c.hora_fin))) return null;
  if (String(c.hora_fin) <= String(c.hora_inicio)) return null;
  if (c.se_repite && !(c.dias_semana as string[]).length) return null;
  if (c.armado && (!fecha.test(String(c.armado_fecha)) || !hora.test(String(c.armado_hora_inicio)) || !hora.test(String(c.armado_hora_fin))))
    return null;
  return {
    espacio: c.espacio,
    fecha_desde: c.fecha_desde,
    fecha_hasta: c.fecha_hasta,
    dias_semana: c.dias_semana ?? [],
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
    d.estado === "libre" ? "Figura libre" : d.estado === "condicionada" ? "Ese horario ya tiene algo" : "Fecha reservada por la Secretaría";
  const mensaje =
    modo === "equipo" && d.estado === "condicionada" ? "En ese horario ya hay actividades u otros eventos. Se puede cargar igual." : d.mensaje;
  let html = `<div class="disp ${tono}"><b>${titulo}</b><p>${esc(mensaje)}</p>`;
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
        return `<li><b>${esc(que)}:</b> ${esc(c.titulo)} · ${esc(c.fecha.slice(8, 10))}/${esc(c.fecha.slice(5, 7))} ${esc(c.desde)}–${esc(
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
  const sedes = datos.sedes.map((s) => `<option value="${esc(s.id)}">${esc(s.nombre)}</option>`).join("");
  const unaSede = datos.sedes.length === 1;
  const minimo = datos.hoy;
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
    <div class="form-grid">
      ${campo("Sede", `<select name="sede" ${unaSede ? "disabled" : ""} required>${unaSede ? "" : '<option value="">Elegí…</option>'}${sedes}</select>`)}
      ${campo("Espacio", `<select name="espacio" required><option value="">Elegí primero la sede…</option></select>`)}
    </div>
    <div class="espacio-info hidden" data-espacio-info></div>
  </fieldset>

  <fieldset class="bloque">
    <legend><span class="num">2</span> Cuándo</legend>
    <div class="form-grid tres">
      ${campo("Día", `<input type="date" name="fecha_desde" required min="${esc(minimo)}" />`)}
      ${campo("Desde", `<select name="hora_inicio" required>${opcionesHora()}</select>`)}
      ${campo("Hasta", `<select name="hora_fin" required>${opcionesHora()}</select>`)}
    </div>
    <div class="opciones">
      <label class="chk"><input type="checkbox" name="varios_dias" value="si" /> Dura más de un día</label>
      <label class="chk"><input type="checkbox" name="se_repite" value="si" /> Se repite cada semana</label>
      <label class="chk"><input type="checkbox" name="armado" value="si" /> Necesitamos entrar antes a armar</label>
    </div>
    <div class="form-grid tres hidden" data-varios-dias>
      ${campo("Último día", `<input type="date" name="fecha_hasta" min="${esc(minimo)}" />`, "Mismo horario cada día.")}
    </div>
    <div class="hidden" data-repite>
      <div class="sub-titulo">Qué días</div>
      <div class="opciones dias">${Object.entries(DIAS).map(([k, v]) => `<label class="chk chico"><input type="checkbox" name="dias_semana" value="${k}" /> ${v}</label>`).join("")}</div>
      <div class="form-grid tres" style="margin-top:14px">${campo("Hasta el día", `<input type="date" name="repite_hasta" min="${esc(minimo)}" />`, "Hasta un año.")}</div>
    </div>
    <div class="form-grid tres hidden" data-armado>
      ${campo("Día de armado", `<input type="date" name="armado_fecha" min="${esc(minimo)}" />`)}
      ${campo("Desde", `<select name="armado_hora_inicio">${opcionesHora()}</select>`)}
      ${campo("Hasta", `<select name="armado_hora_fin">${opcionesHora()}</select>`)}
    </div>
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
  const sede = form.elements.namedItem("sede") as HTMLSelectElement;
  const espacio = form.elements.namedItem("espacio") as HTMLSelectElement;
  const info = form.querySelector<HTMLElement>("[data-espacio-info]")!;
  const caja = form.querySelector<HTMLElement>("[data-disponibilidad]")!;

  const llenarEspacios = () => {
    const lista = datos.espacios.filter((e) => e.sede === sede.value);
    espacio.innerHTML = sede.value
      ? `<option value="">Elegí…</option>` + lista
          .map((e) => `<option value="${esc(e.id)}">${esc(e.nombre)}${e.cerrado_hasta ? ` (no disponible hasta el ${esc(fecha(e.cerrado_hasta))})` : ""}</option>`)
          .join("")
      : `<option value="">Elegí primero la sede…</option>`;
    if (lista.length === 1) espacio.value = lista[0].id;
    mostrarInfo();
  };
  const avisoCapacidad = form.querySelector<HTMLElement>("[data-capacidad]")!;
  const personas = form.elements.namedItem("asistentes") as HTMLInputElement;
  const revisarCapacidad = () => {
    const e = datos.espacios.find((x) => x.id === espacio.value);
    const pasa = !!e?.capacidad && Number(personas.value) > e.capacidad;
    avisoCapacidad.classList.toggle("hidden", !pasa);
    avisoCapacidad.innerHTML = pasa ? `<p>Ese espacio es para ${e!.capacidad} personas. Se puede pedir igual, pero hay que evaluarlo.</p>` : "";
  };
  personas.addEventListener("input", revisarCapacidad);
  const mostrarInfo = () => {
    revisarCapacidad();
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

  const alternar = (casilla: string, selector: string, obligatorio = true) => {
    const c = form.elements.namedItem(casilla) as HTMLInputElement;
    const zona = form.querySelector<HTMLElement>(selector)!;
    const aplicar = () => {
      zona.classList.toggle("hidden", !c.checked);
      if (obligatorio) zona.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input, select").forEach((i) => (i.required = c.checked));
    };
    c.addEventListener("change", () => {
      aplicar();
      consultar();
    });
    aplicar();
  };
  alternar("varios_dias", "[data-varios-dias]");
  alternar("se_repite", "[data-repite]", false);
  alternar("armado", "[data-armado]");
  alternar("cobra_entrada", "[data-entrada]", false);
  alternar("riesgo", "[data-riesgo]", false);

  // «Más de un día» y «cada semana» son cosas distintas: prender una apaga la otra.
  const casilla = (n: string) => form.elements.namedItem(n) as HTMLInputElement;
  const deRepetir = () => {
    const si = casilla("se_repite").checked;
    casilla("repite_hasta").required = si;
    if (!si) return;
    // El día de la primera fecha viene marcado.
    const f = casilla("fecha_desde").value;
    if (f) {
      const d = ["dom", "lun", "mar", "mie", "jue", "vie", "sab"][new Date(f + "T12:00:00Z").getUTCDay()];
      form.querySelector<HTMLInputElement>(`[name="dias_semana"][value="${d}"]`)!.checked = true;
    }
  };
  for (const [a, b] of [["varios_dias", "se_repite"], ["se_repite", "varios_dias"]]) {
    casilla(a).addEventListener("change", () => {
      if (casilla(a).checked && casilla(b).checked) {
        casilla(b).checked = false;
        casilla(b).dispatchEvent(new Event("change", { bubbles: true }));
      }
      deRepetir();
    });
  }
  casilla("fecha_desde").addEventListener("change", deRepetir);

  // La hora de fin empieza sugerida dos horas después de la de inicio.
  const enlazarHoras = (de: string, a: string) => {
    const ini = form.elements.namedItem(de) as HTMLSelectElement;
    const fin = form.elements.namedItem(a) as HTMLSelectElement;
    ini.addEventListener("change", () => {
      if (!ini.value || (fin.value && fin.value > ini.value)) return;
      const lista = [...fin.options].map((o) => o.value).filter((v) => v > ini.value);
      fin.value = lista[Math.min(3, lista.length - 1)] ?? "";
    });
  };
  enlazarHoras("hora_inicio", "hora_fin");
  enlazarHoras("armado_hora_inicio", "armado_hora_fin");

  // El último día y el armado no pueden quedar antes / después del primero.
  const desde = form.elements.namedItem("fecha_desde") as HTMLInputElement;
  desde.addEventListener("change", () => {
    const hasta = form.elements.namedItem("fecha_hasta") as HTMLInputElement;
    hasta.min = desde.value || datos.hoy;
    casilla("repite_hasta").min = desde.value || datos.hoy;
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
    if (["fecha_desde", "fecha_hasta", "hora_inicio", "hora_fin", "armado_fecha", "armado_hora_inicio", "armado_hora_fin", "dias_semana", "repite_hasta"].includes(n))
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
