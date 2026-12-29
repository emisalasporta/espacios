/// <reference path="../pb_data/types.d.ts" />

/**
 * Las opciones que se eligen en las pantallas (tipo de actividad, tipo de
 * institución, tipo de espacio, qué tiene, área y prioridad) pasan a ser
 * listas que se editan en Configuración › Listas.
 * Suma «Evaluaciones» a los tipos de actividad.
 */

const LISTAS = {
  tipo_evento: [
    ["deportivo", "Deportivo"], ["escolar", "Escolar"], ["cultural", "Cultural"], ["institucional", "Institucional"],
    ["comunitario", "Comunitario"], ["capacitacion", "Capacitación"], ["evaluaciones", "Evaluaciones"], ["otro", "Otro"],
  ],
  tipo_institucion: [
    ["club", "Club"], ["liga_federacion", "Liga o federación"], ["escuela_publica", "Escuela pública"], ["escuela_privada", "Escuela privada"],
    ["estado", "Organismo del Estado"], ["municipio", "Municipio"], ["organizacion_social", "Organización social o barrial"],
    ["empresa", "Empresa u organizador privado"], ["particular", "Particular"], ["otro", "Otro"],
  ],
  tipo_espacio: [
    ["cancha", "Cancha"], ["gimnasio", "Gimnasio"], ["sum", "SUM"], ["pista", "Pista"], ["pileta", "Pileta"], ["playon", "Playón"],
    ["sala", "Sala"], ["aire_libre", "Al aire libre"], ["otro", "Otro"],
  ],
  caracteristicas: [
    ["techado", "Techado"], ["iluminacion", "Iluminación"], ["vestuarios", "Vestuarios"], ["banos", "Baños"], ["escenario", "Escenario"],
    ["sonido", "Sonido"], ["enchufes", "Enchufes"], ["pantalla", "Pantalla"], ["gradas", "Gradas"], ["estacionamiento", "Estacionamiento"],
    ["accesible", "Accesible"], ["agua", "Agua potable"],
  ],
  area: [
    ["deporte_social", "Deporte social"], ["deporte_adaptado", "Deporte adaptado"], ["taller", "Taller"], ["escuela_deportiva", "Escuela deportiva"],
    ["instituto", "Instituto"], ["entrenamiento", "Entrenamiento"], ["otro", "Otro"],
  ],
  prioridad: [["alta", "Alta"], ["media", "Media"], ["baja", "Baja"]],
};

migrate(
  (app) => {
    const config = app.findCollectionByNameOrId("esp_config");
    let esta = false;
    for (const f of config.fields) if (f.name === "listas") esta = true;
    if (!esta) config.fields.add(new JSONField({ name: "listas", maxSize: 60000 }));
    app.save(config);

    const eventos = app.findCollectionByNameOrId("esp_pedidos");
    const campo = eventos.fields.getByName("tipo_evento");
    const valores = [];
    for (const v of campo.values) valores.push(v);
    if (valores.indexOf("evaluaciones") < 0) valores.push("evaluaciones");
    campo.values = valores;
    app.save(eventos);

    const cfg = app.findFirstRecordByFilter("esp_config", "id != ''");
    const listas = {};
    for (const k in LISTAS) listas[k] = LISTAS[k].map((x) => ({ clave: x[0], nombre: x[1], activa: true }));
    cfg.set("listas", listas);
    app.saveNoValidate(cfg);
  },
  () => {
    // Volver atrás se hace restaurando la copia de seguridad previa.
  }
);
