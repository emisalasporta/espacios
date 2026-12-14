// Pruebas de las PANTALLAS, de punta a punta: cada página armada (web/dist)
// se abre en un navegador de prueba contra un servidor real y se usa como lo
// haría una persona: completar el formulario, decidir un pedido, avisar,
// aprobar, cargar espacios, bloqueos, personas…
//
// Antes de correrlas hay que armar las pantallas: `npm test` lo hace solo.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { arrancar, ADMIN, dentroDe, A } from "./servidor.mjs";
import { abrir, sesionLista, DIST } from "./navegador.mjs";

let srv;
let admin; // { token, record }
const ids = {};
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

before(async () => {
  assert.ok(existsSync(join(DIST, "index.html")), "Faltan las pantallas armadas: corré `npm run build` en web/");
  srv = await arrancar({ publico: DIST });
  admin = await sesionLista(srv, ADMIN.email, ADMIN.clave);
});
after(() => srv?.cerrar());

/** Abre, espera a que termine de cargar y verifica que no haya errores. */
async function pagina(ruta, sesion, listo, que) {
  const p = await abrir(srv.url, ruta, sesion);
  if (listo) await p.esperar(() => listo(p), 8000, que ?? ruta);
  return p;
}
function sinErrores(p) {
  assert.deepEqual(p.errores, [], "La pantalla tiró errores");
}

test("sin sesión, una página interna manda al ingreso", async () => {
  const p = await abrir(srv.url, "/pedidos/", null);
  await pausa(200);
  assert.equal(p.redirecciones[0], "/login/?volver=%2Fpedidos%2F");
  sinErrores(p);
  p.cerrar();
});

test("todas las páginas internas abren sin errores (vacías)", async () => {
  for (const ruta of ["/", "/pedidos/", "/calendario/", "/espacios/", "/bloqueos/", "/tareas/", "/instituciones/", "/historial/", "/configuracion/", "/pedidos/nuevo/"]) {
    const p = await abrir(srv.url, ruta, admin);
    await p.esperar(() => !p.texto("main").includes("Cargando…") || ruta === "/configuracion/", 6000, ruta);
    await pausa(150);
    assert.deepEqual(p.redirecciones, [], ruta + " redirigió");
    assert.deepEqual(p.errores, [], ruta + " tiró errores");
    p.cerrar();
  }
});

test("Espacios: la dirección carga una sede y dos espacios desde la pantalla", async () => {
  const p = await pagina("/espacios/", admin, (p) => p.texto("main").includes("Todavía no hay sedes"));
  p.clic(p.boton("Nueva sede"));
  let m = p.modal();
  assert.ok(m, "no abrió la ventana de sede");
  p.completar(m.querySelector("form"), { nombre: "Polideportivo Capital", direccion: "Av. Siempre Viva 123" });
  p.enviar(m.querySelector("form"));
  await p.esperar(() => p.texto("main").includes("Polideportivo Capital") && !p.modal(), 6000, "sede guardada");

  for (const nombre of ["Cancha 1", "SUM"]) {
    p.clic(p.boton("Agregar espacio"));
    m = p.modal();
    p.completar(m.querySelector("form"), { nombre, tipo: nombre === "SUM" ? "sum" : "cancha", capacidad: "200", caracteristicas: ["techado", "banos"] });
    p.enviar(m.querySelector("form"));
    await p.esperar(() => p.texto("main").includes(nombre) && !p.modal(), 6000, "espacio " + nombre);
  }
  assert.match(p.texto("main"), /Cancha 1.*Cancha.*200 personas/);
  assert.match(p.texto("main"), /En el formulario/);
  sinErrores(p);
  p.cerrar();

  const esp = await srv.api("GET", "/api/collections/esp_espacios/records?sort=nombre", { token: admin.token });
  ids.cancha = esp.datos.items.find((x) => x.nombre === "Cancha 1").id;
  ids.sum = esp.datos.items.find((x) => x.nombre === "SUM").id;
  assert.ok(esp.datos.items.every((x) => x.activo && x.en_formulario), "los espacios nuevos deberían quedar activos y en el formulario");
});

test("Espacios: no deja borrar una sede con espacios y lo explica", async () => {
  const p = await pagina("/espacios/", admin, (p) => p.texto("main").includes("Cancha 1"));
  p.clic(p.boton("Editar sede"));
  const m = p.modal();
  p.clic(m.querySelector("[data-borrar]"));
  await p.esperar(() => p.$$("dialog[open]").length === 2, 3000, "confirmación");
  const conf = p.$$("dialog[open]")[1];
  p.clic(conf.querySelector("[data-si]"));
  await p.esperar(() => !m.querySelector("[data-error]").classList.contains("hidden"), 4000, "error al borrar");
  assert.match(m.querySelector("[data-error]").textContent, /espacios/);
  sinErrores(p);
  p.cerrar();
});

test("Ficha del espacio: se carga una actividad fija con sus días", async () => {
  const p = await pagina(`/espacios/ficha/?id=${ids.cancha}`, admin, (p) => p.texto("main").includes("Actividades fijas"));
  p.clic(p.boton("Agregar actividad"));
  const m = p.modal();
  const f = m.querySelector("form");
  // Sin días: lo frena la pantalla.
  p.completar(f, { nombre: "Escuela de vóley", hora_inicio: "18:00", hora_fin: "20:00", responsable_nombre: "Profe Ana", responsable_telefono: "383 4123456" });
  p.enviar(f);
  await p.esperar(() => /al menos un día/.test(m.querySelector("[data-error]").textContent), 3000, "falta día");
  p.completar(f, { dias: ["lun", "mar", "mie", "jue", "vie", "sab", "dom"], area: "escuela_deportiva" });
  p.enviar(f);
  await p.esperar(() => p.texto("main").includes("Escuela de vóley") && !p.modal(), 6000, "actividad guardada");
  assert.match(p.texto("main"), /18:00–20:00/);
  sinErrores(p);
  p.cerrar();
});

test("Formulario público: una institución pide un espacio y recibe su enlace", async () => {
  const p = await pagina("/pedir/", null, (p) => !p.$("#zonaFormulario").classList.contains("hidden"), "formulario listo");
  const f = p.$("#formPedido");
  assert.ok(p.$('select[name="espacio"]').textContent.includes("Cancha 1"));
  const dia = dentroDe(40);
  p.completar(f, {
    institucion_nombre: "Club Atlético Las Pirquitas",
    institucion_tipo: "club",
    solicitante_nombre: "Marta Gómez",
    solicitante_telefono: "0383 15-4567890",
    solicitante_email: "marta@club.test",
    titulo: "Torneo de vóley infantil",
    tipo_evento: "deportivo",
    espacio: ids.cancha,
    fecha_desde: dia,
    hora_inicio: "17:00",
    hora_fin: "21:00",
    asistentes: "150",
    necesidades: ["sillas", "sonido"],
  });
  // La pantalla consulta sola si está libre: se pisa con la escuela de vóley.
  await p.esperar(() => p.$(".disp"), 4000, "aviso de disponibilidad");
  assert.match(p.$(".disp").className, /warn/);
  assert.doesNotMatch(p.texto(".disp"), /Escuela de vóley/, "al público no se le muestran las actividades de otros");
  p.enviar(f);
  await p.esperar(() => !p.$("#zonaListo").classList.contains("hidden"), 6000, "pedido enviado");
  const t = p.texto("#zonaListo");
  assert.match(t, /Recibimos tu pedido N° 1/);
  assert.match(t, /ya había otras actividades/);
  const enlace = p.$("#enlace").textContent;
  assert.match(enlace, /\/seguimiento\/\?c=/);
  ids.codigo = new URL(enlace).searchParams.get("c");
  p.clic("#copiar");
  await pausa(50);
  assert.equal(p.portapapeles.texto, enlace);
  sinErrores(p);
  p.cerrar();
});

test("Seguimiento público: muestra el pedido recibido", async () => {
  const p = await pagina(`/seguimiento/?c=${ids.codigo}`, null, (p) => p.texto("main").includes("Torneo de vóley infantil"));
  assert.match(p.texto("main"), /Recibido/);
  assert.doesNotMatch(p.texto("main"), /Marta|4567890/, "no muestra datos personales");
  sinErrores(p);
  p.cerrar();
  const mal = await pagina(`/seguimiento/?c=noexiste123`, null, (p) => /no (encontramos|existe)/i.test(p.texto("main")), "código inválido");
  sinErrores(mal);
  mal.cerrar();
});

test("Inicio: el pedido nuevo aparece para responder", async () => {
  const p = await pagina("/", admin, (p) => p.texto("main").includes("Torneo de vóley infantil"));
  assert.match(p.texto("main"), /Para responder\s*1/);
  sinErrores(p);
  p.cerrar();
});

test("Pedidos: lista, búsqueda por número y filtros", async () => {
  const p = await pagina("/pedidos/", admin, (p) => p.texto("#lista").includes("Torneo de vóley infantil"));
  assert.match(p.texto("#filtros"), /Abiertos\s*1/);
  const b = p.$("#buscar");
  b.value = "999";
  b.dispatchEvent(new p.window.Event("input"));
  await p.esperar(() => !p.texto("#lista").includes("Torneo"), 4000, "búsqueda sin resultados");
  b.value = "1";
  b.dispatchEvent(new p.window.Event("input"));
  await p.esperar(() => p.texto("#lista").includes("Torneo"), 4000, "búsqueda por número");
  sinErrores(p);
  ids.pedido = p.$("#lista a.fila").getAttribute("href").split("id=")[1];
  p.cerrar();
});

test("Ficha del pedido: evaluar, viable con contraprestación, avisar, convenio y aprobar", async () => {
  const ruta = `/pedidos/ficha/?id=${ids.pedido}`;
  let p = await pagina(ruta, admin, (p) => p.texto("main").includes("Qué hay que hacer ahora"));
  // Muestra con qué se pisa y arma el mensaje para la profe.
  assert.match(p.texto("main"), /Escuela de vóley/);
  assert.match(p.texto("main"), /Profe Ana/);
  const wa = p.$$("a").find((a) => a.textContent.trim() === "WhatsApp");
  assert.ok(wa, "falta el botón de WhatsApp para la profe");
  assert.match(wa.href, /^https:\/\/wa\.me\/5493834123456\?text=/);
  // Aviso a la institución con su teléfono normalizado.
  const waInst = p.boton("Abrir en WhatsApp");
  assert.match(waInst.href, /^https:\/\/wa\.me\/5493834567890\?text=/);

  // 1) Empezar a evaluar.
  p.clic(p.boton("Empezar a evaluar"));
  await p.esperar(() => p.texto(".ficha-cab").includes("En evaluación"), 5000, "en evaluación");

  // 2) Viable: la pantalla pide el motivo del choque (hay una actividad, no frena) y la contraprestación.
  p.clic(p.boton("Se puede (falta convenio)"));
  let m = p.modal();
  const f = m.querySelector("form");
  p.completar(f, { contra_detalle: "", contra_exenta: false });
  p.enviar(f);
  await p.esperar(() => !m.querySelector("[data-error]").classList.contains("hidden"), 4000, "falta contraprestación");
  p.completar(f, { contra_detalle: "Pintar las líneas de la cancha", contra_valor: "50000" });
  p.enviar(f);
  await p.esperar(() => p.texto(".ficha-cab").includes("Viable"), 5000, "viable");
  assert.match(p.texto("main"), /Pintar las líneas de la cancha/);
  assert.match(p.texto("main"), /Falta avisar/);
  assert.match(p.$(".mensaje").textContent, /Pintar las líneas/);
  assert.match(p.$(".mensaje").textContent, /seguimiento\/\?c=/);

  // 3) Ya le avisé.
  p.clic(p.boton("Ya le avisé"));
  await p.esperar(() => p.texto("main").includes("Avisado"), 5000, "avisado");

  // 4) Marcar el taller como avisado.
  const taller = p.$("[data-taller]");
  taller.checked = true;
  taller.dispatchEvent(new p.window.Event("change"));
  await p.esperar(() => p.$("[data-taller]")?.checked && p.$("[data-taller]") !== taller, 5000, "taller avisado");

  // 5) Aprobar sin convenio firmado: la ventana lo exige.
  p.clic(p.boton("Aprobar"));
  m = p.modal();
  p.enviar(m.querySelector("form"));
  await p.esperar(() => /convenio/.test(m.querySelector("[data-error]").textContent), 4000, "pide convenio");
  p.completar(m.querySelector("form"), { convenio_firmado: true });
  p.enviar(m.querySelector("form"));
  await p.esperar(() => p.texto(".ficha-cab").includes("Aprobado"), 5000, "aprobado");
  // Se armaron las tareas de preparación.
  assert.match(p.texto("main"), /Preparación/);
  assert.match(p.texto("main"), /Sillas/);
  assert.match(p.texto("main"), /Limpieza/);
  // Aprobar vuelve a pedir avisar (es una decisión nueva).
  assert.match(p.texto("main"), /Falta avisar/);
  sinErrores(p);
  p.cerrar();

  // Al volver a abrir, el historial tiene todo.
  p = await pagina(ruta, admin, (p) => p.texto("main").includes("Historial"));
  const h = p.texto(".hist");
  assert.match(h, /Aprobado/);
  assert.match(h, /Viable/);
  sinErrores(p);
  p.cerrar();
});

test("Ficha del pedido: tareas, notas internas y entrega de la contraprestación", async () => {
  const p = await pagina(`/pedidos/ficha/?id=${ids.pedido}`, admin, (p) => p.$("[data-tarea]"));
  const s = p.$("[data-tarea]");
  s.value = "hecha";
  s.dispatchEvent(new p.window.Event("change"));
  await p.esperar(() => p.texto("main").match(/Preparación\s*1\//), 5000, "tarea hecha");
  p.$("[data-notas]").value = "Llevar la red nueva";
  p.clic(p.boton("Guardar notas"));
  for (let i = 0; i < 100; i++) {
    const r = await srv.api("GET", `/api/collections/esp_pedidos/records/${ids.pedido}`, { token: admin.token });
    if (r.datos.notas_internas === "Llevar la red nueva") break;
    assert.ok(i < 99, "las notas no se guardaron");
    await pausa(50);
  }
  const ent = p.$('[data-marca="contra_entregada"]');
  ent.checked = true;
  ent.dispatchEvent(new p.window.Event("change"));
  await p.esperar(() => p.texto("main").includes("Entregada el"), 5000, "entregada");
  sinErrores(p);
  p.cerrar();
});

test("Seguimiento público: ya figura aprobado con la contraprestación", async () => {
  const p = await pagina(`/seguimiento/?c=${ids.codigo}`, null, (p) => p.texto("main").includes("Torneo"));
  assert.match(p.texto("main"), /Aprobado/);
  assert.match(p.texto("main"), /Pintar las líneas/);
  assert.doesNotMatch(p.texto("main"), /Llevar la red nueva/, "las notas internas no se ven");
  sinErrores(p);
  p.cerrar();
});

test("Calendario: el evento aprobado aparece en su día, con detalle", async () => {
  const dia = dentroDe(40);
  const p = await pagina(`/calendario/?mes=${dia.slice(0, 7)}`, admin, (p) => p.$(`[data-dia="${dia}"]`)?.textContent.includes("Torneo"));
  p.clic(`[data-dia="${dia}"]`);
  await p.esperar(() => p.texto("#detalle").includes("Torneo de vóley infantil"), 3000, "detalle del día");
  assert.match(p.texto("#detalle"), /Aprobado/);
  // Las actividades fijas aparecen solo si se piden.
  assert.doesNotMatch(p.texto("#detalle"), /Escuela de vóley/);
  const c = p.$("#ver-actividades");
  c.checked = true;
  c.dispatchEvent(new p.window.Event("change"));
  await p.esperar(() => p.texto("#detalle").includes("Escuela de vóley"), 3000, "actividades visibles");
  // Mes siguiente y vuelta.
  p.clic("#despues");
  await pausa(300);
  p.clic("#hoy");
  await p.esperar(() => p.texto("#titulo-mes").toLowerCase().includes(A.hoy().slice(0, 4)), 3000, "volver a hoy");
  sinErrores(p);
  p.cerrar();
});

test("Cargar un pedido a mano y cancelarlo con motivo", async () => {
  const p = await pagina("/pedidos/nuevo/", admin, (p) => !p.$("#formPedido").classList.contains("hidden"));
  const f = p.$("#formPedido");
  p.completar(f, {
    institucion_nombre: "Escuela N° 5",
    institucion_tipo: "escuela_publica",
    solicitante_nombre: "Director Pérez",
    solicitante_telefono: "3834000000",
    titulo: "Acto de fin de año",
    tipo_evento: "escolar",
    espacio: ids.sum,
    fecha_desde: dentroDe(10),
    hora_inicio: "09:00",
    hora_fin: "12:00",
    asistentes: "300",
    pedido_por: "Llamó el ministro",
  });
  p.enviar(f);
  await p.esperar(() => p.redirecciones.some((r) => r.startsWith("/pedidos/ficha/")), 6000, "fue a la ficha");
  sinErrores(p);
  const destino = p.redirecciones.find((r) => r.startsWith("/pedidos/ficha/"));
  p.cerrar();

  const q = await pagina(destino, admin, (p) => p.texto("main").includes("Acto de fin de año"));
  // Escuela pública: se sugiere la contraprestación configurada.
  assert.match(q.texto("main"), /Limpieza del espacio/);
  assert.match(q.texto("main"), /Llamó el ministro/);
  q.clic(q.boton("Cancelar"));
  const m = q.modal();
  q.completar(m.querySelector("form"), { motivo: "La escuela consiguió otro lugar" });
  q.enviar(m.querySelector("form"));
  await q.esperar(() => q.texto(".ficha-cab").includes("Cancelado"), 5000, "cancelado");
  assert.match(q.texto("main"), /Está cerrado/);
  sinErrores(q);
  q.cerrar();
});

test("Bloqueos: se bloquea un día y frena los pedidos de ese día", async () => {
  const p = await pagina("/bloqueos/", admin, (p) => p.texto("#lista").includes("No hay bloqueos"));
  p.clic(p.boton("Bloquear fechas"));
  const m = p.modal();
  const f = m.querySelector("form");
  p.completar(f, { titulo: "Arreglo del piso", desde: dentroDe(50), hasta: dentroDe(52) });
  p.enviar(f);
  await p.esperar(() => /al menos un espacio/.test(m.querySelector("[data-error]").textContent), 3000, "pide espacio");
  p.completar(f, { espacios: [ids.cancha] });
  p.enviar(f);
  await p.esperar(() => p.texto("#lista").includes("Arreglo del piso"), 5000, "bloqueo guardado");
  assert.match(p.texto("#lista"), /todo el día/);
  sinErrores(p);
  p.cerrar();

  const r = await srv.api("POST", "/api/espacios/disponibilidad", {
    cuerpo: { espacio: ids.cancha, fecha_desde: dentroDe(51), hora_inicio: "10:00", hora_fin: "11:00" },
  });
  assert.equal(r.datos.estado, "bloqueada");
});

test("Configuración: plazos, feriados, QR y una persona nueva", async () => {
  const p = await pagina("/configuracion/", admin, (p) => p.$('input[name="dias_anticipacion"]'));
  const f = p.$("#f-param");
  p.completar(f, { dias_anticipacion: "20", lugar_convenio: "Secretaría, de 8 a 13" });
  p.enviar(f);
  await pausa(400);
  let cfg = await srv.api("GET", "/api/collections/esp_config/records", { token: admin.token });
  assert.equal(cfg.datos.items[0].dias_anticipacion, 20);
  assert.equal(cfg.datos.items[0].lugar_convenio, "Secretaría, de 8 a 13");

  // Fuera de rango: no guarda y lo dice.
  p.completar(f, { dias_anticipacion: "999" });
  p.enviar(f);
  await p.esperar(() => !f.querySelector("[data-error]").classList.contains("hidden"), 3000, "error de rango");

  // Formulario y QR.
  assert.equal(p.$("#enlace-form").value, srv.url + "/pedir/");

  // Feriados.
  p.clic('[data-tab="feriados"]');
  p.$("#nuevo-feriado").value = dentroDe(5);
  p.clic("#agregar-feriado");
  p.clic("#guardar-feriados");
  await pausa(400);
  cfg = await srv.api("GET", "/api/collections/esp_config/records", { token: admin.token });
  assert.deepEqual(cfg.datos.items[0].feriados, [dentroDe(5)]);

  // Persona nueva: se muestra la clave una sola vez.
  p.clic('[data-tab="usuarios"]');
  await p.esperar(() => p.texto("#lista-usuarios").includes("Emi Prueba"), 3000, "lista de personas");
  p.clic("#nuevo-usuario");
  const m = p.modal();
  p.completar(m.querySelector("form"), { nombre: "Rita Responsable", email: "rita@prueba.local", rol: "responsable", telefono: "3834111111" });
  p.enviar(m.querySelector("form"));
  await p.esperar(() => p.modal()?.textContent.includes("Clave:"), 5000, "muestra la clave");
  const clave = p.modal().querySelector(".mensaje").textContent.match(/Clave: (\S+)/)[1];
  ids.claveRita = clave;
  assert.equal(clave.length, 12);
  sinErrores(p);
  p.cerrar();

  // Con esa clave puede entrar, y tiene que cambiarla.
  const s = await srv.entrar("rita@prueba.local", clave);
  assert.equal(s.usuario.debe_cambiar_clave, true);
  assert.equal(s.usuario.rol, "responsable");
});

test("Responsable: ve sus espacios y solo lo aprobado; no ve la gestión", async () => {
  // La dirección le asigna la Cancha 1.
  const rita = (await srv.api("GET", `/api/collections/usuarios/records?filter=${encodeURIComponent('email="rita@prueba.local"')}`, { token: admin.token })).datos.items[0];
  await srv.api("PATCH", `/api/collections/esp_espacios/records/${ids.cancha}`, { token: admin.token, cuerpo: { responsables: [rita.id] } });
  const s = await sesionLista(srv, "rita@prueba.local", ids.claveRita);

  const p = await pagina("/", s, (p) => p.texto("main").includes("Cancha 1"));
  assert.doesNotMatch(p.texto("main"), /Acto de fin de año/);
  assert.ok(!p.$('a[href="/pedidos/"]'), "el menú no debería mostrar Pedidos");
  assert.ok(!p.$('a[href="/configuracion/"]'), "el menú no debería mostrar Configuración");
  sinErrores(p);
  p.cerrar();

  // En el calendario ve el evento aprobado de su espacio (está a 40 días).
  const dia = dentroDe(40);
  const cal = await pagina(`/calendario/?mes=${dia.slice(0, 7)}`, s, (p) => p.$(`[data-dia="${dia}"]`)?.textContent.includes("Torneo"));
  sinErrores(cal);
  cal.cerrar();

  const e = await pagina(`/espacios/ficha/?id=${ids.cancha}`, s, (p) => p.texto("main").includes("Escuela de vóley"));
  assert.ok(e.boton("Agregar actividad"), "el responsable puede cargar actividades en su espacio");
  sinErrores(e);
  e.cerrar();
  const o = await pagina(`/espacios/ficha/?id=${ids.sum}`, s, (p) => p.texto("main").includes("Actividades fijas"));
  assert.ok(!o.boton("Agregar actividad"), "pero no en uno ajeno");
  o.cerrar();

  const c = await pagina("/configuracion/", s, (p) => !p.$("#sin-permiso").classList.contains("hidden"));
  sinErrores(c);
  c.cerrar();
});

test("Autoridad: ve el pedido pero sin botones para cambiarlo", async () => {
  await srv.api("POST", "/api/collections/usuarios/records", {
    token: admin.token,
    cuerpo: { email: "guille@prueba.local", password: "autoridad1234", passwordConfirm: "autoridad1234", nombre: "Guillermo", rol: "autoridad", activo: true },
  });
  const s = await sesionLista(srv, "guille@prueba.local", "autoridad1234");
  const p = await pagina(`/pedidos/ficha/?id=${ids.pedido}`, s, (p) => p.texto("main").includes("Torneo de vóley infantil"));
  assert.ok(!p.boton("Editar datos"));
  assert.ok(!p.boton("Cancelar"));
  assert.ok(!p.$("[data-tarea]"));
  assert.ok(!p.boton("Guardar notas"));
  assert.match(p.texto("main"), /Llevar la red nueva/, "las notas sí las ve");
  sinErrores(p);
  p.cerrar();
});

test("Instituciones e historial muestran lo cargado", async () => {
  const p = await pagina("/instituciones/", admin, (p) => p.texto("#lista").includes("Club Atlético Las Pirquitas"));
  p.clic(p.$("#lista [data-id]"));
  await p.esperar(() => p.modal()?.textContent.includes("Últimos pedidos"), 4000, "ficha de la institución");
  sinErrores(p);
  p.cerrar();
  const h = await pagina("/historial/", admin, (p) => p.texto("#lista").includes("Pedido"));
  const sel = h.$("#seccion");
  sel.value = "Bloqueos";
  sel.dispatchEvent(new h.window.Event("change"));
  await h.esperar(() => h.texto("#lista").includes("Arreglo del piso") && !h.texto("#lista").includes("Torneo"), 4000, "filtro por sección");
  sinErrores(h);
  h.cerrar();
});

test("Tareas: la lista de todos muestra las del evento aprobado", async () => {
  const p = await pagina("/tareas/", admin, (p) => p.texto("#lista").length > 0 && !p.texto("#lista").includes("Cargando"));
  const q = p.$("#quien");
  q.value = "todas";
  q.dispatchEvent(new p.window.Event("change"));
  await p.esperar(() => p.texto("#lista").includes("Torneo de vóley infantil"), 4000, "tareas de todos");
  sinErrores(p);
  p.cerrar();
});

test("Equipo: puede cancelar lo aprobado pero no reabrir lo cerrado ni ver la configuración", async () => {
  await srv.api("POST", "/api/collections/usuarios/records", {
    token: admin.token,
    cuerpo: { email: "eva@prueba.local", password: "equipo123456", passwordConfirm: "equipo123456", nombre: "Eva Equipo", rol: "equipo", activo: true },
  });
  const s = await sesionLista(srv, "eva@prueba.local", "equipo123456");
  const lista = (await srv.api("GET", "/api/collections/esp_pedidos/records?sort=numero", { token: admin.token })).datos.items;
  const cancelado = lista.find((x) => x.estado === "cancelado");
  const aprobado = lista.find((x) => x.estado === "aprobado");

  const c = await pagina(`/pedidos/ficha/?id=${cancelado.id}`, s, (p) => p.texto("main").includes("Qué hay que hacer ahora"));
  assert.ok(!c.boton("Reabrir"), "el equipo no reabre");
  assert.match(c.texto("main"), /Solo la dirección lo puede reabrir/);
  sinErrores(c);
  c.cerrar();

  const a = await pagina(`/pedidos/ficha/?id=${aprobado.id}`, s, (p) => p.texto("main").includes("Qué hay que hacer ahora"));
  assert.ok(a.boton("Cancelar"), "el equipo puede cancelar un aprobado");
  assert.ok(!a.boton("Reabrir"));
  sinErrores(a);
  a.cerrar();

  const d = await pagina(`/pedidos/ficha/?id=${cancelado.id}`, admin, (p) => p.texto("main").includes("Qué hay que hacer ahora"));
  assert.ok(d.boton("Reabrir"), "la dirección sí reabre");
  d.clic(d.boton("Reabrir"));
  await d.esperar(() => d.$$("dialog[open]").length >= 1, 3000, "confirmación de reabrir");
  d.cerrar();

  const cfg = await pagina("/configuracion/", s, (p) => !p.$("#sin-permiso").classList.contains("hidden"));
  sinErrores(cfg);
  cfg.cerrar();
});
