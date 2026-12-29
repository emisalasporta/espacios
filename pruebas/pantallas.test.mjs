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
import { arrancar, ADMIN, SUPER, dentroDe, A } from "./servidor.mjs";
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

test("las páginas no quedan guardadas viejas en el navegador, y lo demás sí", async () => {
  const p = await fetch(srv.url + "/pedir/");
  assert.equal(p.headers.get("cache-control"), "no-cache");
  const js = (await p.text()).match(/\/_astro\/[^"]+\.js/)[0];
  assert.match((await fetch(srv.url + js)).headers.get("cache-control"), /immutable/);
  // Si no cambió, no se vuelve a bajar.
  const otra = await fetch(srv.url + "/pedir/", { headers: { "If-Modified-Since": p.headers.get("last-modified") } });
  assert.equal(otra.status, 304);
});

test("todas las páginas internas abren sin errores (vacías)", async () => {
  for (const ruta of ["/", "/pedidos/", "/calendario/", "/espacios/", "/bloqueos/", "/tareas/", "/semana/", "/actividades/", "/necesidades/", "/instituciones/", "/historial/", "/configuracion/", "/pedidos/nuevo/"]) {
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
  await p.esperar(() => p.modal(), 4000, "ventana");
  const m = p.modal();
  const f = m.querySelector("form");
  // Sin días: lo frena la pantalla.
  p.completar(f, { nombre: "Escuela de vóley", hora_inicio: "18:00", hora_fin: "20:00", responsable_nombre: "Profe Ana", responsable_telefono: "383 4123456" });
  p.enviar(f);
  await p.esperar(() => /al menos un día/.test(m.querySelector("[data-error]").textContent), 3000, "falta día");
  p.completar(f, { dias_semana: ["lun", "mar", "mie", "jue", "vie", "sab", "dom"], area: "escuela_deportiva" });
  p.enviar(f);
  await p.esperar(() => p.texto("main").includes("Escuela de vóley") && !p.modal(), 6000, "actividad guardada");
  assert.match(p.texto("main"), /lunes, martes, miércoles, jueves, viernes, sábados y domingos de 18:00 a 20:00/);
  sinErrores(p);
  p.cerrar();
});

test("Formulario público: una institución pide un espacio y recibe su enlace", async () => {
  const p = await pagina("/pedir/", null, (p) => !p.$("#zonaFormulario").classList.contains("hidden"), "formulario listo");
  const f = p.$("#formPedido");
  assert.ok(p.texto("[data-lista-espacios]").includes("Cancha 1"));
  const dia = dentroDe(40);
  p.completar(f, {
    institucion_nombre: "Club Atlético Las Pirquitas",
    institucion_tipo: "club",
    solicitante_nombre: "Marta Gómez",
    solicitante_telefono: "0383 15-4567890",
    solicitante_email: "marta@club.test",
    titulo: "Torneo de vóley infantil",
    tipo_evento: "deportivo",
    espacios: [ids.cancha],
    fecha_desde: dia,
    hora_inicio: "17:00",
    hora_fin: "21:00",
    asistentes: "150",
    necesidades: ["sillas", "sonido"],
    cobra_entrada: true,
    valor_entrada: "3000",
    acepta_condiciones: true,
  });
  // La pantalla consulta sola si está libre: se pisa con la escuela de vóley.
  await p.esperar(() => p.$(".disp"), 4000, "aviso de disponibilidad");
  assert.match(p.$(".disp").className, /warn/);
  assert.doesNotMatch(p.texto(".disp"), /Escuela de vóley/, "al público no se le muestran las actividades de otros");
  // Sin aceptar las condiciones no sale.
  p.completar(f, { acepta_condiciones: false });
  p.enviar(f);
  await p.esperar(() => !p.$("#errorPedido").classList.contains("hidden"), 3000, "pide aceptar");
  p.completar(f, { acepta_condiciones: true });
  p.enviar(f);
  await p.esperar(() => !p.$("#zonaListo").classList.contains("hidden"), 6000, "pedido enviado");
  const t = p.texto("#zonaListo");
  assert.match(t, /Recibimos tu pedido E-001/);
  assert.match(t, /ya hay otra actividad o pedido/);
  const enlace = p.$("#enlace").textContent;
  assert.match(enlace, /\/seguimiento\/\?c=/);
  ids.codigo = new URL(enlace).searchParams.get("c");
  p.clic("#copiar");
  await pausa(50);
  assert.equal(p.portapapeles.texto, enlace);
  sinErrores(p);
  p.cerrar();
});

test("Formulario público: se puede pedir algo que se repite cada semana", async () => {
  const p = await pagina("/pedir/", null, (p) => !p.$("#zonaFormulario").classList.contains("hidden"), "formulario listo");
  const f = p.$("#formPedido");
  let ini = dentroDe(75);
  while (A.diaSemana(ini) !== "mie") ini = A.sumarDias(ini, 1);
  p.completar(f, {
    institucion_nombre: "Liga del Valle", institucion_tipo: "liga_federacion", solicitante_nombre: "Raúl Vera", solicitante_telefono: "3834222333",
    titulo: "Partidos nocturnos", tipo_evento: "deportivo", espacios: [ids.sum], fecha_desde: ini, hora_inicio: "20:00", asistentes: "40", forma: "corridos", acepta_condiciones: true,
  });
  assert.equal(f.elements.namedItem("hora_fin").value, "22:00", "sugiere dos horas");
  assert.ok(f.elements.namedItem("fecha_hasta").required, "de corrido pide el último día");
  p.completar(f, { forma: "semanal" });
  assert.ok(!f.elements.namedItem("fecha_hasta").required, "una forma reemplaza a la otra");
  assert.ok(f.querySelector('[name="dias_semana"][value="mie"]').checked, "viene marcado el día de la primera fecha");
  p.enviar(f);
  await p.esperar(() => !p.$("#errorPedido").classList.contains("hidden"), 3000, "pide hasta cuándo");
  p.completar(f, { repite_hasta: A.sumarDias(ini, 100) });
  p.enviar(f);
  await p.esperar(() => !p.$("#zonaListo").classList.contains("hidden"), 6000, "pedido enviado");
  // No dejó correo: se le dice que se le avisa por teléfono.
  assert.match(p.texto("#zonaListo"), /por teléfono o por WhatsApp/);
  assert.doesNotMatch(p.texto("#zonaListo"), /correo/);
  const cod = new URL(p.$("#enlace").textContent).searchParams.get("c");
  sinErrores(p);
  p.cerrar();
  const s = await pagina(`/seguimiento/?c=${cod}`, null, (p) => p.texto("main").includes("Partidos nocturnos"));
  assert.match(s.texto("main"), /los miércoles, del miércoles/);
  s.cerrar();
  // Se borra para no mezclarlo con lo que sigue.
  const l = await srv.api("GET", `/api/collections/esp_pedidos/records?filter=${encodeURIComponent(`codigo='${cod}'`)}`, { token: admin.token });
  await srv.api("DELETE", `/api/collections/esp_pedidos/records/${l.datos.items[0].id}`, { token: admin.token });
});

test("Varios espacios y días sueltos: se piden, se ven y se editan", async () => {
  const p = await pagina("/pedir/", null, (p) => !p.$("#zonaFormulario").classList.contains("hidden"), "formulario listo");
  const f = p.$("#formPedido");
  let lun = dentroDe(75);
  while (A.diaSemana(lun) !== "lun") lun = A.sumarDias(lun, 1);
  const mie = A.sumarDias(lun, 2);
  assert.ok(p.$("[data-en-cada]").classList.contains("hidden"), "con un espacio no se pregunta de más");
  p.enviar(f);
  await p.esperar(() => !p.$("#errorPedido").classList.contains("hidden"), 3000, "falta el espacio");
  assert.match(p.texto("#errorPedido"), /«Espacios»/);
  p.completar(f, {
    institucion_nombre: "Liga del Valle", institucion_tipo: "liga_federacion", solicitante_nombre: "Raúl Vera", solicitante_telefono: "3834222333", solicitante_email: "raul@liga.test",
    titulo: "Encuentro doble", tipo_evento: "evaluaciones", espacios: [ids.cancha, ids.sum], forma: "sueltos", fecha_desde: mie, hora_inicio: "09:00", asistentes: "40", acepta_condiciones: true,
  });
  // El segundo día arranca con el horario del primero.
  const extra = p.$("[data-suelto]");
  const hora = extra.querySelector('[name="suelto_desde"]');
  assert.ok(!p.$("[data-en-cada]").classList.contains("hidden"));
  p.clic("[data-quitar-suelto]");
  p.clic("[data-sumar-suelto]");
  const otro = p.$("[data-suelto]");
  assert.notEqual(otro, extra);
  assert.equal(hora.value, "09:00", "el horario del primero pasa a los que no tienen");
  assert.equal(otro.querySelector('[name="suelto_desde"]').value, "09:00");
  p.completar(otro, { suelto_fecha: lun, suelto_desde: "10:00", suelto_hasta: "12:00" });
  const uso = p.$(`[data-uso="${ids.sum}"]`);
  p.completar(uso, { uso_que: "Charla", uso_otro: true });
  assert.equal(uso.querySelector('[name="uso_desde"]').value, "09:00");
  p.completar(uso, { uso_desde: "15:00", uso_hasta: "16:00" });
  await p.esperar(() => p.$(".disp"), 4000, "aviso de disponibilidad");
  p.enviar(f);
  await pausa(300);
  assert.equal(p.$("#errorPedido").classList.contains("hidden") ? "" : p.texto("#errorPedido"), "");
  await p.esperar(() => !p.$("#zonaListo").classList.contains("hidden"), 6000, "pedido enviado");
  const cod = new URL(p.$("#enlace").textContent).searchParams.get("c");
  sinErrores(p);
  p.cerrar();

  const s = await pagina(`/seguimiento/?c=${cod}`, null, (p) => p.texto("main").includes("Encuentro doble"));
  assert.match(s.texto("main"), /el lunes \d\d\/\d\d de 10:00 a 12:00 y el miércoles \d\d\/\d\d de 09:00 a 11:00/);
  assert.match(s.texto("main"), /Charla, de 15:00 a 16:00/);
  s.cerrar();

  const l = await srv.api("GET", `/api/collections/esp_pedidos/records?filter=${encodeURIComponent(`codigo='${cod}'`)}`, { token: admin.token });
  const id = l.datos.items[0].id;
  assert.deepEqual([l.datos.items[0].espacios.length, l.datos.items[0].fechas.length], [2, 2]);

  // Se edita: de sueltos a corridos, sacando el martes, y en un solo espacio.
  const q = await pagina(`/pedidos/ficha/?id=${id}`, admin, (p) => p.texto("main").includes("Encuentro doble"));
  assert.match(q.texto(".ficha-cab"), /Cancha 1 y SUM|SUM y Cancha 1/);
  assert.match(q.texto("main"), /En cada espacio/);
  q.clic("[data-editar]");
  await q.esperar(() => q.modal(), 3000, "ventana de editar");
  const m = q.modal().querySelector("form");
  assert.equal(m.querySelector('[name="forma"]:checked').value, "sueltos");
  assert.equal(m.querySelectorAll("[data-suelto]").length, 1);
  assert.equal(m.querySelector(`[data-uso="${ids.sum}"] [name="uso_que"]`).value, "Charla");
  q.completar(m, { forma: "corridos", fecha_desde: lun, fecha_hasta: A.sumarDias(lun, 4) });
  const sacar = m.querySelector("[data-elegir-sacar]");
  assert.equal(sacar.options.length, 6, "cinco días para elegir");
  sacar.value = A.sumarDias(lun, 1);
  sacar.dispatchEvent(new q.window.Event("change", { bubbles: true }));
  assert.match(m.querySelector("[data-sacados]").textContent, /Sin el martes/);
  const sum = m.querySelector(`[name="espacios"][value="${ids.sum}"]`);
  sum.checked = false;
  sum.dispatchEvent(new q.window.Event("change", { bubbles: true }));
  q.enviar(m);
  await q.esperar(() => /menos el martes/.test(q.texto(".ficha-cab")), 5000, "cambio guardado");
  const r = (await srv.api("GET", `/api/collections/esp_pedidos/records/${id}`, { token: admin.token })).datos;
  assert.deepEqual([r.espacios, r.fechas, r.usos, r.sin_fechas], [[ids.cancha], [], [], [A.sumarDias(lun, 1)]]);
  // Y a todas las semanas sin decir qué días: lo pide.
  q.clic("[data-editar]");
  await q.esperar(() => q.modal(), 3000, "ventana de editar otra vez");
  const m2 = q.modal().querySelector("form");
  assert.equal(m2.querySelectorAll("[data-sacado]").length, 1, "recuerda el día sacado");
  sinErrores(q);
  q.cerrar();
  await srv.api("DELETE", `/api/collections/esp_pedidos/records/${id}`, { token: admin.token });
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
  b.value = "E-001";
  b.dispatchEvent(new p.window.Event("input"));
  await p.esperar(() => p.texto("#lista").includes("Torneo"), 4000, "búsqueda por código");
  sinErrores(p);
  ids.pedido = p.$("#lista a.fila").getAttribute("href").split("id=")[1];
  p.cerrar();
});

test("Necesidades: se anota lo que falta en la sede y en el depósito", async () => {
  await srv.api("PATCH", `/api/collections/esp_espacios/records/${ids.cancha}`, { token: admin.token, cuerpo: { valor_hora: 20000 } });
  const p = await pagina("/necesidades/", admin, (p) => p.texto("#lista").includes("Todavía no hay nada cargado"));
  for (const n of [
    { nombre: "Canilla del vestuario", clase: "variable", cantidad: "1", valor: "15000" },
    { nombre: "Lavandina", clase: "fija", prioridad: "alta", cantidad: "10", valor: "3000" },
  ]) {
    p.clic("#nueva");
    const f = p.modal().querySelector("form");
    p.completar(f, { clase: n.clase });
    p.completar(f, n);
    p.enviar(f);
    await p.esperar(() => p.texto("#lista").includes(n.nombre) && !p.modal(), 5000, n.nombre);
  }
  assert.match(p.texto("#lista"), /Canilla del vestuario.*Hace falta ya.*Lavandina.*Prioridad alta/);
  sinErrores(p);
  p.cerrar();
});

test("Ficha del pedido: evaluar, definir la contraprestación, aprobar y avisar", async () => {
  const ruta = `/pedidos/ficha/?id=${ids.pedido}`;
  let p = await pagina(ruta, admin, (p) => p.texto("main").includes("Qué hay que hacer ahora"));
  // Muestra con qué se pisa y arma el mensaje para la profe.
  assert.match(p.texto("main"), /Escuela de vóley/);
  assert.match(p.texto("main"), /Profe Ana/);
  const wa = p.$$("a").filter((a) => a.textContent.trim() === "WhatsApp").map((a) => a.href);
  assert.ok(wa.some((h) => /^https:\/\/wa\.me\/5493834123456\?text=/.test(h)), "falta el WhatsApp para la profe");
  assert.ok(wa.some((h) => /^https:\/\/wa\.me\/5493834567890\?text=/.test(h)), "falta el WhatsApp para la institución");

  // 1) Empezar a evaluar.
  p.clic(p.boton("Empezar a evaluar"));
  await p.esperar(() => p.texto(".ficha-cab").includes("En evaluación"), 5000, "en evaluación");

  // 2) Aprobar: entra en el calendario y aparece el control de cumplimiento.
  p.clic(p.boton("Aprobar"));
  p.enviar(p.modal().querySelector("form"));
  await p.esperar(() => p.texto(".ficha-cab").includes("Aprobado"), 5000, "aprobado");
  assert.match(p.texto("main"), /Comodato firmado\s*hasta el/);
  assert.match(p.texto("main"), /Seguro presentado\s*hasta el/);
  assert.match(p.texto("main"), /Falta definir qué se pide/);
  assert.match(p.texto("main"), /Preparación/);
  assert.match(p.texto("main"), /Sillas/);
  assert.match(p.texto("main"), /Falta avisar/);
  assert.match(p.$(".mensaje").textContent, /Firmar el comodato/);
  assert.match(p.$(".mensaje").textContent, /seguimiento\/\?c=/);

  // 3) Qué se pide: la pantalla hace la cuenta (4 h a $ 20.000, la mitad) y propone.
  p.clic(p.boton("Definir"));
  await p.esperar(() => p.modal()?.textContent.includes("Canilla del vestuario"), 5000, "lista de necesidades");
  let m = p.modal();
  assert.match(m.textContent.replace(/\s+/g, " "), /4 horas a \$\s?20\.000: \$\s?80\.000.*50 %.*\$\s?40\.000/);
  p.clic(m.querySelector("[data-proponer]"));
  const cant = [...m.querySelectorAll(".elegible.si")].map((x) => x.querySelector("b").textContent + " " + x.querySelector("[data-cantidad]").value);
  assert.deepEqual(cant, ["Canilla del vestuario 1", "Lavandina 8"]);
  p.enviar(m.querySelector("form"));
  await p.esperar(() => p.texto("main").includes("8 × Lavandina"), 5000, "contraprestación guardada");
  assert.doesNotMatch(p.$(".mensaje").textContent, /Lavandina|Canilla/, "a la institución no se le escribe qué se pide");

  // 4) Avisar y marcar el taller.
  p.clic(p.boton("Ya le avisé"));
  await p.esperar(() => p.texto("main").includes("Avisado"), 5000, "avisado");
  const taller = p.$("[data-taller]");
  taller.checked = true;
  taller.dispatchEvent(new p.window.Event("change"));
  await p.esperar(() => p.$("[data-taller]")?.checked && p.$("[data-taller]") !== taller, 5000, "taller avisado");

  // 5) Firma el comodato y trae el seguro.
  for (const marca of ["convenio_firmado", "seguro_presentado"]) {
    const c = p.$(`[data-marca="${marca}"]`);
    c.checked = true;
    c.dispatchEvent(new p.window.Event("change"));
    await p.esperar(() => p.$(`[data-marca="${marca}"]`)?.checked && p.$(`[data-marca="${marca}"]`) !== c, 5000, marca);
  }
  sinErrores(p);
  p.cerrar();

  p = await pagina(ruta, admin, (p) => p.texto("main").includes("Historial"));
  assert.match(p.texto(".hist"), /Aprobado/i);
  assert.match(p.texto(".hist"), /evaluación/i);
  sinErrores(p);
  p.cerrar();
});

test("El comodato se imprime con los datos, sin decir qué se pide a cambio", async () => {
  const p = await pagina(`/imprimir/?tipo=comodato&id=${ids.pedido}`, admin, (p) => !p.$("#imprimir").disabled);
  const t = p.texto("#hoja");
  assert.match(t, /E-001/);
  assert.match(t, /Club Atlético Las Pirquitas/);
  assert.match(t, /Marta Gómez/);
  assert.match(t, /Cancha 1/);
  assert.match(t, /de 17:00 a 21:00/);
  assert.doesNotMatch(t, /\{|\}|undefined|null|Lavandina/);
  assert.match(p.texto("#barra"), /sin revisar por el área legal/);
  sinErrores(p);
  p.cerrar();
  // La constancia no se da antes de tiempo.
  const c = await pagina(`/imprimir/?tipo=constancia&id=${ids.pedido}`, admin, (p) => /cuando el evento está completado/.test(p.texto("#hoja")));
  assert.ok(c.$("#imprimir").disabled);
  c.cerrar();
  const k = await pagina(`/imprimir/?tipo=cartel`, admin, (p) => p.$("#hoja svg"));
  assert.match(k.texto("#hoja"), /127\.0\.0\.1:\d+\/pedir/);
  sinErrores(k);
  k.cerrar();
});

test("Ficha del pedido: tareas, notas internas y contraprestación recibida", async () => {
  const p = await pagina(`/pedidos/ficha/?id=${ids.pedido}`, admin, (p) => p.$("[data-tarea]"));
  const s = p.$("[data-tarea]");
  s.checked = true;
  s.dispatchEvent(new p.window.Event("change"));
  await p.esperar(() => p.texto("main").match(/Preparación\s*1 de/), 5000, "tarea hecha");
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
  await p.esperar(() => p.texto("main").includes("recibida el"), 5000, "recibida");
  sinErrores(p);
  p.cerrar();

  // Queda anotado qué trajeron, y lo que hacía falta ya figura cubierto.
  const n = await pagina("/necesidades/", admin, (p) => p.texto("#lista").includes("Lavandina"));
  assert.match(n.texto("#lista"), /Ya cubiertas \(1\)/);
  n.clic(n.$('#vista [data-v]:not([data-v="faltan"])'));
  await n.esperar(() => /8 × Lavandina.*Club Atlético Las Pirquitas/.test(n.texto("#lista")), 3000, "lo que trajeron");
  sinErrores(n);
  n.cerrar();
});

test("Seguimiento público: figura aprobado, sin nada interno", async () => {
  const p = await pagina(`/seguimiento/?c=${ids.codigo}`, null, (p) => p.texto("main").includes("Torneo"));
  assert.match(p.texto("main"), /Aprobado/);
  assert.doesNotMatch(p.texto("main"), /Lavandina|Canilla|Llevar la red nueva/, "ni notas internas ni qué se pidió");
  sinErrores(p);
  p.cerrar();
});

test("Semana: el evento aparece en la semana de su sede, listo para copiar", async () => {
  const dia = dentroDe(40);
  const p = await pagina(`/semana/?desde=${dia}`, admin, (p) => p.texto("#sedes").includes("Torneo de vóley infantil"));
  assert.match(p.texto("#sedes"), /Escuela de vóley.*Se suspende el/);
  p.clic("#copiar");
  await pausa(50);
  assert.match(p.portapapeles.texto, /Polideportivo Capital/);
  assert.match(p.portapapeles.texto, /17:00 a 21:00/);
  assert.doesNotMatch(p.portapapeles.texto, /4567890|Lavandina/, "sin teléfonos ni contraprestaciones");
  sinErrores(p);
  p.cerrar();
  const a = await pagina("/actividades/", admin, (p) => p.texto("#lista").includes("Escuela de vóley"));
  sinErrores(a);
  a.cerrar();
});

test("Calendario: el evento aprobado aparece en su día, con detalle", async () => {
  const dia = dentroDe(40);
  const p = await pagina(`/calendario/?mes=${dia.slice(0, 7)}`, admin, (p) => p.$(`[data-dia="${dia}"]`)?.textContent.includes("Torneo"));
  p.clic(`[data-dia="${dia}"]`);
  await p.esperar(() => p.texto("#detalle").includes("Torneo de vóley infantil"), 3000, "detalle del día");
  assert.match(p.texto("#detalle"), /Aprobado/);
  // Las actividades fijas se ven de entrada (si no, parece libre) y se pueden esconder.
  assert.match(p.texto("#detalle"), /Escuela de vóley/);
  const c = p.$("#ver-actividades");
  c.checked = false;
  c.dispatchEvent(new p.window.Event("change"));
  await p.esperar(() => !p.texto("#detalle").includes("Escuela de vóley"), 3000, "actividades escondidas");
  // Mes siguiente y vuelta.
  p.clic("#despues");
  await pausa(300);
  p.clic("#hoy");
  await p.esperar(() => p.texto("#titulo-mes").toLowerCase().includes(A.hoy().slice(0, 4)), 3000, "volver a hoy");
  sinErrores(p);
  p.cerrar();
});

test("Cargar un pedido a mano y marcarlo inviable: no se escribe, se llama", async () => {
  const p = await pagina("/pedidos/nuevo/", admin, (p) => !p.$("#formPedido").classList.contains("hidden"));
  const f = p.$("#formPedido");
  p.completar(f, {
    institucion_nombre: "Escuela N° 5",
    institucion_tipo: "escuela_publica",
    solicitante_nombre: "Director Pérez",
    solicitante_telefono: "3834000000",
    titulo: "Acto de fin de año",
    tipo_evento: "escolar",
    espacios: [ids.sum],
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
  assert.match(q.texto("main"), /Llamó el ministro/);
  assert.match(q.texto("main"), /supera las 200/);
  q.clic(q.boton("No se puede"));
  const m = q.modal();
  q.completar(m.querySelector("form"), { motivo: "Ese día hay otro evento", alternativa: "El domingo" });
  q.enviar(m.querySelector("form"));
  await q.esperar(() => q.texto(".ficha-cab").includes("Inviable"), 5000, "inviable");
  assert.match(q.texto("main"), /Falta llamar a la institución por teléfono/);
  assert.ok(!q.$(".mensaje"), "no hay mensaje escrito para un inviable");
  assert.match(q.$('a[href^="tel:"].btn').textContent, /Llamar a Director Pérez/);
  sinErrores(q);
  // Queda de alerta en el Inicio hasta que se lo llama.
  let i = await pagina("/", admin, (p) => p.texto("#paneles").includes("Llamar por teléfono"));
  assert.match(i.texto("#paneles"), /Acto de fin de año/);
  i.cerrar();
  q.clic(q.boton("Ya lo llamé"));
  await q.esperar(() => q.texto("main").includes("Ya se llamó"), 5000, "llamado");
  q.cerrar();
  i = await pagina("/", admin, (p) => !p.texto("#paneles").includes("Cargando"));
  assert.doesNotMatch(i.texto("#paneles"), /Llamar por teléfono/);
  sinErrores(i);
  i.cerrar();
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

  // Qué se puede pedir, y las condiciones.
  p.clic('[data-tab="listas"]');
  const tocar = (el) => el.dispatchEvent(new p.window.Event("input", { bubbles: true }));
  const fn = p.$('[data-lista="necesidades"]');
  assert.ok(fn.querySelector("[type=submit]").disabled, "sin cambios no hay nada que guardar");
  const sillas = fn.querySelector('[data-clave="sillas"] input[type=checkbox]');
  sillas.checked = false;
  tocar(sillas);
  fn.querySelector("[data-sumar]").click();
  const nueva = fn.querySelector('[data-clave=""] input[type=text]');
  nueva.value = "Marcador electrónico";
  tocar(nueva);
  p.enviar(fn);
  await p.esperar(() => fn.querySelector('[data-clave="marcador_electronico"]'), 3000, "lista de necesidades guardada");
  // Un tipo de actividad nuevo queda antes de «Otro» y llega al formulario público.
  const ft = p.$('[data-lista="tipo_evento"]');
  assert.ok([...ft.querySelectorAll("input[type=text]")].some((i) => i.value === "Evaluaciones"));
  ft.querySelector("[data-sumar]").click();
  const clinica = ft.querySelector('[data-clave=""] input[type=text]');
  clinica.value = "Clínica deportiva";
  tocar(clinica);
  ft.querySelector('[data-clave="deportivo"] [data-bajar]').click();
  p.enviar(ft);
  await p.esperar(() => ft.querySelector('[data-clave="clinica_deportiva"]'), 3000, "tipos guardados");
  const orden = [...ft.querySelectorAll("input[type=text]")].map((i) => i.value);
  assert.deepEqual([orden[0], orden[1], ...orden.slice(-2)], ["Escolar", "Deportivo", "Clínica deportiva", "Otro"]);
  const publico = await pagina("/pedir/", null, (p) => !p.$("#zonaFormulario").classList.contains("hidden"));
  assert.deepEqual([...publico.$('[name="tipo_evento"]').options].slice(1).map((o) => o.textContent), orden);
  publico.cerrar();
  // Lo que ya se usó no se puede quitar, y lo dice.
  ft.querySelector('[data-clave="deportivo"] [data-quitar]').click();
  p.enviar(ft);
  await p.esperar(() => /«Deportivo» ya se usó/.test(ft.querySelector("[data-error]").textContent), 3000, "explica que está en uso");
  // Un tipo de institución nuevo ya tiene su renglón de porcentaje.
  const fi = p.$('[data-lista="tipo_institucion"]');
  fi.querySelector("[data-sumar]").click();
  const biblio = fi.querySelector('[data-clave=""] input[type=text]');
  biblio.value = "Biblioteca";
  tocar(biblio);
  p.enviar(fi);
  await p.esperar(() => p.$('#f-sug [name="pct_biblioteca"]'), 3000, "porcentaje del tipo nuevo");
  const pub = await srv.api("GET", "/api/espacios/publico");
  const nombres = pub.datos.necesidades.map((n) => n.nombre);
  assert.ok(nombres.includes("Marcador electrónico") && !nombres.includes("Sillas"), "el formulario ofrece lo que quedó tildado: " + nombres);

  // Comodato, correos y porcentaje.
  p.completar(p.$("#f-com"), { comodato_revisado: true });
  p.enviar(p.$("#f-com"));
  await p.esperar(() => p.$("#com-aviso").classList.contains("hidden"), 3000, "comodato guardado");
  p.completar(p.$("#f-cor"), { correo_avisos: "mesa@prueba.local", resumen_semanal: true });
  p.enviar(p.$("#f-cor"));
  await pausa(300);
  p.completar(p.$("#f-sug"), { porcentaje_contra: "40" });
  p.enviar(p.$("#f-sug"));
  await pausa(500);
  cfg = await srv.api("GET", "/api/collections/esp_config/records", { token: admin.token });
  assert.equal(cfg.datos.items[0].comodato_revisado, true);
  assert.equal(cfg.datos.items[0].correo_avisos, "mesa@prueba.local");
  assert.equal(cfg.datos.items[0].porcentaje_contra, 40);
  assert.match(p.texto("#cor-estado"), /El correo automático está apagado/);

  // Feriados.
  const antes = cfg.datos.items[0].feriados;
  p.clic('[data-tab="feriados"]');
  p.$("#nuevo-feriado").value = dentroDe(5);
  p.clic("#agregar-feriado");
  p.clic("#guardar-feriados");
  await pausa(400);
  cfg = await srv.api("GET", "/api/collections/esp_config/records", { token: admin.token });
  assert.deepEqual(cfg.datos.items[0].feriados, [...new Set([...antes, dentroDe(5)])].sort());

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
  assert.ok(!p.$('a[href="/pedidos/"]'), "el menú no debería mostrar Eventos");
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
  assert.ok(!p.boton("No se hace"));
  assert.ok(!p.$("[data-tarea]"));
  assert.ok(!p.$("[data-marca]"));
  assert.ok(!p.boton("Guardar notas"));
  assert.match(p.texto("main"), /Llevar la red nueva/, "las notas sí las ve");
  sinErrores(p);
  p.cerrar();
});

test("Instituciones e historial muestran lo cargado", async () => {
  const p = await pagina("/instituciones/", admin, (p) => p.texto("#lista").includes("Club Atlético Las Pirquitas"));
  p.clic(p.$("#lista [data-id]"));
  await p.esperar(() => p.modal()?.textContent.includes("Últimos eventos"), 4000, "ficha de la institución");
  sinErrores(p);
  p.cerrar();
  const h = await pagina("/historial/", admin, (p) => p.texto("#lista").includes("Evento"));
  const sel = h.$("#seccion");
  sel.value = "Bloqueos";
  sel.dispatchEvent(new h.window.Event("change"));
  await h.esperar(() => h.texto("#lista").includes("Arreglo del piso") && !h.texto("#lista").includes("Torneo"), 4000, "filtro por sección");
  sinErrores(h);
  h.cerrar();
});

test("Tareas: el tablero muestra las del evento y se mueven de columna", async () => {
  const p = await pagina("/tareas/", admin, (p) => p.texto("#tablero").includes("Torneo de vóley infantil"));
  assert.equal(p.$$(".columna").length, 3);
  const t = p.$('[data-columna="por_hacer"] .tarjeta');
  const id = t.dataset.id;
  t.dispatchEvent(new p.window.Event("dragstart", { bubbles: true }));
  p.$('[data-columna="en_proceso"]').dispatchEvent(new p.window.Event("drop", { bubbles: true, cancelable: true }));
  await p.esperar(() => p.$(`[data-columna="en_proceso"] [data-id="${id}"]`), 3000, "tarjeta movida");
  await pausa(200);
  const r = await srv.api("GET", `/api/collections/esp_tareas/records/${id}`, { token: admin.token });
  assert.equal(r.datos.estado, "en_proceso");
  sinErrores(p);
  p.cerrar();
});

const persona = async (email, clave, nombre, rol) => {
  await srv.api("POST", "/api/collections/usuarios/records", { token: admin.token, cuerpo: { email, password: clave, passwordConfirm: clave, nombre, rol, activo: true } });
  return sesionLista(srv, email, clave);
};

test("Equipo: puede bajar lo aprobado pero no reabrir ni ver la configuración", async () => {
  const s = await persona("eva@prueba.local", "equipo123456", "Eva Equipo", "equipo");
  const lista = (await srv.api("GET", "/api/collections/esp_pedidos/records?sort=numero", { token: admin.token })).datos.items;
  const inviable = lista.find((x) => x.estado === "inviable");
  const aprobado = lista.find((x) => x.estado === "aprobado");

  const c = await pagina(`/pedidos/ficha/?id=${inviable.id}`, s, (p) => p.texto("main").includes("Qué hay que hacer ahora"));
  assert.ok(!c.boton("Reabrir"), "el equipo no reabre");
  sinErrores(c);
  c.cerrar();

  const a = await pagina(`/pedidos/ficha/?id=${aprobado.id}`, s, (p) => p.texto("main").includes("Qué hay que hacer ahora"));
  assert.ok(a.boton("No se hace"), "el equipo puede bajar un aprobado");
  assert.ok(!a.boton("Reabrir"));
  sinErrores(a);
  a.cerrar();

  const d = await pagina(`/pedidos/ficha/?id=${inviable.id}`, admin, (p) => p.texto("main").includes("Qué hay que hacer ahora"));
  assert.ok(d.boton("Reabrir"), "la dirección sí reabre");
  d.clic(d.boton("Reabrir"));
  await d.esperar(() => d.$$("dialog[open]").length >= 1, 3000, "confirmación de reabrir");
  d.cerrar();

  const cfg = await pagina("/configuracion/", s, (p) => !p.$("#sin-permiso").classList.contains("hidden"));
  sinErrores(cfg);
  cfg.cerrar();
});

test("Mesa de entrada: carga pedidos y ve cómo van, sin contraprestaciones ni necesidades", async () => {
  const s = await persona("mesa@prueba.local", "mesa12345678", "Mica Mesa", "mesa");
  const p = await pagina("/", s, (p) => p.texto("#paneles").includes("Últimos eventos"));
  assert.ok(p.boton("Cargar evento o actividad"));
  assert.ok(p.$('.sidebar a[href="/pedidos/"]'));
  for (const r of ["/necesidades/", "/configuracion/", "/historial/"]) assert.ok(!p.$(`.sidebar a[href="${r}"]`), "el menú de la mesa no muestra " + r);
  sinErrores(p);
  p.cerrar();

  const f = await pagina(`/pedidos/ficha/?id=${ids.pedido}`, s, (p) => p.texto("main").includes("Torneo de vóley infantil"));
  assert.doesNotMatch(f.texto("main"), /Lavandina|Llevar la red nueva|Contraprestación/, "la mesa no ve qué se pide a cambio ni las notas");
  assert.ok(!f.boton("No se hace") && !f.boton("Editar datos"));
  assert.ok(f.boton("Imprimir"), "sí puede imprimir el comodato");
  sinErrores(f);
  f.cerrar();

  const n = await pagina("/pedidos/nuevo/", s, (p) => !p.$("#formPedido").classList.contains("hidden"));
  n.completar(n.$("#formPedido"), {
    institucion_nombre: "Club Sur", institucion_tipo: "club", solicitante_nombre: "Leo Paz", solicitante_telefono: "3834555555",
    titulo: "Encuentro de newcom", tipo_evento: "deportivo", espacios: [ids.sum], fecha_desde: dentroDe(45), hora_inicio: "10:00", hora_fin: "13:00", asistentes: "60",
  });
  n.enviar(n.$("#formPedido"));
  await n.esperar(() => n.redirecciones.some((r) => r.startsWith("/pedidos/ficha/")), 6000, "la mesa cargó el pedido");
  sinErrores(n);
  n.cerrar();
});

test("El ciclo se cierra: evento hecho, espacio devuelto, completado y constancia", async () => {
  const s = await srv.api("POST", "/api/collections/_superusers/auth-with-password", { cuerpo: { identity: SUPER.email, password: SUPER.clave } });
  assert.equal(s.status, 200);
  // Se adelanta el calendario moviendo el evento a ayer (la fecha solo la puede tocar la prueba).
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(join(srv.dir, "data.db"));
  db.exec("PRAGMA busy_timeout = 3000");
  db.prepare("UPDATE esp_pedidos SET fecha_desde = ?, fecha_hasta = ? WHERE id = ?").run(dentroDe(-1), dentroDe(-1), ids.pedido);
  db.close();
  await srv.correrTarea("espacios_estados");

  const p = await pagina(`/pedidos/ficha/?id=${ids.pedido}`, admin, (p) => p.texto(".ficha-cab").includes("Finalizado"));
  assert.match(p.texto("main"), /Para completarlo falta anotar cómo quedó el espacio/);
  p.clic(p.boton("Anotar"));
  p.enviar(p.modal().querySelector("form"));
  await p.esperar(() => p.texto("main").includes("ya se puede completar"), 5000, "devuelto");
  p.clic(p.boton("Completar"));
  await p.esperar(() => p.texto(".ficha-cab").includes("Completado"), 5000, "completado");
  assert.ok(p.boton("Imprimir la constancia"));
  sinErrores(p);
  p.cerrar();
  const c = await pagina(`/imprimir/?tipo=constancia&id=${ids.pedido}`, admin, (p) => !p.$("#imprimir").disabled);
  assert.match(c.texto("#hoja"), /CONSTANCIA DE CUMPLIMIENTO.*Club Atlético Las Pirquitas/);
  assert.doesNotMatch(c.texto("#hoja"), /Lavandina|Canilla/);
  sinErrores(c);
  c.cerrar();
});

test("El equipo lee siempre «evento»; Eventos y Actividades fijas van juntos en el menú", async () => {
  const historia = await srv.api("GET", "/api/collections/esp_historial/records?perPage=200", { token: admin.token });
  for (const h of historia.datos.items) assert.doesNotMatch(h.resumen, /\bpedidos?\b/i, h.resumen);
  for (const ruta of ["/", "/pedidos/", "/pedidos/nuevo/", `/pedidos/ficha/?id=${ids.pedido}`, "/calendario/", "/semana/", "/tareas/", "/espacios/", `/espacios/ficha/?id=${ids.cancha}`, "/actividades/", "/bloqueos/", "/necesidades/", "/instituciones/", "/historial/", "/configuracion/"]) {
    const p = await pagina(ruta, admin, (p) => p.$(".sidebar .count") && ![...p.$$("main *")].some((e) => !e.children.length && /^Cargando…$/.test(e.textContent.trim()) && !e.closest(".hidden")), ruta);
    await new Promise((r) => setTimeout(r, 250));
    const menu = [...p.$$(".sidebar .nav a")].map((a) => a.textContent.trim().replace(/\s+\d+$/, ""));
    assert.deepEqual(menu.slice(0, 3), ["Inicio", "Eventos", "Actividades fijas"], ruta);
    assert.match(p.document.title + p.texto(".topbar"), /^(?!.*\bpedidos?\b)/i, ruta);
    // Lo que se le manda a la institución sí dice «pedido»; «Otros pedidos» es una opción de lo que necesitan.
    p.$$(".mensaje, script, style, textarea").forEach((e) => e.remove());
    const dice = p.texto("main").replace(/Otros pedidos/g, "").match(/.{0,40}\bpedidos?\b.{0,40}/i);
    assert.equal(dice, null, `${ruta}: ${dice}`);
    p.cerrar();
  }
  const publico = await pagina("/pedir/", null, (p) => !p.$("#zonaFormulario").classList.contains("hidden"));
  assert.match(publico.texto("main"), /Mandar el pedido/);
  publico.cerrar();
});
