/// <reference path="../pb_data/types.d.ts" />

/**
 * Lo que el sistema acomoda solo cada vez que arranca en el servidor:
 * superusuario, dirección pública, copias de seguridad y el primer
 * administrador. Todo sale de las variables de entorno de Dokploy (ver
 * lib_arranque.js). Sin variables no se toca nada.
 */
onBootstrap((e) => {
  e.next();
  const hayAlgo =
    $os.getenv("ESPACIOS_SUPER_EMAIL") || $os.getenv("ESPACIOS_URL") ||
    $os.getenv("ESPACIOS_ADMIN_EMAIL") || $os.getenv("RESPALDO_S3_BUCKET") || $os.getenv("CORREO_SERVIDOR");
  if (!hayAlgo) return;
  try {
    e.app.runAllMigrations();
    require(`${__hooks}/lib_arranque.js`).aplicar(e.app);
  } catch (err) {
    console.log("[arranque] no se pudo aplicar la configuración del servidor — " + err);
  }
});
