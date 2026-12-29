/**
 * Las ventanas para cargar y editar que se usan desde más de una pantalla:
 * sede, espacio, actividad fija, necesidad y tarea.
 */
import { pb, type Actividad, type Espacio, type Institucion, type Necesidad, type Pedido, type Sede, type Tarea, type Usuario } from "./pocketbase";
import { AREAS, DISCIPLINAS, ESTADOS_TAREA, PRIORIDADES, casillas, catalogoNecesidades, codigoCorto, nombreDe, ofrecidas, opciones } from "./catalogos";
import { avisarCapacidad } from "./clase";
import { configuracion, listaEspacios, listaSedes } from "./datos";
import { activarDondeCuando, htmlCuando, htmlDonde, leerDondeCuando } from "./dondeCuando";
import { semanaDeActividad } from "./formularioPedido";
import { horarioDeActividad } from "./mensajes";
import { abrirModal, campo, valores } from "./modal";
import { aviso, enlace, esc, fecha } from "./ui";

const num = (v: unknown) => (v === "" || v === undefined ? 0 : Number(v));
type Despues = () => Promise<void> | void;

export function modalSede(s: Sede | undefined, despues: Despues): void {
  abrirModal({
    titulo: s ? "Editar sede" : "Nueva sede",
    cuerpo: `<div class="form-grid">
        ${campo("Nombre", `<input name="nombre" required minlength="2" maxlength="120" value="${esc(s?.nombre ?? "")}" placeholder="Ej.: Polideportivo Capital"/>`, "", true)}
        ${campo("Dirección", `<input name="direccion" maxlength="200" value="${esc(s?.direccion ?? "")}"/>`, "La ven las instituciones en el formulario.")}
        ${campo("Teléfono", `<input type="tel" name="telefono" maxlength="40" value="${esc(s?.telefono ?? "")}"/>`)}
      </div>
      <div class="sub-titulo">Encargado (recibe el resumen de la semana)</div>
      <div class="form-grid">
        ${campo("Nombre y apellido", `<input name="encargado_nombre" maxlength="120" value="${esc(s?.encargado_nombre ?? "")}"/>`)}
        ${campo("Teléfono", `<input type="tel" name="encargado_telefono" maxlength="40" value="${esc(s?.encargado_telefono ?? "")}"/>`)}
        ${campo("Correo", `<input type="email" name="encargado_email" maxlength="150" value="${esc(s?.encargado_email ?? "")}"/>`)}
        ${campo("Orden en las listas", `<input type="number" name="orden" step="1" value="${s?.orden || ""}"/>`, "El número más bajo va primero.")}
        ${campo("Notas internas", `<textarea name="notas" rows="2" maxlength="1000">${esc(s?.notas ?? "")}</textarea>`, "", true)}
      </div>
      <label class="chk"><input type="checkbox" name="activa" data-bool ${!s || s.activa ? "checked" : ""}/> Activa</label>`,
    alGuardar: async (f) => {
      const v = valores(f);
      const datos = { ...v, orden: num(v.orden) };
      if (s) await pb.collection("esp_sedes").update(s.id, datos);
      else await pb.collection("esp_sedes").create(datos);
      aviso("Sede guardada");
      await despues();
    },
    alBorrar: s
      ? async () => {
          await pb.collection("esp_sedes").delete(s.id);
          aviso("Sede eliminada");
          await despues();
        }
      : undefined,
    textoBorrar: "Eliminar sede",
    confirmarBorrar: "¿Eliminar esta sede? Solo se puede si no tiene espacios.",
  });
}

export function modalEspacio(o: { espacio?: Espacio; sede?: string; sedes: Sede[]; usuarios: Usuario[]; despues: Despues; alBorrar?: Despues }): void {
  const e = o.espacio;
  const candidatos = o.usuarios.filter((u) => u.activo && (u.rol === "responsable" || e?.responsables?.includes(u.id)));
  abrirModal({
    titulo: e ? "Editar espacio" : "Nuevo espacio",
    cuerpo: `<div class="form-grid">
        ${campo("Sede", `<select name="sede" required>${o.sedes.map((s) => `<option value="${esc(s.id)}" ${s.id === (e?.sede ?? o.sede) ? "selected" : ""}>${esc(s.nombre)}</option>`).join("")}</select>`)}
        ${campo("Nombre", `<input name="nombre" required minlength="2" maxlength="120" value="${esc(e?.nombre ?? "")}" placeholder="Ej.: Cancha principal"/>`)}
        ${campo("Tipo", `<select name="tipo">${opciones(ofrecidas("tipo_espacio", [e?.tipo]), e?.tipo ?? "", "Elegí…")}</select>`)}
        ${campo("Capacidad (personas)", `<input type="number" name="capacidad" min="0" step="1" value="${e?.capacidad || ""}"/>`)}
        ${campo("Valor por hora ($)", `<input type="number" name="valor_hora" min="0" step="1" value="${e?.valor_hora || ""}"/>`, "Interno. Sirve para calcular la contraprestación.")}
        ${campo("Orden en las listas", `<input type="number" name="orden" step="1" value="${e?.orden || ""}"/>`, "El número más bajo va primero.")}
      </div>
      <div class="sub-titulo">Qué tiene</div>
      <div class="checklist">${casillas("caracteristicas", ofrecidas("caracteristicas", e?.caracteristicas), e?.caracteristicas ?? [])}</div>
      <div class="sub-titulo">Responsables</div>
      ${
        candidatos.length
          ? `<div class="checklist">${casillas("responsables", Object.fromEntries(candidatos.map((u) => [u.id, u.nombre])), e?.responsables ?? [])}</div>`
          : `<p class="nota" style="margin-top:0">Todavía no hay personas con el rol «Responsable de espacio». Se cargan en Configuración › Usuarios.</p>`
      }
      <div class="form-grid" style="margin-top:14px">
        ${campo("Notas internas", `<textarea name="notas" rows="2" maxlength="1000">${esc(e?.notas ?? "")}</textarea>`, "", true)}
      </div>
      <div class="opciones">
        <label class="chk"><input type="checkbox" name="activo" data-bool ${!e || e.activo ? "checked" : ""}/> Activo</label>
        <label class="chk"><input type="checkbox" name="en_formulario" data-bool ${!e || e.en_formulario ? "checked" : ""}/> Se ofrece en el formulario público</label>
      </div>`,
    alGuardar: async (f) => {
      const v = valores(f);
      const datos = { ...v, capacidad: num(v.capacidad), valor_hora: num(v.valor_hora), orden: num(v.orden), responsables: v.responsables ?? e?.responsables ?? [] };
      if (e) await pb.collection("esp_espacios").update(e.id, datos);
      else await pb.collection("esp_espacios").create(datos);
      aviso("Espacio guardado");
      await o.despues();
    },
    alBorrar: e
      ? async () => {
          try {
            await pb.collection("esp_espacios").delete(e.id);
          } catch (er) {
            if ((er as { status?: number }).status === 400) throw new Error("Tiene eventos o bloqueos cargados: no se puede borrar. Destildá «Activo» para darlo de baja.");
            throw er;
          }
          aviso("Espacio eliminado");
          await (o.alBorrar ?? o.despues)();
        }
      : undefined,
    textoBorrar: "Eliminar espacio",
    confirmarBorrar: "¿Eliminar este espacio y sus actividades fijas? Si tiene eventos no se va a poder: en ese caso conviene darlo de baja.",
  });
}

/**
 * Una actividad fija, con todos sus datos. Lo indispensable a la vista; lo
 * demás, en «Más datos». `espacios`: dónde puede cargarla esta persona.
 * La que salió de un pedido se cambia desde el pedido: se abre su ficha.
 */
export async function modalActividad(o: { actividad?: Actividad; espacios: Espacio[]; espacio?: string; despues: Despues }): Promise<void> {
  const a = o.actividad;
  if (a?.pedido) {
    location.href = enlace("/pedidos/ficha", { id: a.pedido });
    return;
  }
  const [cfg, sedes, todos, instituciones] = await Promise.all([
    configuracion(), listaSedes(), listaEspacios(),
    pb.collection("esp_instituciones").getFullList<Institucion>({ sort: "nombre", fields: "id,nombre", requestKey: null }),
  ]);
  const suyos = a ? espaciosDe(a) : o.espacio ? [o.espacio] : [];
  const disponibles = todos.filter((e) => o.espacios.some((x) => x.id === e.id) || suyos.includes(e.id));
  const conEspacios = sedes.filter((s) => disponibles.some((e) => e.sede === s.id));
  const previo = a
    ? { ...a, espacios: suyos, dias_semana: a.dias, fecha_desde: a.desde ?? "", fecha_hasta: a.hasta ?? "" }
    : { espacios: suyos, fecha_desde: "", fecha_hasta: "", hora_inicio: "", hora_fin: "" };
  // A lo que se cargó sin encargado no se le exige completarlo ahora.
  const pide = !a || a.responsable_nombre ? "required" : "";
  const pideTel = !a || a.responsable_telefono ? "required" : "";
  const nec = catalogoNecesidades(cfg.necesidades, a?.necesidades ?? []);
  const conMas = !!a && !!(a.institucion || a.responsable_email || a.contacto2_nombre || a.dirigida || a.asistentes || a.necesidades?.length || a.necesidades_detalle || a.cobra_entrada || a.descripcion);
  abrirModal({
    titulo: a ? "Editar actividad fija" : "Nueva actividad fija",
    cuerpo: `<input type="hidden" name="clase" value="actividad"/><input type="hidden" name="destino" value="directa"/>
      <div class="form-grid">
        ${campo("Nombre", `<input name="nombre" required minlength="2" maxlength="150" value="${esc(a?.nombre ?? "")}" placeholder="Ej.: Escuela de vóley"/>`, "", true)}
        ${campo("Disciplina", `<select name="disciplina">${opciones(ofrecidas("disciplina", [a?.disciplina]), a?.disciplina ?? "", "Elegí…")}</select>`)}
        ${campo("De qué área", `<select name="area">${opciones(ofrecidas("area", [a?.area]), a?.area ?? "", "Elegí…")}</select>`)}
      </div>
      <div class="sub-titulo">Dónde</div>
      ${htmlDonde(conEspacios, disponibles.find((e) => e.id === suyos[0])?.sede)}
      <div class="sub-titulo">Cuándo</div>
      ${htmlCuando(previo, "", "")}
      <div class="sub-titulo">Quién está a cargo</div>
      <div class="form-grid">
        ${campo("Profe o encargado", `<input name="responsable_nombre" ${pide} minlength="2" maxlength="120" value="${esc(a?.responsable_nombre ?? "")}"/>`)}
        ${campo("Teléfono", `<input type="tel" name="responsable_telefono" ${pideTel} maxlength="40" value="${esc(a?.responsable_telefono ?? "")}"/>`, "Para avisarle si un evento la suspende.")}
      </div>
      <details class="mas-datos" ${conMas ? "open" : ""}><summary>Más datos (opcional)</summary>
        <div class="form-grid">
          ${campo("Institución", `<select name="institucion"><option value="">Es de la Secretaría</option>${instituciones.map((i) => `<option value="${esc(i.id)}" ${i.id === a?.institucion ? "selected" : ""}>${esc(i.nombre)}</option>`).join("")}</select>`, "Si la da un instituto u otra institución.")}
          ${campo("Correo del encargado", `<input type="email" name="responsable_email" maxlength="150" value="${esc(a?.responsable_email ?? "")}"/>`)}
          ${campo("Otra persona de contacto", `<input name="contacto2_nombre" maxlength="120" value="${esc(a?.contacto2_nombre ?? "")}"/>`)}
          ${campo("Su teléfono", `<input type="tel" name="contacto2_telefono" maxlength="40" value="${esc(a?.contacto2_telefono ?? "")}"/>`)}
          ${campo("A quiénes está dirigida", `<input name="dirigida" maxlength="200" value="${esc(a?.dirigida ?? "")}" placeholder="Ej.: de 6 a 12 años"/>`)}
          ${campo("Cuántas personas van", `<input type="number" name="asistentes" min="1" max="100000" step="1" value="${a?.asistentes || ""}"/>`)}
        </div>
        <div class="disp warn hidden" data-capacidad role="status"></div>
        <div class="opciones"><label class="chk"><input type="checkbox" name="cobra_entrada" data-bool ${a?.cobra_entrada ? "checked" : ""}/> Se cobra cuota o inscripción</label></div>
        <div class="form-grid" data-cuota>${campo("Valor de la cuota ($)", `<input type="number" name="valor_entrada" min="0" step="1" value="${a?.valor_entrada || ""}"/>`)}</div>
        <div class="sub-titulo">Qué necesitan de la sede</div>
        <div class="checklist">${casillas("necesidades", nec, a?.necesidades ?? [])}</div>
        <div class="form-grid" style="margin-top:14px">
          ${campo("Cantidades y detalles", `<input name="necesidades_detalle" maxlength="500" value="${esc(a?.necesidades_detalle ?? "")}"/>`, "", true)}
          ${campo("Observaciones", `<textarea name="descripcion" rows="2" maxlength="1000">${esc(a?.descripcion ?? "")}</textarea>`, "", true)}
        </div>
      </details>
      <label class="chk"><input type="checkbox" name="activa" data-bool ${!a || a.activa ? "checked" : ""}/> Activa</label>`,
    alAbrir: (f) => {
      const cobra = f.elements.namedItem("cobra_entrada") as HTMLInputElement;
      const ver = () => f.querySelector("[data-cuota]")!.classList.toggle("hidden", !cobra.checked);
      cobra.addEventListener("change", ver);
      ver();
      const revisar = avisarCapacidad(f, disponibles);
      activarDondeCuando(f, { sedes: conEspacios, espacios: disponibles, previo, alCambiar: revisar });
      revisar();
    },
    alGuardar: async (f) => {
      const v = valores(f);
      const lugar = leerDondeCuando(f);
      if (!lugar.dias_semana.length) throw new Error("Marcá al menos un día.");
      const datos = {
        ...Object.fromEntries(
          ["nombre", "disciplina", "area", "responsable_nombre", "responsable_telefono", "institucion", "responsable_email", "contacto2_nombre", "contacto2_telefono", "dirigida", "cobra_entrada", "necesidades", "necesidades_detalle", "descripcion", "activa"].map((k) => [k, v[k]]),
        ),
        ...semanaDeActividad(lugar),
        asistentes: num(v.asistentes),
        valor_entrada: num(v.valor_entrada),
      };
      if (a) await pb.collection("esp_actividades").update(a.id, datos);
      else await pb.collection("esp_actividades").create(datos);
      aviso("Actividad guardada");
      await o.despues();
    },
    alBorrar: a
      ? async () => {
          await pb.collection("esp_actividades").delete(a.id);
          aviso("Actividad eliminada");
          await o.despues();
        }
      : undefined,
    textoBorrar: "Eliminar",
    confirmarBorrar: "¿Eliminar esta actividad fija? Si solo se pausa, conviene destildar «Activa».",
  });
}

const espaciosDe = (a: Pick<Actividad, "espacio" | "espacios">) => (a.espacios?.length ? a.espacios : [a.espacio]);

/** Cómo se ve en una lista: cuándo, quién la da y hasta cuándo. */
export function filaActividad(a: Actividad, hoy: string, tocable: boolean): string {
  const terminada = !!a.hasta && a.hasta < hoy;
  const enReceso = a.recesos?.find((r) => hoy >= r.desde && hoy <= r.hasta);
  const cuerpo = `<span class="txt"><b>${esc(a.nombre)}</b><span>${esc(horarioDeActividad(a))}</span><span>${esc(
    [a.expand?.institucion?.nombre, a.responsable_nombre, a.asistentes ? `${a.asistentes} personas` : "", a.dirigida, a.desde && a.desde > hoy ? `desde el ${fecha(a.desde)}` : "", a.hasta ? `hasta el ${fecha(a.hasta)}` : ""].filter(Boolean).join(" · "),
  )}</span></span>
    <span class="lado">${
      !a.activa ? `<span class="pill neutral">Pausada</span>` : terminada ? `<span class="pill neutral">Terminó</span>` : enReceso ? `<span class="pill neutral">En receso hasta el ${esc(fecha(enReceso.hasta))}</span>` : a.disciplina ? `<span class="pill info">${esc(nombreDe(DISCIPLINAS, a.disciplina))}</span>` : a.area ? `<span class="pill info">${esc(nombreDe(AREAS, a.area))}</span>` : ""
    }</span>`;
  return tocable ? `<button type="button" class="fila boton" data-act="${esc(a.id)}">${cuerpo}</button>` : `<div class="fila">${cuerpo}</div>`;
}

export function modalNecesidad(o: { necesidad?: Necesidad; sedes: Sede[]; sede?: string; central: boolean; borrar: boolean; despues: Despues }): void {
  const n = o.necesidad;
  const elegida = n ? (n.sede ?? "") : (o.sede ?? "");
  abrirModal({
    titulo: n ? "Editar necesidad" : "Nueva necesidad",
    cuerpo: `<div class="form-grid">
        ${campo("Qué hace falta", `<input name="nombre" required minlength="2" maxlength="150" value="${esc(n?.nombre ?? "")}" placeholder="Ej.: canilla para el baño"/>`, "", true)}
        ${campo(
          "Para dónde",
          `<select name="sede">${o.central ? `<option value="">Depósito central</option>` : ""}${o.sedes
            .map((s) => `<option value="${esc(s.id)}" ${s.id === elegida ? "selected" : ""}>${esc(s.nombre)}</option>`)
            .join("")}</select>`,
        )}
        ${campo(
          "Cuándo se usa",
          `<select name="clase"><option value="variable" ${n?.clase !== "fija" ? "selected" : ""}>Hace falta ahora</option><option value="fija" ${n?.clase === "fija" ? "selected" : ""}>Se consume siempre</option></select>`,
        )}
        ${campo("Prioridad", `<select name="prioridad">${opciones(ofrecidas("prioridad", [n?.prioridad]), n?.prioridad || (PRIORIDADES.media ? "media" : ""))}</select>`)}
        ${campo("Cantidad", `<input type="number" name="cantidad" min="1" step="1" required value="${n?.cantidad || 1}"/>`)}
        ${campo("Valor aproximado de cada uno ($)", `<input type="number" name="valor" min="0" step="1" value="${n?.valor || ""}"/>`, "Sirve para calcular qué pedir.")}
        ${campo("Detalle (opcional)", `<input name="detalle" maxlength="500" value="${esc(n?.detalle ?? "")}" placeholder="Medida, marca, dónde va"/>`, "", true)}
      </div>
      <label class="chk"><input type="checkbox" name="inventariable" data-bool ${n?.inventariable ? "checked" : ""}/> Lleva número de inventario</label>
      <div class="form-grid" data-inventario style="margin-top:12px">
        ${campo("Número de inventario", `<input name="codigo_inventario" maxlength="60" value="${esc(n?.codigo_inventario ?? "")}"/>`, "Si todavía no lo tiene, dejalo vacío.")}
      </div>
      ${n && n.clase === "variable" ? `<label class="chk"><input type="checkbox" name="cubierta" data-bool ${n.cubierta ? "checked" : ""}/> Ya está cubierta</label>` : ""}`,
    alAbrir: (f) => {
      const clase = f.elements.namedItem("clase") as HTMLSelectElement;
      const prioridad = (f.elements.namedItem("prioridad") as HTMLElement).closest<HTMLElement>(".field")!;
      const inv = f.elements.namedItem("inventariable") as HTMLInputElement;
      const pintar = () => {
        prioridad.classList.toggle("hidden", clase.value !== "fija");
        f.querySelector("[data-inventario]")!.classList.toggle("hidden", !inv.checked);
      };
      clase.addEventListener("change", pintar);
      inv.addEventListener("change", pintar);
      pintar();
    },
    alGuardar: async (f) => {
      const v = valores(f);
      const datos = { ...v, cantidad: num(v.cantidad) || 1, valor: num(v.valor) };
      if (n) await pb.collection("esp_necesidades").update(n.id, datos);
      else await pb.collection("esp_necesidades").create(datos);
      aviso("Necesidad guardada");
      await o.despues();
    },
    alBorrar:
      n && o.borrar
        ? async () => {
            await pb.collection("esp_necesidades").delete(n.id);
            aviso("Necesidad eliminada");
            await o.despues();
          }
        : undefined,
    textoBorrar: "Eliminar",
    confirmarBorrar: "¿Eliminar esta necesidad? Lo que ya trajeron queda anotado igual.",
  });
}

export function modalTarea(o: { tarea?: Tarea; pedido?: Pedido; usuarios: Usuario[]; vence?: string; despues: Despues }): void {
  const t = o.tarea;
  const p = t?.expand?.pedido ?? o.pedido;
  const quienes = o.usuarios.filter((u) => u.activo && ["admin", "director", "equipo"].includes(u.rol));
  abrirModal({
    titulo: t ? "Tarea" : "Nueva tarea",
    ancho: "chico",
    cuerpo: `${campo("Qué hay que hacer", `<input name="titulo" required minlength="2" maxlength="200" value="${esc(t?.titulo ?? "")}"/>`)}
        ${campo("Quién", `<select name="responsable"><option value="">Sin asignar</option>${quienes.map((u) => `<option value="${esc(u.id)}" ${u.id === t?.responsable ? "selected" : ""}>${esc(u.nombre)}</option>`).join("")}</select>`)}
        <div class="form-grid">
          ${campo("Hasta cuándo", `<input type="date" name="vence" value="${esc(t?.vence ?? o.vence ?? "")}"/>`)}
          ${campo("Cómo va", `<select name="estado">${opciones(Object.fromEntries(Object.entries(ESTADOS_TAREA).map(([k, v]) => [k, v.nombre])), t?.estado ?? "por_hacer")}</select>`)}
        </div>
        ${p && t ? `<p class="nota">Es del evento <a href="${enlace("/pedidos/ficha", { id: p.id })}">${codigoCorto(p.numero)} · ${esc(p.titulo)}</a></p>` : ""}`,
    alGuardar: async (f) => {
      const v = valores(f);
      if (t) await pb.collection("esp_tareas").update(t.id, v);
      else await pb.collection("esp_tareas").create({ ...v, pedido: o.pedido?.id ?? "" });
      aviso("Tarea guardada");
      await o.despues();
    },
    alBorrar: t
      ? async () => {
          await pb.collection("esp_tareas").delete(t.id);
          aviso("Tarea eliminada");
          await o.despues();
        }
      : undefined,
    textoBorrar: "Eliminar",
    confirmarBorrar: "¿Eliminar esta tarea?",
  });
}
