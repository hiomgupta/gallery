export function guessSet(image) {
  const parts = image.replace(/\\/g, "/").split("/");
  if (parts.length > 2) return parts.slice(1, -1).join(" / ");
  const name = parts.at(-1).replace(/\.[^.]+$/, "")
    .replace(/^\d+[-_](?=[A-Za-z]|\d{8}[_-])/, "");
  const date = name.match(/(?:^|[_\s-])((?:19|20)\d{2})[-_]?(\d{2})[-_]?(\d{2})(?=\D|$)/) ||
    name.match(/^((?:19|20)\d{2})(\d{2})(\d{2})/);
  if (date) {
    const value = `${date[1]}-${date[2]}-${date[3]}`;
    const parsed = new Date(`${value}T00:00:00Z`);
    if (Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value) {
      return value;
    }
  }
  const camera = name.match(/^(DSC|DEN|IMG|GOPR|IDG|PXLCAM)(?=[_\s-]|\d)/i);
  if (camera) return `${camera[1].toUpperCase()} collection`;
  const prefix = name.replace(/[\s_-]*\(?\d[\s\S]*$/, "").replace(/[_-]+/g, " ").trim();
  return prefix && prefix !== name ? prefix : "Other photos";
}

export function groupProjects(projects) {
  const groups = new Map();
  for (const project of projects) {
    const label = guessSet(project.image);
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(project);
  }
  return groups;
}

async function initGrid() {
  const status = document.querySelector("#gridStatus");
  try {
    const response = await fetch("./projects.json");
    if (!response.ok) throw new Error(`Gallery request failed (${response.status})`);
    const projects = await response.json();
    if (!Array.isArray(projects) || !projects.length) throw new Error("No gallery images found");
    const groups = groupProjects(projects);
    const preview = document.querySelector("#gridPreview");
    const previewImage = document.querySelector("#gridImage");
    const caption = document.querySelector("#gridCaption");
    document.querySelector("#gridClose").addEventListener("click", () => preview.close());
    preview.addEventListener("click", event => {
      if (event.target === preview) preview.close();
    });
    preview.addEventListener("close", () => previewImage.removeAttribute("src"));
    previewImage.addEventListener("error", () => {
      caption.textContent = "This image could not be loaded.";
      console.warn("Preview image unavailable:", previewImage.src);
    });

    const folders = document.querySelector("#folderList");
    const album = document.querySelector("#photoSets");
    const albumTitle = document.querySelector("#folderTitle");
    const albumPhotos = document.querySelector("#folderPhotos");
    const failed = new Set();
    let activeFolder;
    let activePhotos = [];
    let activeLabel = "";
    const updateStatus = () => {
      const unavailable = activePhotos.filter(project => failed.has(project.image)).length;
      status.textContent = activeFolder
        ? `${activeLabel} / ${activePhotos.length} photos${unavailable ? ` / ${unavailable} images unavailable` : ""}`
        : `${groups.size} folders / ${projects.length} photos`;
    };
    document.querySelector("#backToFolders").addEventListener("click", () => {
      album.hidden = true;
      albumPhotos.replaceChildren();
      folders.hidden = false;
      const previousFolder = activeFolder;
      activeFolder = undefined;
      activePhotos = [];
      updateStatus();
      previousFolder.focus();
    });

    function openFolder(label, photos, folder) {
      activeFolder = folder;
      activeLabel = label;
      activePhotos = photos;
      albumTitle.textContent = `${label} (${photos.length})`;
      albumPhotos.replaceChildren();
      for (const project of photos) {
        const button = document.createElement("button");
        button.type = "button";
        const image = document.createElement("img");
        image.alt = project.title;
        image.loading = "lazy";
        image.decoding = "async";
        image.width = 400;
        image.height = 400;
        image.addEventListener("error", () => {
          failed.add(project.image);
          button.disabled = true;
          image.alt = `${project.title} (unavailable)`;
          console.warn("Grid image unavailable:", project.image);
          updateStatus();
        }, { once: true });
        image.src = project.image;
        const title = document.createElement("span");
        title.textContent = project.title;
        button.append(image, title);
        button.addEventListener("click", () => {
          caption.textContent = project.title;
          previewImage.alt = project.title;
          previewImage.src = project.image;
          preview.showModal();
        });
        albumPhotos.appendChild(button);
      }
      folders.hidden = true;
      album.hidden = false;
      updateStatus();
      albumTitle.focus();
      window.scrollTo(0, 0);
    }

    for (const [label, photos] of groups) {
      const folder = document.createElement("button");
      folder.type = "button";
      folder.className = "folder-card";
      folder.setAttribute("aria-label", `Open ${label}, ${photos.length} photos`);
      const cover = document.createElement("img");
      cover.alt = "";
      cover.loading = "lazy";
      cover.decoding = "async";
      cover.width = 400;
      cover.height = 300;
      cover.addEventListener("error", () => {
        cover.hidden = true;
        console.warn("Folder cover unavailable:", photos[0].image);
      }, { once: true });
      cover.src = photos[0].image;
      const name = document.createElement("strong");
      name.textContent = label;
      const count = document.createElement("span");
      count.textContent = `${photos.length} photos`;
      folder.append(cover, name, count);
      folder.addEventListener("click", () => openFolder(label, photos, folder));
      folders.appendChild(folder);
    }
    updateStatus();
  } catch (error) {
    console.error("Could not load photo sets:", error);
    status.textContent = "Could not load photos. Please refresh to try again.";
  }
}

if (typeof document !== "undefined") initGrid();
