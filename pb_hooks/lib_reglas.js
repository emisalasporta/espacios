/// <reference path="../pb_data/types.d.ts" />

/** Controles de coherencia para actividades fijas, bloqueos y configuración. */

const A = require(`${__hooks}/lib_agenda.js`);

function falla(errores) {
  if (errores.length) throw new BadRequestError(errores.join(" "));
}

function actividad(r) {
  const err = [];
  if (A.minutos(r.getString("hora_fin")) <= A.minutos(r.getString("hora_inicio")))
    err.push("La hora de fin tiene que ser después de la de inicio.");
  if (!r.getStringSlice("dias").length) err.push("Elegí al menos un día de la semana.");
  const d = r.getString("desde");
  const h = r.getString("hasta");
  if (d && h && h < d) err.push("La fecha de fin tiene que ser igual o posterior a la de inicio.");
  falla(err);
}

function bloqueo(r) {
  const err = [];
  const d = r.getString("desde");
  const h = r.getString("hasta");
  if (!A.esFecha(d) || !A.esFecha(h)) err.push("Faltan las fechas del bloqueo.");
  else if (h < d) err.push("La fecha de fin tiene que ser igual o posterior a la de inicio.");
  else if (A.diasEntre(d, h) > 400) err.push("Un bloqueo puede durar hasta 400 días.");
  const hi = r.getString("hora_inicio");
  const hf = r.getString("hora_fin");
  if ((hi && !hf) || (!hi && hf)) err.push("Poné las dos horas, o ninguna si es todo el día.");
  else if (hi && hf && A.minutos(hf) <= A.minutos(hi)) err.push("La hora de fin tiene que ser después de la de inicio.");
  if (!r.getStringSlice("espacios").length) err.push("Elegí al menos un espacio.");
  falla(err);
}

function config(r) {
  const err = [];
  const n = (k, min, max, etiqueta) => {
    const v = r.getInt(k);
    if (v < min || v > max) err.push(`${etiqueta}: entre ${min} y ${max}.`);
  };
  n("dias_anticipacion", 0, 365, "Días de anticipación");
  n("dias_habiles_respuesta", 1, 60, "Días hábiles para responder");
  n("dias_firma_convenio", 1, 60, "Días para firmar el convenio");
  n("dias_entrega_antes", 0, 60, "Días antes para entregar la contraprestación");
  let fer = [];
  try {
    fer = JSON.parse(toString(r.get("feriados")) || "[]");
  } catch (_) {
    fer = null;
  }
  if (!Array.isArray(fer)) err.push("Los feriados tienen que ser una lista de fechas.");
  else {
    const limpios = [];
    for (let i = 0; i < fer.length; i++) {
      if (!A.esFecha(fer[i])) {
        err.push(`«${fer[i]}» no es una fecha válida (año-mes-día).`);
        break;
      }
      if (limpios.indexOf(fer[i]) < 0) limpios.push(fer[i]);
    }
    limpios.sort();
    r.set("feriados", limpios);
  }
  let sug = {};
  try {
    sug = JSON.parse(toString(r.get("sugerencias_contra")) || "{}");
  } catch (_) {
    sug = null;
  }
  if (!sug || typeof sug !== "object" || Array.isArray(sug)) err.push("Las sugerencias de contraprestación no tienen el formato correcto.");
  falla(err);
}

/**
 * Un responsable (de un poli o taller) solo carga actividades en los espacios
 * donde figura como responsable, y no puede mudarlas a uno ajeno.
 */
function actividadDelResponsable(app, auth, r) {
  let rol = "";
  try {
    rol = auth && auth.collection().name === "usuarios" ? auth.getString("rol") : "";
  } catch (_) {
    rol = "";
  }
  if (rol !== "responsable") return;
  let esp = null;
  try {
    esp = app.findRecordById("esp_espacios", r.getString("espacio"));
  } catch (_) {
    esp = null;
  }
  if (!esp || esp.getStringSlice("responsables").indexOf(auth.id) < 0)
    throw new ForbiddenError("Solo podés cargar actividades en los espacios a tu cargo.");
}

module.exports = { actividad, actividadDelResponsable, bloqueo, config };
