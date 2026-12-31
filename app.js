const SETTINGS_KEY = "tropadrop-settings";
const LIBRARY_KEY = "tropadrop-library";
const MAX_DELIVERY_DIMENSION = 1920;
const DEFAULT_SETTINGS = {
  cloudName: "wqchithj",
  uploadPreset: "tropadrop_videos",
};

const settingsForm = document.querySelector("#settings-form");
const cloudNameInput = document.querySelector("#cloud-name");
const uploadPresetInput = document.querySelector("#upload-preset");
const fileInput = document.querySelector("#video-files");
const dropZone = document.querySelector("#drop-zone");
const queue = document.querySelector("#upload-queue");
const message = document.querySelector("#message");
const library = document.querySelector("#video-library");
const videoCount = document.querySelector("#video-count");

let settings = loadSettings();
let videos = loadLibrary();

if (settings) {
  cloudNameInput.value = settings.cloudName;
  uploadPresetInput.value = settings.uploadPreset;
}
renderLibrary();

settingsForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const nextSettings = {
    cloudName: cloudNameInput.value.trim(),
    uploadPreset: uploadPresetInput.value.trim(),
  };

  if (!nextSettings.cloudName || !nextSettings.uploadPreset) {
    showMessage("Ilagay ang Cloud name at unsigned upload preset.", true);
    return;
  }

  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(nextSettings));
    settings = nextSettings;
    showMessage("Na-save ang setup. Puwede ka nang mag-upload.");
  } catch (error) {
    showMessage(`Hindi ma-save ang setup sa browser na ito: ${error.message}`, true);
  }
});

fileInput.addEventListener("change", () => {
  uploadFiles(Array.from(fileInput.files || []));
  fileInput.value = "";
});

dropZone.addEventListener("dragover", (event) => {
  event.preventDefault();
  dropZone.classList.add("is-dragging");
});

dropZone.addEventListener("dragleave", (event) => {
  if (!dropZone.contains(event.relatedTarget)) {
    dropZone.classList.remove("is-dragging");
  }
});

dropZone.addEventListener("drop", (event) => {
  event.preventDefault();
  dropZone.classList.remove("is-dragging");
  uploadFiles(Array.from(event.dataTransfer.files || []));
});

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null");
    if (!saved) return { ...DEFAULT_SETTINGS };
    if (typeof saved.cloudName !== "string" || typeof saved.uploadPreset !== "string") {
      throw new Error("Invalid saved settings");
    }
    return {
      cloudName: saved.cloudName.trim() || DEFAULT_SETTINGS.cloudName,
      uploadPreset: saved.uploadPreset.trim() || DEFAULT_SETTINGS.uploadPreset,
    };
  } catch (error) {
    showMessage(`Hindi mabasa ang naka-save na setup: ${error.message}`, true);
    return null;
  }
}

function loadLibrary() {
  try {
    const saved = JSON.parse(localStorage.getItem(LIBRARY_KEY) || "[]");
    if (!Array.isArray(saved)) throw new Error("Invalid saved video list");
    return saved.filter((video) =>
      video &&
      typeof video.name === "string" &&
      typeof video.originalUrl === "string" &&
      typeof video.publicId === "string" &&
      typeof video.createdAt === "string"
    );
  } catch (error) {
    showMessage(`Hindi maibalik ang saved video list: ${error.message}`, true);
    return [];
  }
}

async function uploadFiles(files) {
  if (!files.length) return;
  if (!settings) {
    showMessage("I-save muna ang Cloud name at unsigned upload preset sa setup sa itaas.", true);
    document.querySelector("#setup-heading").scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }

  const invalidFiles = files.filter((file) => !file.type.startsWith("video/"));
  if (invalidFiles.length) {
    showMessage(`Video files lang ang puwedeng i-upload. Hindi isinama: ${invalidFiles.map((file) => file.name).join(", ")}`, true);
  } else {
    showMessage("");
  }

  for (const file of files.filter((item) => item.type.startsWith("video/"))) {
    await uploadOne(file);
  }
}

function uploadOne(file) {
  return new Promise((resolve) => {
    const item = document.createElement("div");
    item.className = "queue-item";
    const top = document.createElement("div");
    top.className = "queue-top";
    const name = document.createElement("span");
    name.className = "queue-name";
    name.textContent = file.name;
    const status = document.createElement("span");
    status.className = "queue-status";
    status.textContent = "Naghahanda…";
    const track = document.createElement("div");
    track.className = "progress-track";
    const bar = document.createElement("div");
    bar.className = "progress-bar";
    track.append(bar);
    top.append(name, status);
    item.append(top, track);
    queue.prepend(item);

    const request = new XMLHttpRequest();
    request.open("POST", `https://api.cloudinary.com/v1_1/${encodeURIComponent(settings.cloudName)}/video/upload`);
    request.responseType = "json";
    request.upload.addEventListener("progress", (event) => {
      if (!event.lengthComputable) {
        status.textContent = "Nag-a-upload…";
        return;
      }
      const percent = Math.round((event.loaded / event.total) * 100);
      bar.style.width = `${percent}%`;
      status.textContent = `${percent}%`;
    });
    request.addEventListener("load", () => {
      if (request.status < 200 || request.status >= 300) {
        const detail = request.response?.error?.message || `Upload failed (HTTP ${request.status}).`;
        status.textContent = "Hindi natuloy";
        status.classList.add("error");
        showMessage(`${file.name}: ${detail}`, true);
        resolve();
        return;
      }

      const result = request.response;
      if (!result || typeof result.secure_url !== "string" || typeof result.public_id !== "string") {
        status.textContent = "Hindi mabasa ang sagot";
        status.classList.add("error");
        showMessage(`${file.name}: Hindi valid ang upload response mula sa Cloudinary.`, true);
        resolve();
        return;
      }
      const uploaded = {
        name: file.name,
        originalUrl: result.secure_url,
        publicId: result.public_id,
        bytes: result.bytes,
        width: result.width,
        height: result.height,
        duration: result.duration,
        createdAt: new Date().toISOString(),
      };
      videos.unshift(uploaded);
      saveLibrary();
      status.textContent = "Tapos na";
      bar.style.width = "100%";
      renderLibrary();
      showMessage(`Na-upload ang ${file.name}. Kopyahin ang link para ma-share.`);
      resolve();
    });
    request.addEventListener("error", () => {
      status.textContent = "Network error";
      status.classList.add("error");
      showMessage(`Hindi ma-upload ang ${file.name}. I-check ang internet connection at subukan ulit.`, true);
      resolve();
    });
    request.addEventListener("abort", () => {
      status.textContent = "Kinansela";
      status.classList.add("error");
      resolve();
    });

    const formData = new FormData();
    formData.append("file", file);
    formData.append("upload_preset", settings.uploadPreset);
    status.textContent = "Nag-a-upload…";
    request.send(formData);
  });
}

function saveLibrary() {
  try {
    localStorage.setItem(LIBRARY_KEY, JSON.stringify(videos));
  } catch (error) {
    showMessage(`Na-upload ang video pero hindi ma-save ang listahan sa browser: ${error.message}. Itabi agad ang link.`, true);
  }
}

function renderLibrary() {
  library.replaceChildren();
  videoCount.textContent = `${videos.length} ${videos.length === 1 ? "video" : "videos"}`;

  if (!videos.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    const icon = document.createElement("span");
    icon.className = "empty-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = "↗";
    const text = document.createElement("p");
    text.append("Wala pang videos dito.");
    const hint = document.createElement("span");
    hint.textContent = "Pagkatapos mag-upload, nandito ang share link.";
    text.append(document.createElement("br"), hint);
    empty.append(icon, text);
    library.append(empty);
    return;
  }

  for (const video of videos) {
    const card = document.createElement("article");
    card.className = "video-card";
    const info = document.createElement("div");
    info.className = "video-info";
    const title = document.createElement("p");
    title.className = "video-name";
    title.textContent = video.name;
    const meta = document.createElement("p");
    meta.className = "video-meta";
    const dimensions = video.width && video.height ? `${video.width} × ${video.height}` : "Video";
    meta.textContent = `${dimensions} · ${formatBytes(video.bytes)} · ${formatDate(video.createdAt)}`;
    info.append(title, meta);

    const actions = document.createElement("div");
    actions.className = "video-actions";
    const share = document.createElement("button");
    share.className = "action-link";
    share.type = "button";
    share.textContent = "Kopyahin download link";
    share.addEventListener("click", () => copyLink(optimizedDownloadUrl(video.originalUrl)));
    const download = document.createElement("a");
    download.className = "action-link primary";
    download.href = optimizedDownloadUrl(video.originalUrl);
    download.target = "_blank";
    download.rel = "noreferrer";
    download.textContent = "Download hanggang 1080p";
    download.setAttribute("aria-label", `Download ${video.name}, optimized up to 1080p`);
    actions.append(share, download);
    card.append(info, actions);
    library.append(card);
  }
}

function optimizedDownloadUrl(originalUrl) {
  const uploadSegment = "/video/upload/";
  if (!originalUrl.includes(uploadSegment)) return originalUrl;
  const transform = `c_limit,w_${MAX_DELIVERY_DIMENSION},h_1080,vc_h264,q_auto:good,f_mp4,fl_attachment`;
  return originalUrl.replace(uploadSegment, `${uploadSegment}${transform}/`);
}

async function copyLink(url) {
  try {
    await navigator.clipboard.writeText(url);
    showMessage("Link copied! I-send sa tropa mo.");
  } catch (error) {
    showMessage(`Hindi makopya ang link: ${error.message}. Buksan ang video at kopyahin ang URL sa address bar.`, true);
  }
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return "Laki unknown";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unknown" : date.toLocaleDateString("fil-PH");
}

function showMessage(text, isError = false) {
  message.textContent = text;
  message.hidden = !text;
  message.classList.toggle("error", isError);
}
