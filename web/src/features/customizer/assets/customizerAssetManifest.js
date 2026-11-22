import devAuroraSUrl from "./svg/body/dev-aurora-s.svg?no-inline";
import devOrbitTUrl from "./svg/body/dev-orbit-t.svg?no-inline";
import devEmberHUrl from "./svg/body/dev-ember-h.svg?no-inline";
import devNeckMapleUrl from "./svg/neck/dev-neck-maple.svg?no-inline";
import devNeckDarkUrl from "./svg/neck/dev-neck-dark.svg?no-inline";
import devHeadstockInlineUrl from "./svg/headstock/dev-headstock-inline.svg?no-inline";
import devHeadstockThreePlusThreeUrl from "./svg/headstock/dev-headstock-three-plus-three.svg?no-inline";
import devFrets22Url from "./svg/frets/dev-frets-22.svg?no-inline";
import devFrets24Url from "./svg/frets/dev-frets-24.svg?no-inline";
import devPickupSingleUrl from "./svg/pickup/dev-pickup-single.svg?no-inline";
import devPickupDoubleUrl from "./svg/pickup/dev-pickup-double.svg?no-inline";
import devElectronicsPassiveUrl from "./svg/electronics/dev-electronics-passive.svg?no-inline";
import devElectronicsActiveUrl from "./svg/electronics/dev-electronics-active.svg?no-inline";
import devPotentiometerTwoControlUrl from "./svg/potentiometer/dev-potentiometer-two-control.svg?no-inline";
import devPotentiometerFourControlUrl from "./svg/potentiometer/dev-potentiometer-four-control.svg?no-inline";
import devJackFrontUrl from "./svg/jack/dev-jack-front.svg?no-inline";
import devJackSideUrl from "./svg/jack/dev-jack-side.svg?no-inline";
import devBridgeFixedUrl from "./svg/bridge/dev-bridge-fixed.svg?no-inline";
import devBridgeFloatingUrl from "./svg/bridge/dev-bridge-floating.svg?no-inline";
import realBodyStratUrl from "./svg/real/body-strat-s14539.svg?no-inline";
import realBodyTeleUrl from "./svg/real/body-tele-pt9411.svg?no-inline";
import realBodyJazzmasterUrl from "./svg/real/body-jazzmaster-jmp1596.svg?no-inline";
import realNeckWarmoth22Url from "./svg/real/neck-warmoth-strat-22.svg?no-inline";
import realHeadstockSg381Inline6Url from "./svg/real/headstock-sg381-inline6.svg?no-inline";
import realFret6230Url from "./svg/real/frets-6230.svg?no-inline";
import realFret6105Url from "./svg/real/frets-6105.svg?no-inline";
import realFret6150Url from "./svg/real/frets-6150.svg?no-inline";
import realPickupStratPairUrl from "./svg/real/pickup-strat-ssl-sp90-pair.svg?no-inline";
import realPickupTelePairUrl from "./svg/real/pickup-tele-ssl-stl-pair.svg?no-inline";
import realPickupJazzmasterPairUrl from "./svg/real/pickup-jazzmaster-sjm-pair.svg?no-inline";
import realElectronicsStratUrl from "./svg/real/electronics-strat-two-pickup-toggle.svg?no-inline";
import realElectronicsTeleUrl from "./svg/real/electronics-tele-three-way.svg?no-inline";
import realElectronicsJazzmasterUrl from "./svg/real/electronics-jazzmaster-toggle.svg?no-inline";
import realPotStandardUrl from "./svg/real/pot-cts-450s-standard.svg?no-inline";
import realPotLongShaftUrl from "./svg/real/pot-cts-450s-long-shaft.svg?no-inline";
import realJackUrl from "./svg/real/jack-electrosocket-switchcraft.svg?no-inline";
import realBridgeGtc101Url from "./svg/real/bridge-gotoh-gtc101.svg?no-inline";

const ASSEMBLY_DRAWINGS = import.meta.glob("./svg/real/*.svg", {
  eager: true,
  import: "default",
  query: "?url&no-inline",
});

const ASSEMBLY_ASSET_MAP = Object.freeze({
  "body:warmoth-strat-510ts-assembly-v2": "warmoth-strat-510ts-assembly-v2.svg",
  "body:warmoth-tele-gtc101-assembly-v2": "warmoth-tele-gtc101-assembly-v2.svg",
  "body:warmoth-jazzmaster-tom-assembly-v2": "warmoth-jazzmaster-tom-assembly-v2.svg",
  "neck:warmoth-strat-22-dots-sd91": "warmoth-strat-22-dots-sd91.svg",
  "neck:warmoth-3-plus-3-22-trapezoids-sg381": "warmoth-3-plus-3-22-trapezoids-sg381.svg",
  "neck:warmoth-meadowhawk-22-meadowhawk-sg301": "warmoth-meadowhawk-22-meadowhawk-sg301.svg",
  "headstock:gotoh-sd91-05m-inline6": "gotoh-sd91-05m-inline6.svg",
  "headstock:gotoh-sg381-05-3-plus-3": "gotoh-sg381-05-3-plus-3.svg",
  "headstock:gotoh-sg301-20-3-plus-3": "gotoh-sg301-20-3-plus-3.svg",
  "frets:warmoth-fretwire-6230-nickel-silver": "frets-6230.svg",
  "frets:warmoth-fretwire-6105-nickel-silver": "frets-6105.svg",
  "frets:warmoth-fretwire-6150-nickel-silver": "frets-6150.svg",
  "pickup:ssl1-sp901": "ssl1-sp901.svg",
  "pickup:shr1n-sp901": "shr1n-sp901.svg",
  "pickup:lace-gold-sp901": "lace-gold-sp901.svg",
  "pickup:ssl1-stl1": "ssl1-stl1.svg",
  "pickup:shr1n-stl1": "shr1n-stl1.svg",
  "pickup:lace-gold-stl1": "lace-gold-stl1.svg",
  "pickup:sjm1-set": "sjm1-set.svg",
  "pickup:lollar-regal-jm-set": "lollar-regal-jm-set.svg",
  "pickup:lollar-blademaster-jm-set": "lollar-blademaster-jm-set.svg",
  "electronics:switchcraft-short-toggle-3-way": "switchcraft-short-toggle-3-way.svg",
  "electronics:crl-blade-3-way": "crl-blade-3-way.svg",
  "electronics:oak-grigsby-blade-4-way-series": "oak-grigsby-blade-4-way-series.svg",
  "potentiometer:cts-450s-short-250k-pair": "cts-450s-short-250k-pair.svg",
  "potentiometer:cts-450s-long-500k-pair": "cts-450s-long-500k-pair.svg",
  "potentiometer:cts-450s-dpdt-250k-pair": "cts-450s-dpdt-250k-pair.svg",
  "jack:switchcraft-11-electrosocket": "switchcraft-11-electrosocket.svg",
  "jack:switchcraft-11-vintage-tele-cup": "switchcraft-11-vintage-tele-cup.svg",
  "jack:switchcraft-11-oval-plate": "switchcraft-11-oval-plate.svg",
  "bridge:gotoh-gtc101-chrome": "bridge-gotoh-gtc101.svg",
  "bridge:gotoh-510ts-fe1-chrome-42": "gotoh-510ts-fe1-chrome-42.svg",
  "bridge:gotoh-ge103b-t-ge101z-t-chrome": "gotoh-ge103b-t-ge101z-t-chrome.svg",
});

const DETAIL_CATEGORIES = new Set(["frets", "electronics", "potentiometer", "jack"]);
const DETAIL_BRIDGE = "gotoh-510ts-fe1-chrome-42";

const LEGACY_CROPS = {
  body: "73 125 43 64",
  neck: "88 65 12 78",
  headstock: "86 43 17 27",
  frets: "90 71 8 64",
  pickup: "85 141 18 17",
  electronics: "85 141 29 32",
  potentiometer: "96 157 13 15",
  jack: "108 167 7 9",
  bridge: "86 155 16 11",
};

const getLegacyThumbnail = (url, category) => LEGACY_CROPS[category]
  ? `${url}#svgView(viewBox(${LEGACY_CROPS[category].replaceAll(" ", ",")}))`
  : url;

const CATEGORY_MODES = Object.freeze({
  body: "exterior",
  neck: "exterior",
  headstock: "exterior",
  frets: "exterior",
  pickup: "exterior",
  electronics: "technical",
  potentiometer: "technical",
  jack: "technical",
  bridge: "exterior",
});

const createAsset = ({ category, code, url, mode, layerOrder }) =>
  Object.freeze({
    category,
    code,
    url,
    thumbnailUrl: getLegacyThumbnail(url, category),
    status: "placeholder",
    mode,
    layerOrder,
  });

const REAL_CATALOG_ASSET_MAP = Object.freeze({
  "body:warmoth-strat-s14539-p90-gotoh101-sidejack": realBodyStratUrl,
  "body:warmoth-tele-pt9411-stratneck-gotoh101-sidejack": realBodyTeleUrl,
  "body:warmoth-jazzmaster-jmp1596-gotoh101-sidejack": realBodyJazzmasterUrl,

  "neck:warmoth-strat-neck-22-standard-thin": realNeckWarmoth22Url,
  "neck:warmoth-strat-neck-22-fatback": realNeckWarmoth22Url,
  "neck:warmoth-strat-neck-22-59-roundback": realNeckWarmoth22Url,

  "headstock:gotoh-sg381-inline6-chrome": realHeadstockSg381Inline6Url,
  "headstock:gotoh-sg381-inline6-gold": realHeadstockSg381Inline6Url,
  "headstock:gotoh-sg381-inline6-black-chrome": realHeadstockSg381Inline6Url,

  "frets:warmoth-fretwire-6230-nickel-silver": realFret6230Url,
  "frets:warmoth-fretwire-6105-nickel-silver": realFret6105Url,
  "frets:warmoth-fretwire-6150-nickel-silver": realFret6150Url,

  "pickup:seymour-duncan-pair-ssl-1-sp90-1": realPickupStratPairUrl,
  "pickup:seymour-duncan-pair-ssl-2-sp90-2": realPickupStratPairUrl,
  "pickup:seymour-duncan-pair-ssl-3-sp90-3": realPickupStratPairUrl,
  "pickup:seymour-duncan-pair-ssl-1-stl-1": realPickupTelePairUrl,
  "pickup:seymour-duncan-pair-ssl-2-stl-2": realPickupTelePairUrl,
  "pickup:seymour-duncan-pair-ssl-3-stl-3": realPickupTelePairUrl,
  "pickup:seymour-duncan-pair-sjm-1-neck-bridge": realPickupJazzmasterPairUrl,
  "pickup:seymour-duncan-pair-sjm-2-neck-bridge": realPickupJazzmasterPairUrl,
  "pickup:seymour-duncan-pair-sjm-3-neck-bridge": realPickupJazzmasterPairUrl,

  "electronics:stewmac-2pickup-toggle-wiring-022uf": realElectronicsStratUrl,
  "electronics:stewmac-2pickup-toggle-wiring-047uf": realElectronicsStratUrl,
  "electronics:stewmac-2pickup-toggle-wiring-047uf-001uf": realElectronicsStratUrl,
  "electronics:stewmac-tele-wiring-3way-047uf": realElectronicsTeleUrl,
  "electronics:stewmac-tele-wiring-3way-047uf-001uf": realElectronicsTeleUrl,
  "electronics:stewmac-tele-wiring-3way-047uf-001uf-custom": realElectronicsTeleUrl,
  "electronics:stewmac-jazzmaster-toggle-wiring-022uf": realElectronicsJazzmasterUrl,
  "electronics:stewmac-jazzmaster-toggle-wiring-047uf": realElectronicsJazzmasterUrl,
  "electronics:stewmac-jazzmaster-toggle-wiring-047uf-001uf": realElectronicsJazzmasterUrl,

  "potentiometer:cts-450s-250k-split": realPotStandardUrl,
  "potentiometer:cts-450s-500k-split": realPotStandardUrl,
  "potentiometer:cts-450s-500k-long-split": realPotLongShaftUrl,

  "jack:jack-electrosocket-switchcraft-chrome": realJackUrl,
  "jack:jack-electrosocket-switchcraft-black": realJackUrl,
  "jack:jack-electrosocket-switchcraft-gold": realJackUrl,
  "bridge:gotoh-gtc101-chrome": realBridgeGtc101Url,
  "bridge:gotoh-gtc101-gold": realBridgeGtc101Url,
  "bridge:gotoh-gtc101-black-chrome": realBridgeGtc101Url,
});

const REAL_LAYER_ORDER = Object.freeze({
  body: 10,
  neck: 20,
  headstock: 30,
  frets: 40,
  pickup: 50,
  electronics: 60,
  potentiometer: 70,
  jack: 80,
  bridge: 90,
});

const realAssets = Object.fromEntries(
  Object.entries({
    ...REAL_CATALOG_ASSET_MAP,
    ...Object.fromEntries(Object.entries(ASSEMBLY_ASSET_MAP).map(([key, file]) =>
      [key, ASSEMBLY_DRAWINGS[`./svg/real/${file}`]],
    )),
  }).map(([key, url]) => {
    const separator = key.indexOf(":");
    const category = key.slice(0, separator);
    const code = key.slice(separator + 1);
    const isAssemblyDrawing = Object.hasOwn(ASSEMBLY_ASSET_MAP, key);
    const hasDetail = isAssemblyDrawing && (DETAIL_CATEGORIES.has(category) || code === DETAIL_BRIDGE);
    return [
      key,
      Object.freeze({
        category,
        code,
        url,
        thumbnailUrl: isAssemblyDrawing ? `${url}#thumbnail` : getLegacyThumbnail(url, category),
        detailUrl: hasDetail ? `${url}#detail` : null,
        status: "ready",
        mode: CATEGORY_MODES[category] ?? "exterior",
        layerOrder: REAL_LAYER_ORDER[category] ?? Number.MAX_SAFE_INTEGER,
      }),
    ];
  }),
);

export const CUSTOMIZER_ASSET_MANIFEST = Object.freeze({
  ...realAssets,
  "body:dev-aurora-s": createAsset({
    category: "body",
    code: "dev-aurora-s",
    url: devAuroraSUrl,
    mode: "exterior",
    layerOrder: 10,
  }),
  "body:dev-orbit-t": createAsset({
    category: "body",
    code: "dev-orbit-t",
    url: devOrbitTUrl,
    mode: "exterior",
    layerOrder: 10,
  }),
  "body:dev-ember-h": createAsset({
    category: "body",
    code: "dev-ember-h",
    url: devEmberHUrl,
    mode: "exterior",
    layerOrder: 10,
  }),
  "neck:dev-neck-maple": createAsset({
    category: "neck",
    code: "dev-neck-maple",
    url: devNeckMapleUrl,
    mode: "exterior",
    layerOrder: 20,
  }),
  "neck:dev-neck-dark": createAsset({
    category: "neck",
    code: "dev-neck-dark",
    url: devNeckDarkUrl,
    mode: "exterior",
    layerOrder: 20,
  }),
  "headstock:dev-headstock-inline": createAsset({
    category: "headstock",
    code: "dev-headstock-inline",
    url: devHeadstockInlineUrl,
    mode: "exterior",
    layerOrder: 30,
  }),
  "headstock:dev-headstock-three-plus-three": createAsset({
    category: "headstock",
    code: "dev-headstock-three-plus-three",
    url: devHeadstockThreePlusThreeUrl,
    mode: "exterior",
    layerOrder: 30,
  }),
  "frets:dev-frets-22": createAsset({
    category: "frets",
    code: "dev-frets-22",
    url: devFrets22Url,
    mode: "exterior",
    layerOrder: 40,
  }),
  "frets:dev-frets-24": createAsset({
    category: "frets",
    code: "dev-frets-24",
    url: devFrets24Url,
    mode: "exterior",
    layerOrder: 40,
  }),
  "pickup:dev-pickup-single": createAsset({
    category: "pickup",
    code: "dev-pickup-single",
    url: devPickupSingleUrl,
    mode: "exterior",
    layerOrder: 50,
  }),
  "pickup:dev-pickup-double": createAsset({
    category: "pickup",
    code: "dev-pickup-double",
    url: devPickupDoubleUrl,
    mode: "exterior",
    layerOrder: 50,
  }),
  "electronics:dev-electronics-passive": createAsset({
    category: "electronics",
    code: "dev-electronics-passive",
    url: devElectronicsPassiveUrl,
    mode: "technical",
    layerOrder: 60,
  }),
  "electronics:dev-electronics-active": createAsset({
    category: "electronics",
    code: "dev-electronics-active",
    url: devElectronicsActiveUrl,
    mode: "technical",
    layerOrder: 60,
  }),
  "potentiometer:dev-potentiometer-two-control": createAsset({
    category: "potentiometer",
    code: "dev-potentiometer-two-control",
    url: devPotentiometerTwoControlUrl,
    mode: "technical",
    layerOrder: 70,
  }),
  "potentiometer:dev-potentiometer-four-control": createAsset({
    category: "potentiometer",
    code: "dev-potentiometer-four-control",
    url: devPotentiometerFourControlUrl,
    mode: "technical",
    layerOrder: 70,
  }),
  "jack:dev-jack-front": createAsset({
    category: "jack",
    code: "dev-jack-front",
    url: devJackFrontUrl,
    mode: "technical",
    layerOrder: 80,
  }),
  "jack:dev-jack-side": createAsset({
    category: "jack",
    code: "dev-jack-side",
    url: devJackSideUrl,
    mode: "technical",
    layerOrder: 80,
  }),
  "bridge:dev-bridge-fixed": createAsset({
    category: "bridge",
    code: "dev-bridge-fixed",
    url: devBridgeFixedUrl,
    mode: "exterior",
    layerOrder: 90,
  }),
  "bridge:dev-bridge-floating": createAsset({
    category: "bridge",
    code: "dev-bridge-floating",
    url: devBridgeFloatingUrl,
    mode: "exterior",
    layerOrder: 90,
  }),
});

export const CUSTOMIZER_ASSET_KEYS = Object.freeze(
  Object.keys(CUSTOMIZER_ASSET_MANIFEST),
);

const normalizePart = (value) =>
  typeof value === "string" ? value.trim() : "";

export const resolveCustomizerAsset = (category, code) => {
  const normalizedCategory = normalizePart(category);
  const normalizedCode = normalizePart(code);
  const key = `${normalizedCategory}:${normalizedCode}`;
  const asset = CUSTOMIZER_ASSET_MANIFEST[key];
  if (asset) return asset;

  return Object.freeze({
    category: normalizedCategory || null,
    code: normalizedCode || null,
    key,
    url: null,
    status: "missing",
    mode: CATEGORY_MODES[normalizedCategory] ?? "exterior",
    layerOrder: Number.MAX_SAFE_INTEGER,
    reason: "No hay un recurso visual placeholder para este código del catálogo.",
  });
};
