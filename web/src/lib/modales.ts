/**
 * Las ventanas para cargar y editar que se usan desde más de una pantalla:
 * sede, espacio, actividad fija, necesidad y tarea.
 */
import { pb, type Actividad, type Espacio, type Necesidad, type Pedido, type Sede, type Tarea, type Usuario } from "./pocketbase";
import { DIAS, ESTADOS_TAREA, PRIORIDADES, casillas, codigoCorto, ofrecidas, opciones, opcionesHora } from "./catalogos";
import { abrirModal, campo, valores } from "./modal";
import { aviso, enlace, esc } from "./ui";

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

/** `espacios`: dónde puede cargarla esta persona. Con uno solo no se pregunta. */
export function modalActividad(o: { actividad?: Actividad; espacios: Espacio[]; espacio?: string; despues: Despues }): void {
  const a = o.actividad;
  const elegido = a?.espacio ?? o.espacio ?? "";
  const lugar =
    o.espacios.length === 1
      ? `<input type="hidden" name="espacio" value="${esc(o.espacios[0].id)}"/>`
      : campo(
          "Espacio",
          `<select name="espacio" required><option value="">Elegí…</option>${o.espacios
            .map((e) => `<option value="${esc(e.id)}" ${e.id === elegido ? "selected" : ""}>${esc(e.nombre)}${e.expand?.sede ? ` · ${esc(e.expand.sede.nombre)}` : ""}</option>`)
            .join("")}</select>`,
          "",
          true,
        );
  abrirModal({
    titulo: a ? "Editar actividad fija" : "Nueva actividad fija",
    cuerpo: `<div class="form-grid">
        ${lugar}
        ${campo("Nombre", `<input name="nombre" required minlength="2" maxlength="120" value="${esc(a?.nombre ?? "")}" placeholder="Ej.: Escuela de vóley"/>`)}
        ${campo("De qué área", `<select name="area">${opciones(ofrecidas("area", [a?.area]), a?.area ?? "", "Elegí…")}</select>`)}
        ${campo("Desde", `<select name="hora_inicio" required>${opcionesHora(a?.hora_inicio)}</select>`)}
        ${campo("Hasta", `<select name="hora_fin" required>${opcionesHora(a?.hora_fin)}</select>`)}
      </div>
      <div class="sub-titulo">Qué días</div>
      <div class="checklist">${casillas("dias", DIAS, a?.dias ?? [])}</div>
      <div class="form-grid" style="margin-top:14px">
        ${campo("Empieza el", `<input type="date" name="desde" value="${esc(a?.desde ?? "")}"/>`, "Vacío: ya está funcionando.")}
        ${campo("Termina el", `<input type="date" name="hasta" value="${esc(a?.hasta ?? "")}"/>`, "Vacío: sin fecha de fin.")}
        ${campo("Profe o encargado", `<input name="responsable_nombre" maxlength="120" value="${esc(a?.responsable_nombre ?? "")}"/>`)}
        ${campo("Su teléfono", `<input type="tel" name="responsable_telefono" maxlength="40" value="${esc(a?.responsable_telefono ?? "")}"/>`, "Para avisarle si un evento la suspende.")}
      </div>
      <label class="chk"><input type="checkbox" name="activa" data-bool ${!a || a.activa ? "checked" : ""}/> Activa</label>`,
    alGuardar: async (f) => {
      const v = valores(f);
      if (!(v.dias as string[]).length) throw new Error("Marcá al menos un día.");
      if (String(v.hora_fin) <= String(v.hora_inicio)) throw new Error("La hora de fin tiene que ser después de la de inicio.");
      if (v.desde && v.hasta && String(v.hasta) < String(v.desde)) throw new Error("La fecha de fin no puede ser antes de la de inicio.");
      if (a) await pb.collection("esp_actividades").update(a.id, v);
      else await pb.collection("esp_actividades").create(v);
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
