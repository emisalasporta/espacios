// Pruebas de las PANTALLAS de las actividades de todas las semanas: pedirlas
// desde el formulario, cargarlas ya acordadas, aprobarlas y encontrarlas en
// Actividades fijas, el calendario y la semana.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { arrancar, ADMIN, dentroDe, A } from "./servidor.mjs";
import { abrir, sesionLista, DIST } from "./navegador.mjs";

let srv;
let admin;
const ids = {};
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (metodo, ruta, cuerpo) => {
  const r = await srv.api(metodo, ruta, { token: admin.token, cuerpo });
  assert.ok(r.status < 300, `${metodo} ${ruta}: ${JSON.stringify(r.datos)}`);
  return r.datos;
};
async function pagina(ruta, sesion, listo, que) {
  const p = await abrir(srv.url, ruta, sesion);
  if (listo) await p.esperar(() => listo(p), 8000, que ?? ruta);
  return p;
}
const cerrar = (p) => {
  assert.deepEqual(p.errores, [], "La pantalla tiró errores");
  p.cerrar();
};
/** Se ve: ni ella ni lo que la contiene está escondido. */
const seVe = (p, nombre, valor) => {
  const e = p.$(`form [name="${nombre}"]${valor ? `[value="${valor}"]` : ""}`);
  return !!e && !e.closest(".hidden") && !e.disabled;
};
const lunes = () => {
  let d = dentroDe(40);
  while (A.diaSemana(d) !== "lun") d = A.sumarDias(d, 1);
  return d;
};

before(async () => {
  srv = await arrancar({ publico: DIST });
  admin = await sesionLista(srv, ADMIN.email, ADMIN.clave);
  ids.sede = (await api("POST", "/api/collections/esp_sedes/records", { nombre: "Poli Norte", activa: true })).id;
  for (const [k, nombre, capacidad] of [["cancha", "Cancha 1", 30], ["sum", "SUM", 40]])
    ids[k] = (await api("POST", "/api/collections/esp_espacios/records", { nombre, sede: ids.sede, tipo: "cancha", capacidad, activo: true, en_formulario: true })).id;
});
after(() => srv?.cerrar());

const listo = (p) => !p.$("#zonaFormulario").classList.contains("hidden");

test("Formulario público: al elegir una actividad cambian los campos, y al volver quedan los del evento", async () => {
  const p = await pagina("/pedir/", null, listo);
  const f = p.$("#formPedido");
  for (const n of ["tipo_evento", "requisitos_previos", "armado", "forma"]) assert.ok(seVe(p, n), "en un evento se ve " + n);
  for (const n of ["disciplina", "dirigida", "contacto2_nombre", "dias_semana", "otro_horario"]) assert.ok(!seVe(p, n), "en un evento no se ve " + n);
  assert.ok(!p.$('[name="destino"], [name="area"]'), "cargar directo y el área son del equipo");
  p.completar(f, { clase: "actividad" });
  for (const n of ["tipo_evento", "requisitos_previos", "armado", "forma"]) assert.ok(!seVe(p, n), "en una actividad no se ve " + n);
  for (const n of ["disciplina", "dirigida", "contacto2_nombre", "dias_semana", "otro_horario", "riesgo"]) assert.ok(seVe(p, n), "en una actividad se ve " + n);
  assert.match(p.texto("#campos"), /Nombre de la actividad.*Disciplina.*Cuántas personas van.*Se cobra cuota/);
  assert.match(p.texto("#campos"), /Empieza el.*Termina el/);
  p.completar(f, { clase: "evento" });
  assert.ok(seVe(p, "tipo_evento") && !seVe(p, "disciplina"));
  assert.match(p.texto("#campos"), /Nombre del evento.*Cuántas personas esperan.*Se cobra entrada/);
  // Si repite un evento todas las semanas, se le recuerda la otra opción.
  p.completar(f, { forma: "semanal" });
  assert.match([...p.$$(".nota")].filter((e) => !e.closest(".hidden")).map((e) => e.textContent).join(" "), /escuelita o un entrenamiento/);
  cerrar(p);
});

test("El formulario solo promete correos si la cuenta está conectada", async () => {
  const p = await pagina("/pedir/", null, listo);
  assert.match(p.texto("#campos"), /Correo \(opcional\).*por teléfono o por WhatsApp/);
  assert.doesNotMatch(p.texto("main"), /te llegan los avisos/);
  cerrar(p);
});

test("Formulario público: una institución pide una actividad en dos espacios, con otro horario un día y un receso", async () => {
  const p = await pagina("/pedir/?clase=actividad", null, listo);
  const f = p.$("#formPedido");
  assert.ok(p.$('[name="clase"][value="actividad"]').checked, "el enlace la trae elegida");
  const ini = lunes();
  p.completar(f, {
    institucion_nombre: "Instituto del Valle", institucion_tipo: "club", solicitante_nombre: "Rita Paz", solicitante_telefono: "3834111222",
    titulo: "Práctica de gimnasia", disciplina: "gimnasia", asistentes: "25", dirigida: "de 6 a 12 años", contacto2_nombre: "Luz", contacto2_telefono: "3834000111",
    espacios: [ids.cancha, ids.sum], fecha_desde: ini, repite_hasta: A.sumarDias(ini, 120), hora_inicio: "18:00", hora_fin: "20:00",
    dias_semana: ["lun", "mie"], necesidades: ["sillas"], acepta_condiciones: true,
  });
  p.completar(f, { otro_horario: true });
  const mie = p.$('[data-horario="mie"]');
  assert.ok(mie, "aparece el horario de cada día");
  const [a, b] = mie.querySelectorAll("select");
  assert.equal(a.value, "18:00", "arranca con el horario general");
  a.value = "17:00";
  b.value = "19:00";
  p.clic(p.boton("Agregar un receso"));
  p.completar(f, { receso_desde: A.sumarDias(ini, 14), receso_hasta: A.sumarDias(ini, 20) });
  p.enviar(f);
  await p.esperar(() => !p.$("#zonaListo").classList.contains("hidden"), 6000, "pedido enviado: " + p.texto("#errorPedido"));
  assert.match(p.texto("#zonaListo"), /E-001/);
  const enlace = new URL(p.$("#enlace").textContent);
  cerrar(p);
  const r = (await api("GET", "/api/collections/esp_pedidos/records")).items[0];
  ids.pedido = r.id;
  assert.equal(r.clase, "actividad");
  assert.equal(r.disciplina, "gimnasia");
  assert.deepEqual(r.horarios.find((h) => h.dia === "mie"), { dia: "mie", hora_inicio: "17:00", hora_fin: "19:00" });
  assert.deepEqual(r.recesos, [{ desde: A.sumarDias(ini, 14), hasta: A.sumarDias(ini, 20) }]);
  assert.equal(r.tipo_evento, "");
  const s = await pagina(enlace.pathname + enlace.search, null, (p) => p.texto("main").includes("Práctica de gimnasia"));
  assert.match(s.texto("main"), /lunes de 18:00 a 20:00.*miércoles de 17:00 a 19:00/);
  cerrar(s);
});

test("La lista la distingue y la ficha habla de una actividad", async () => {
  await api("POST", "/api/espacios/pedidos", {
    institucion_nombre: "Club Sur", institucion_tipo: "club", solicitante_nombre: "Leo", solicitante_telefono: "3834555555", titulo: "Torneo corto", tipo_evento: "deportivo", asistentes: 20,
    espacio: ids.sum, fecha_desde: dentroDe(33), fecha_hasta: dentroDe(33), hora_inicio: "09:00", hora_fin: "11:00",
  });
  const p = await pagina("/pedidos/", admin, (p) => p.texto("#lista, main").includes("Torneo corto"));
  const fila = [...p.$$("a.fila")].find((x) => x.textContent.includes("Práctica de gimnasia"));
  assert.match(fila.textContent, /Actividad/);
  assert.doesNotMatch([...p.$$("a.fila")].find((x) => x.textContent.includes("Torneo corto")).textContent, /Actividad/);
  const sel = p.$("#clase");
  sel.value = "actividad";
  sel.dispatchEvent(new p.window.Event("change", { bubbles: true }));
  await p.esperar(() => !p.texto("main").includes("Torneo corto"), 4000, "filtra");
  assert.match(p.texto("main"), /Práctica de gimnasia/);
  cerrar(p);

  const f = await pagina(`/pedidos/ficha/?id=${ids.pedido}`, admin, (p) => p.texto("main").includes("Práctica de gimnasia"));
  assert.match(f.texto(".topbar"), /Actividad E-001/);
  assert.match(f.texto("main"), /Datos de la actividad.*Disciplina.*Gimnasia.*Dirigida a.*de 6 a 12 años.*Recesos/);
  assert.match(f.texto("main"), /Otro contacto.*Luz, 3834000111/);
  // Se corrige un dato sin perder el resto.
  f.clic(f.boton("Editar"));
  await f.esperar(() => f.modal(), 4000, "ventana de editar");
  const m = f.modal().querySelector("form");
  assert.equal(m.querySelector('[name="disciplina"]').value, "gimnasia");
  assert.equal(m.querySelectorAll("[data-horario]").length, 2);
  f.completar(m, { asistentes: "28" });
  f.enviar(m);
  await f.esperar(() => !f.modal() && f.texto("main").includes("28"), 6000, "guardado");
  cerrar(f);
  const r = await api("GET", `/api/collections/esp_pedidos/records/${ids.pedido}`);
  assert.deepEqual(r.horarios.map((h) => h.dia), ["mie"], "se guarda solo el día que cambia");
  assert.equal(r.recesos.length, 1);
  assert.equal(r.contacto2_nombre, "Luz");
});

test("Actividades fijas avisa que hay una por decidir; al aprobarla queda ahí y se cambia desde su ficha", async () => {
  const antes = await pagina("/actividades/", admin, (p) => p.texto("main").includes("actividad pedida por decidir"));
  assert.equal(antes.$("#porDecidir a").getAttribute("href"), "/pedidos/?clase=actividad");
  assert.doesNotMatch(antes.texto("#lista"), /Práctica de gimnasia/);
  cerrar(antes);

  const f = await pagina(`/pedidos/ficha/?id=${ids.pedido}`, admin, (p) => p.boton("Aprobar"));
  f.clic(f.boton("Aprobar"));
  assert.match(f.modal().textContent, /Aprobar la actividad.*Queda en Actividades fijas/s);
  f.enviar(f.modal().querySelector("form"));
  await f.esperar(() => !f.modal() && f.boton("Ver Actividades fijas"), 6000, "aprobada");
  cerrar(f);

  const p = await pagina("/actividades/", admin, (p) => p.texto("#lista").includes("Práctica de gimnasia"));
  assert.ok(p.$("#porDecidir").classList.contains("hidden"));
  assert.match(p.texto("#lista"), /lunes de 18:00 a 20:00, miércoles de 17:00 a 19:00.*Instituto del Valle · Rita Paz · 28 personas/);
  assert.equal([...p.$$("[data-act]")].length, 2, "figura en sus dos espacios");
  p.clic(p.$("[data-act]"));
  await p.esperar(() => p.redirecciones.length, 3000, "abre su ficha");
  assert.equal(p.redirecciones[0], `/pedidos/ficha/?id=${ids.pedido}`);
  cerrar(p);
});

test("El equipo carga una actividad ya acordada: va directo, sin evaluarla", async () => {
  const p = await pagina("/pedidos/nuevo/?clase=actividad&destino=directa", admin, (p) => !p.$("#formPedido").classList.contains("hidden"));
  const f = p.$("#formPedido");
  assert.match(p.texto(".topbar"), /Cargar una actividad/);
  for (const n of ["riesgo", "recibido_el", "pedido_por", "solicitante_cargo"]) assert.ok(!seVe(p, n), "ya acordada no pide " + n);
  assert.match(p.texto("#campos"), /Quién está a cargo.*Profe o encargado/);
  p.completar(f, {
    solicitante_nombre: "Profe Ana", solicitante_telefono: "3834222333", titulo: "Newcom", disciplina: "newcom", asistentes: "35", area: "deporte_social",
    espacios: [ids.cancha], dias_semana: ["mar"], hora_inicio: "09:00", hora_fin: "10:30", descripcion: "Traen sus pelotas",
  });
  // Con lo mínimo alcanza: disciplina y personas quedan para después.
  for (const n of ["disciplina", "asistentes"]) assert.ok(!p.$(`[name="${n}"]`).required, n + " no es obligatorio");
  // Sin institución (es de la Secretaría), sin fechas, y con aviso de capacidad.
  assert.match(p.texto("[data-capacidad]"), /para 30 personas/);
  p.enviar(f);
  await p.esperar(() => p.redirecciones.length, 6000, "guardada: " + p.texto("#campos"));
  assert.match(p.redirecciones[0], /^\/actividades\/\?nueva=1/);
  cerrar(p);
  const a = (await api("GET", "/api/collections/esp_actividades/records?filter=" + encodeURIComponent("nombre='Newcom'"))).items[0];
  assert.equal(a.pedido, "");
  assert.equal(a.institucion, "");
  assert.equal(a.responsable_telefono, "3834222333");
  assert.equal(a.hasta, "");
  assert.equal((await api("GET", "/api/collections/esp_pedidos/records")).totalItems, 2, "no entra como pedido");
});

test("El equipo pasa de «la piden» a «ya acordada» y vuelve: cada vez pide lo que corresponde", async () => {
  const p = await pagina("/pedidos/nuevo/", admin, (p) => !p.$("#formPedido").classList.contains("hidden"));
  const f = p.$("#formPedido");
  assert.match(p.texto(".topbar"), /Cargar un evento/);
  p.completar(f, { clase: "actividad" });
  assert.ok(p.$('[name="institucion_nombre"]').required && p.$('[name="fecha_desde"]').required);
  p.completar(f, { destino: "directa" });
  assert.ok(!p.$('[name="institucion_nombre"]').required && !p.$('[name="fecha_desde"]').required);
  p.completar(f, { clase: "evento" });
  assert.ok(p.$('[name="institucion_nombre"]').required && p.$('[name="fecha_desde"]').required && seVe(p, "recibido_el"));
  p.completar(f, { clase: "actividad" });
  assert.ok(!seVe(p, "recibido_el") && !p.$('[name="fecha_desde"]').required, "se acuerda de que ya estaba acordada");
  cerrar(p);
});

test("La ventana de una actividad deja completar sus datos sin obligar a nada más", async () => {
  const p = await pagina("/actividades/", admin, (p) => p.texto("#lista").includes("Newcom"));
  p.clic([...p.$$("[data-act]")].find((b) => b.textContent.includes("Newcom")));
  await p.esperar(() => p.modal(), 4000, "ventana");
  const m = p.modal().querySelector("form");
  assert.ok(m.querySelector("details").open, "tiene datos de más: se muestran");
  p.completar(m, { espacios: [ids.cancha, ids.sum], contacto2_nombre: "Beto", dirigida: "adultos mayores" });
  p.enviar(m);
  await p.esperar(() => !p.modal(), 6000, "guardada: " + m.querySelector("[data-error]").textContent);
  cerrar(p);
  const a = (await api("GET", "/api/collections/esp_actividades/records?filter=" + encodeURIComponent("nombre='Newcom'"))).items[0];
  assert.deepEqual([...a.espacios].sort(), [ids.cancha, ids.sum].sort());
  assert.equal(a.contacto2_nombre, "Beto");
  assert.equal(a.descripcion, "Traen sus pelotas");
  const e = await pagina(`/espacios/ficha/?id=${ids.sum}`, admin, (p) => p.texto("main").includes("Newcom"));
  assert.match(e.texto("main"), /martes de 09:00 a 10:30/);
  cerrar(e);
});

test("La semana del encargado dice cuántos van, a quién llamar y qué necesitan", async () => {
  await pausa(50);
  const p = await pagina("/semana/", admin, (p) => p.texto("main").includes("Newcom"));
  assert.match(p.texto("main"), /Newcom.*35 personas.*adultos mayores.*Tel\. 3834222333.*Beto.*Traen sus pelotas/);
  cerrar(p);
});
