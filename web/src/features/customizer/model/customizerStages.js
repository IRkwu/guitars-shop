export const CUSTOMIZER_STAGE_COPY = Object.freeze({
  body: Object.freeze({ label: "Cuerpo", mode: "exterior" }),
  neck: Object.freeze({ label: "Mástil", mode: "exterior" }),
  headstock: Object.freeze({ label: "Clavijero", mode: "exterior" }),
  frets: Object.freeze({ label: "Trastes", mode: "exterior" }),
  pickup: Object.freeze({ label: "Pastillas", mode: "exterior" }),
  electronics: Object.freeze({ label: "Electrónica", mode: "technical" }),
  potentiometer: Object.freeze({ label: "Potenciómetros", mode: "technical" }),
  jack: Object.freeze({ label: "Jack", mode: "technical" }),
  bridge: Object.freeze({ label: "Puente", mode: "exterior" }),
});

export const CUSTOMIZER_STAGE_ORDER = Object.freeze(
  Object.keys(CUSTOMIZER_STAGE_COPY),
);

export const CUSTOMIZER_COMPONENT_CATEGORIES = Object.freeze(
  CUSTOMIZER_STAGE_ORDER.filter((stage) => stage !== "body"),
);
