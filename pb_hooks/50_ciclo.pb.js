/// <reference path="../pb_data/types.d.ts" />

/** Lo que el sistema hace solo, por horario (horas en UTC: Catamarca es UTC−3). */

// Cada 5 minutos: aprobado → en proceso → finalizado.
cronAdd("espacios_estados", "*/5 * * * *", () => {
  try {
    require(`${__hooks}/lib_ciclo.js`).avanzar($app);
  } catch (err) {
    console.log("[ciclo] no se pudieron avanzar los estados — " + err);
  }
});

// Cada minuto: los correos que están esperando.
cronAdd("espacios_correos", "* * * * *", () => {
  try {
    require(`${__hooks}/lib_correos.js`).despachar($app);
  } catch (err) {
    console.log("[correo] falla al mandar la cola — " + err);
  }
});

// Lunes 6 de la mañana: el resumen de la semana a cada encargado.
cronAdd("espacios_semana", "0 9 * * 1", () => {
  try {
    require(`${__hooks}/lib_semana.js`).mandar($app);
  } catch (err) {
    console.log("[semana] no se pudo mandar el resumen — " + err);
  }
});
