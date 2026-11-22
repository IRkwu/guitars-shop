import assert from "node:assert/strict";
import { test } from "node:test";
import {
  catalogInventoryImageKey,
  catalogInventoryImageSource,
  catalogInventoryImageSourceCandidates,
} from "../src/features/admin/catalog/model/catalogInventoryImageSource.js";

const sd91Asset = {
  category: "headstock",
  code: "gotoh-sd91-05m-inline6",
  status: "ready",
  thumbnailUrl: "/assets/gotoh-sd91-05m-inline6.svg#thumbnail",
};

const sd91Item = (changes = {}) => ({
  resourceKind: "component",
  category: "headstock",
  code: "gotoh-sd91-05m-inline6",
  revisionId: "revision-sd91",
  name: "Gotoh SD91",
  imageLink: null,
  ...changes,
});

const stratBodyAsset = {
  category: "body",
  code: "warmoth-strat-s14539-p90-gotoh101-sidejack",
  status: "ready",
  thumbnailUrl: "/assets/body-strat-s14539.svg#thumbnail",
};

const stratBodyItem = (changes = {}) => ({
  resourceKind: "body",
  category: "body",
  code: "warmoth-strat-s14539-p90-gotoh101-sidejack",
  revisionId: "revision-strat-body",
  name: "Cuerpo Warmoth Strat",
  imageLink: null,
  ...changes,
});

test("prioriza la fotografía segura y resuelve la miniatura real SD91 por categoría y código", () => {
  const item = sd91Item({ imageLink: "https://cdn.example.test/sd91.jpg" });
  const sources = catalogInventoryImageSourceCandidates(item, sd91Asset);

  assert.equal(sd91Asset.status, "ready");
  assert.equal(sd91Asset.category, "headstock");
  assert.equal(sd91Asset.code, "gotoh-sd91-05m-inline6");
  assert.match(sd91Asset.thumbnailUrl, /gotoh-sd91-05m-inline6\.svg#thumbnail$/u);
  assert.deepEqual(sources, [item.imageLink, sd91Asset.thumbnailUrl]);
  assert.equal(catalogInventoryImageSource(item, sd91Asset), item.imageLink);
});

test("sin fotografía muestra la miniatura; al fallar ambos recursos termina en placeholder", () => {
  const item = sd91Item();
  const [thumbnail] = catalogInventoryImageSourceCandidates(item, sd91Asset);
  const itemKey = catalogInventoryImageKey(item);

  assert.equal(thumbnail, sd91Asset.thumbnailUrl);
  assert.equal(catalogInventoryImageSource(item, sd91Asset), thumbnail);
  assert.equal(
    catalogInventoryImageSource(item, sd91Asset, { itemKey, source: thumbnail }),
    null
  );
});

test("un fallo de una tarjeta no oculta la imagen de otra ni repite fuentes fallidas", () => {
  const item = sd91Item({ imageLink: "/media/sd91.jpg" });
  const photo = item.imageLink;
  const thumbnail = catalogInventoryImageSourceCandidates(item, sd91Asset)[1];
  const failure = { itemKey: catalogInventoryImageKey(item), source: photo };
  const otherItem = sd91Item({
    code: "unknown-headstock",
    imageLink: "/media/other.jpg",
    name: "Otro clavijero",
  });

  assert.equal(catalogInventoryImageSource(item, sd91Asset, failure), thumbnail);
  assert.equal(catalogInventoryImageSource(otherItem, null, failure), otherItem.imageLink);
  assert.equal(catalogInventoryImageSource(item, sd91Asset, { ...failure, source: "/unknown.jpg" }), null);
});

test("rechaza fotos inseguras y deja en placeholder los componentes sin asset", () => {
  assert.deepEqual(
    catalogInventoryImageSourceCandidates(
      sd91Item({ imageLink: "//untrusted.example.test/photo.jpg" }),
      sd91Asset
    ),
    [sd91Asset.thumbnailUrl]
  );
  assert.equal(
    catalogInventoryImageSource(
      sd91Item({ code: "unknown-headstock", imageLink: "javascript:alert(1)" }),
      { status: "missing", thumbnailUrl: null }
    ),
    null
  );
});

test("prioriza la foto del cuerpo Strat, usa su SVG y excluye guitarras completas", () => {
  const item = stratBodyItem({ imageLink: "https://cdn.example.test/strat-body.jpg" });
  const sources = catalogInventoryImageSourceCandidates(item, stratBodyAsset);

  assert.deepEqual(sources, [item.imageLink, stratBodyAsset.thumbnailUrl]);
  assert.equal(catalogInventoryImageSource(item, stratBodyAsset), item.imageLink);

  const imageKey = catalogInventoryImageKey(item);
  assert.equal(
    catalogInventoryImageSource(
      item,
      stratBodyAsset,
      { itemKey: imageKey, source: item.imageLink }
    ),
    stratBodyAsset.thumbnailUrl
  );
  assert.equal(
    catalogInventoryImageSource(
      item,
      stratBodyAsset,
      { itemKey: imageKey, source: stratBodyAsset.thumbnailUrl }
    ),
    null
  );

  const finishedGuitar = {
    ...item,
    resourceKind: "guitar",
    category: "guitar",
  };
  assert.deepEqual(
    catalogInventoryImageSourceCandidates(finishedGuitar, stratBodyAsset),
    [item.imageLink]
  );
});
