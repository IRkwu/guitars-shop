import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { useCatalogGallery } from "../../src/features/admin/catalog/hooks/useCatalogGallery.js";

const revision = {
  id: "00000000-0000-4000-8000-000000000090",
  resourceKind: "guitar",
  status: "open",
  version: 3,
};
const initialGallery = { photos: [], coverId: null };
const uploadIds = {
  "front.png": "00000000-0000-4000-8000-000000000001",
  "back.png": "00000000-0000-4000-8000-000000000002",
};

window.__acceptedGalleries = [];
window.__uploadNames = [];
window.__uploadRenderCounts = [];
window.__renderCount = 0;

function Harness() {
  window.__renderCount += 1;
  const [gallery, setGallery] = useState(initialGallery);
  const media = useCatalogGallery({
    enabled: true,
    canRead: true,
    revision,
    gallery,
    scopeKey: "authenticated:user-1:admin:editor:guitar:gallery-aurora",
    onChange: (nextGallery) => {
      window.__acceptedGalleries.push(nextGallery);
      setGallery(nextGallery);
    },
    onUpload: async (file) => {
      window.__uploadNames.push(file.name);
      window.__uploadRenderCounts.push(window.__renderCount);
      const id = uploadIds[file.name];
      return {
        id,
        revisionId: revision.id,
        mimeType: "image/png",
        byteSize: file.size,
        width: 1,
        height: 1,
        previewPath: `/api/v1/admin/catalog/media/${id}`,
      };
    },
  });

  return React.createElement(
    "main",
    null,
    React.createElement("input", {
      id: "gallery-files",
      type: "file",
      multiple: true,
      onChange: media.onFileChange,
    }),
    React.createElement(
      "button",
      {
        id: "gallery-upload",
        type: "button",
        disabled: !media.canUpload,
        onClick: () => {
          window.__uploadPromise = media.upload().then((result) => {
            window.__uploadResult = result;
            return result;
          });
        },
      },
      "Upload"
    ),
    React.createElement(
      "output",
      { id: "gallery-state" },
      JSON.stringify({
        gallery,
        pendingFiles: media.pendingFiles,
        canUpload: media.canUpload,
        capabilitiesStatus: media.capabilitiesStatus,
      })
    )
  );
}

createRoot(document.getElementById("root")).render(React.createElement(Harness));
