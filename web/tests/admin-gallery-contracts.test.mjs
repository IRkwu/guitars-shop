import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import {
  createLegacyAdminGallery,
  createLegacyPublicGallery,
  galleryWriteForCode,
  mapAdminGalleryRead,
  mapPublicGalleryRead,
} from "../src/features/admin/catalog/model/catalogGalleryMappers.js";
import { mapRevisionRead, mapResourceDetail } from "../src/features/admin/catalog/model/catalogManagementMappers.js";
import { mapCatalogDetail } from "../src/features/catalog/model/catalogMappers.js";

const assetId = (number) =>
  `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;

const assetDto = (id = assetId(1), revisionId = assetId(90)) => ({
  id,
  revision_id: revisionId,
  mime_type: "image/webp",
  byte_size: 100,
  width: 100,
  height: 100,
  preview_path: `/api/v1/admin/catalog/media/${id}`,
});

const adminPhoto = (number, revisionId = assetId(90), altText = "") => ({
  id: `asset:${assetId(number)}`,
  asset: assetDto(assetId(number), revisionId),
  image_link: null,
  alt_text: altText,
});

const adminGalleryDto = (photos = [adminPhoto(1), adminPhoto(2)]) => ({
  photos,
  cover_id: photos[0]?.id ?? null,
});

const revisionDataDto = (code = "gallery-aurora", imageLink = null) => ({
  code,
  model: "Gallery Aurora",
  brand: "Workshop",
  description: null,
  purchase_price: null,
  sale_price: 399990,
  liquidation_price: null,
  purchase_date: null,
  wood_type: null,
  image_link: imageLink,
  color: null,
  stock: 2,
  is_custom: false,
  is_active: true,
  fret_count: 22,
});

const revisionDto = (overrides = {}) => ({
  id: assetId(90),
  resource_kind: "guitar",
  code: "gallery-aurora",
  status: "open",
  version: 3,
  data: revisionDataDto(),
  baseline_data: null,
  baseline_stock: null,
  primary_asset: null,
  created_at: "2026-10-10T00:00:00Z",
  updated_at: "2026-10-10T00:00:00Z",
  publication_result: null,
  gallery_available: true,
  gallery: adminGalleryDto(),
  baseline_gallery: null,
  ...overrides,
});

const publicGuitarDto = (overrides = {}) => ({
  code: "gallery-aurora",
  model: "Gallery Aurora",
  brand: "Workshop",
  description: null,
  sale_price: 399990,
  liquidation_price: null,
  stock: 2,
  image_link: "/uploads/gallery-aurora.webp",
  wood_type: null,
  color: null,
  fret_count: 22,
  ...overrides,
});

const legacyId = (code, imageLink) =>
  `legacy:${createHash("sha256").update(`${code}\0${imageLink}`, "utf8").digest("hex")}`;

test("legacy virtual photos use the server SHA-256 reference", () => {
  const code = "gallery-aurora";
  const imageLink = "/uploads/gallery-aurora.webp";
  const id = legacyId(code, imageLink);

  assert.equal(createLegacyPublicGallery(code, imageLink).photos[0].id, id);
  assert.equal(
    createLegacyAdminGallery({ code, imageLink, primaryAsset: null }).photos[0].id,
    id
  );
});

test("explicit legacy gallery IDs must match their code and image link", () => {
  const code = "gallery-aurora";
  const imageLink = "/uploads/gallery-aurora.webp";
  const id = legacyId(code, imageLink);

  assert.equal(
    mapPublicGalleryRead(
      { photos: [{ id, url: imageLink, alt_text: "" }], cover_id: id },
      { code }
    ).photos[0].id,
    id
  );
  assert.equal(
    mapAdminGalleryRead(
      {
        photos: [{ id, asset: null, image_link: imageLink, alt_text: "" }],
        cover_id: id,
      },
      { code }
    ).photos[0].id,
    id
  );
  const publicDetail = mapCatalogDetail(
    publicGuitarDto({
      gallery: {
        photos: [{ id, url: imageLink, alt_text: "" }],
        cover_id: id,
      },
    })
  );
  assert.equal(publicDetail.gallery.photos[0].id, id);

  const adminDetail = mapResourceDetail({
    resource_kind: "guitar",
    code,
    live_data: revisionDataDto(code, imageLink),
    open_revision: null,
    current_live_token: "token-legacy",
    gallery_available: true,
    live_gallery: {
      photos: [{ id, asset: null, image_link: imageLink, alt_text: "" }],
      cover_id: id,
    },
  });
  assert.equal(adminDetail.liveGallery.photos[0].id, id);

  const forgedId = `legacy:${"0".repeat(64)}`;
  assert.throws(
    () =>
      mapPublicGalleryRead(
        { photos: [{ id: forgedId, url: imageLink, alt_text: "" }], cover_id: forgedId },
        { code }
      ),
    /response/i
  );
  assert.throws(
    () =>
      mapAdminGalleryRead(
        {
          photos: [{ id: forgedId, asset: null, image_link: imageLink, alt_text: "" }],
          cover_id: forgedId,
        },
        { code }
      ),
    /response/i
  );

  const legacyGallery = createLegacyAdminGallery({
    code,
    imageLink,
    primaryAsset: null,
  });
  assert.deepEqual(galleryWriteForCode(legacyGallery, code), {
    photos: [{ id, asset_id: null, alt_text: "" }],
    cover_id: id,
  });
  assert.throws(() => galleryWriteForCode(legacyGallery, "another-guitar"), /match this guitar/i);
});

test("admin gallery mapper accepts an empty gallery and exact historical baseline assets", () => {
  assert.deepEqual(mapAdminGalleryRead({ photos: [], cover_id: null }), {
    photos: [],
    coverId: null,
  });

  const baseline = mapAdminGalleryRead(adminGalleryDto([adminPhoto(1, assetId(12), "Front")]), {
    revisionId: assetId(90),
    allowHistoricalAssets: true,
  });
  const current = mapAdminGalleryRead(adminGalleryDto([adminPhoto(1, assetId(12), "Front")]), {
    revisionId: assetId(90),
    baselineGallery: baseline,
  });
  assert.equal(current.photos[0].asset.revisionId, assetId(12));
  assert.throws(
    () =>
      mapAdminGalleryRead(adminGalleryDto([adminPhoto(1, assetId(13), "Front")]), {
        revisionId: assetId(90),
        baselineGallery: baseline,
      }),
    /response/i
  );
});

test("admin gallery rejects contradictory origins, unsafe links, and unknown shape keys", () => {
  assert.throws(() =>
    mapAdminGalleryRead({
      photos: [
        {
          ...adminPhoto(1),
          image_link: "https://cdn.example.test/front.webp",
        },
      ],
      cover_id: `asset:${assetId(1)}`,
    })
  );
  for (const imageLink of [
    "javascript:alert(1)",
    "data:image/png;base64,abc",
    "https://user:secret@cdn.example.test/front.webp",
  ]) {
    assert.throws(() =>
      mapAdminGalleryRead({
        photos: [{ id: `legacy:${"a".repeat(64)}`, asset: null, image_link: imageLink, alt_text: "" }],
        cover_id: `legacy:${"a".repeat(64)}`,
      })
    );
  }
  assert.throws(() => mapAdminGalleryRead({ photos: [], cover_id: null, internal_key: "private" }));
});

test("revision and resource mappers accept only the agreed opt-in gallery fields", () => {
  const revision = mapRevisionRead(revisionDto());
  assert.equal(revision.galleryAvailable, true);
  assert.equal(revision.gallery.photos.length, 2);
  assert.equal(revision.baselineGallery, null);
  assert.throws(() => mapRevisionRead(revisionDto({ extra_gallery_field: true })), /response/i);

  const code = "gallery-aurora";
  const imageLink = "/uploads/gallery-aurora.webp";
  const id = legacyId(code, imageLink);
  const legacyRevision = mapRevisionRead(
    revisionDto({
      data: revisionDataDto(code, imageLink),
      gallery: {
        photos: [{ id, asset: null, image_link: imageLink, alt_text: "" }],
        cover_id: id,
      },
    })
  );
  assert.equal(legacyRevision.gallery.photos[0].id, id);

  const detail = mapResourceDetail({
    resource_kind: "guitar",
    code: "gallery-aurora",
    live_data: revisionDataDto(),
    open_revision: null,
    current_live_token: "token-1",
    gallery_available: true,
    live_gallery: adminGalleryDto([adminPhoto(1, assetId(88), "Front")]),
  });
  assert.equal(detail.galleryAvailable, true);
  assert.equal(detail.liveGallery.photos[0].id, `asset:${assetId(1)}`);
  assert.throws(
    () => mapResourceDetail({
      resource_kind: "guitar",
      code: "gallery-aurora",
      live_data: revisionDataDto(),
      open_revision: null,
      current_live_token: "token-1",
      gallery_available: true,
      live_gallery: { ...adminGalleryDto([]), unreviewed: true },
    }),
    /response/i
  );
});

test("public detail normalizes explicit gallery and gives old cover-only DTOs a stable virtual photo", () => {
  const publicGallery = {
    photos: [
      { id: `asset:${assetId(1)}`, url: "https://cdn.example.test/front.webp", alt_text: "Front" },
      { id: `asset:${assetId(2)}`, url: "/api/v1/catalog/media/back.webp", alt_text: "Back" },
    ],
    cover_id: `asset:${assetId(1)}`,
  };
  const detail = mapCatalogDetail(publicGuitarDto({ gallery: publicGallery }));
  assert.deepEqual(detail.gallery, {
    photos: [
      { id: `asset:${assetId(1)}`, url: "https://cdn.example.test/front.webp", altText: "Front" },
      { id: `asset:${assetId(2)}`, url: "/api/v1/catalog/media/back.webp", altText: "Back" },
    ],
    coverId: `asset:${assetId(1)}`,
  });

  const legacy = mapCatalogDetail(publicGuitarDto());
  assert.equal(legacy.gallery.photos.length, 1);
  assert.equal(legacy.gallery.photos[0].url, "/uploads/gallery-aurora.webp");
  assert.deepEqual(mapCatalogDetail(publicGuitarDto({ image_link: null })).gallery, {
    photos: [],
    coverId: null,
  });
  assert.throws(() => mapCatalogDetail(publicGuitarDto({ gallery: null })));
  assert.throws(() => mapPublicGalleryRead({ photos: [], cover_id: "foreign" }));
  assert.throws(() => mapCatalogDetail(publicGuitarDto({ image_link: "javascript:alert(1)" })));
});

test("admin read opts into guitar gallery and gallery writes never send a conflicting legacy cover", async () => {
  const previousApiBaseUrl = process.env.VITE_API_BASE_URL;
  const originalFetch = globalThis.fetch;
  process.env.VITE_API_BASE_URL = "http://api.test";
  const bodyId = assetId(91);
  const componentId = assetId(92);
  let server;

  try {
    server = await createServer({
      configFile: false,
      envFile: false,
      root: fileURLToPath(new URL("../", import.meta.url)),
      optimizeDeps: { include: [], noDiscovery: true },
      server: { middlewareMode: true, watch: null, hmr: false },
      appType: "custom",
    });
    const adminApi = await server.ssrLoadModule("/src/features/admin/catalog/api/catalogManagementApi.js");
    const requests = [];
    globalThis.fetch = async (url, init) => {
      requests.push({ url: new URL(url), init });
      const path = new URL(url).pathname;
      const responseDto = path.endsWith(bodyId)
        ? revisionDto({
            id: bodyId,
            resource_kind: "body",
            code: "gallery-body",
            version: 4,
            data: { code: "gallery-body" },
            gallery_available: false,
            gallery: null,
            baseline_gallery: null,
          })
        : path.endsWith(componentId)
          ? revisionDto({
              id: componentId,
              resource_kind: "component",
              code: "gallery-component",
              version: 4,
              data: { code: "gallery-component" },
              gallery_available: false,
              gallery: null,
              baseline_gallery: null,
            })
          : requests.length === 1
            ? revisionDto()
            : revisionDto({ version: 4 });
      return new Response(JSON.stringify(responseDto), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const revision = await adminApi.readRevision(assetId(90));
    assert.equal(requests[0].url.searchParams.get("include_gallery"), "true");
    await adminApi.saveRevision(revision, revision.data, {
      primaryAssetId: assetId(1),
      gallery: {
        photos: [
          {
            id: `asset:${assetId(1)}`,
            assetId: assetId(1),
            asset: { id: assetId(1), revisionId: assetId(90), mimeType: "image/webp", byteSize: 100, width: 100, height: 100, previewPath: `/api/v1/admin/catalog/media/${assetId(1)}` },
            imageLink: null,
            altText: "Front",
          },
        ],
        coverId: `asset:${assetId(1)}`,
      },
    });

    const saveBody = JSON.parse(requests[1].init.body);
    assert.equal(requests[1].url.searchParams.get("include_gallery"), "true");
    assert.deepEqual(saveBody.gallery, {
      photos: [{ id: `asset:${assetId(1)}`, asset_id: assetId(1), alt_text: "Front" }],
      cover_id: `asset:${assetId(1)}`,
    });
    assert.equal(Object.hasOwn(saveBody, "primary_asset_id"), false);

    for (const [resourceKind, id, code] of [
      ["body", bodyId, "gallery-body"],
      ["component", componentId, "gallery-component"],
    ]) {
      const revision = {
        id,
        resourceKind,
        code,
        status: "open",
        version: 3,
        data: { code },
        baselineData: null,
      };
      await adminApi.saveRevision(revision, revision.data);
      const request = requests.at(-1);
      const writeBody = JSON.parse(request.init.body);
      assert.equal(request.init.method, "PATCH");
      assert.equal(Object.hasOwn(writeBody, "gallery"), false, `${resourceKind} writes omit gallery`);
      assert.equal(
        Object.hasOwn(writeBody, "primary_asset_id"),
        false,
        `${resourceKind} writes omit the guitar-only primary asset field`
      );
    }
  } finally {
    globalThis.fetch = originalFetch;
    if (previousApiBaseUrl === undefined) delete process.env.VITE_API_BASE_URL;
    else process.env.VITE_API_BASE_URL = previousApiBaseUrl;
    await server?.close();
  }
});
