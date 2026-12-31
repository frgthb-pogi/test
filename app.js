const CLOUD_NAME = "wqchithj";
const UPLOAD_PRESET = "tropadrop_videos";
const GALLERY_API_URL = "https://tropadrop-api.onrender.com/api/videos";
const GALLERY_TAG = "tropadrop";
const MAX_DELIVERY_DIMENSION = 1920;
const LOCAL_LIBRARY_KEY = "tropadrop-library";

const fileInput = document.querySelector("#video-files");
const uploadButton = document.querySelector("#upload-button");
const refreshButton = document.querySelector("#refresh-button");
const searchInput = document.querySelector("#search-input");
const queue = document.querySelector("#upload-queue");
const message = document.querySelector("#message");
const library = document.querySelector("#video-library");
let videos = [];

uploadButton.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => {
  uploadFiles(Array.from(fileInput.files || []));
  fileInput.value = "";
});
refreshButton.addEventListener("click", loadVideos);
searchInput.addEventListener("input", renderLibrary);

loadVideos();

async function loadVideos() {
  refreshButton.disabled = true;
  library.replaceChildren(createEmptyState("Loading videos…"));
  try {
    const response = await fetch(GALLERY_API_URL, { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || `Gallery request failed (HTTP ${response.status}).`);
    }
    if (!Array.isArray(result.videos)) {
      throw new Error("The gallery returned an invalid response.");
    }
    videos = mergeVideos(result.videos.filter(isVideoRecord), loadLocalVideos());
    renderLibrary();
    const localCount = videos.filter((video) => video.localOnly).length;
    showMessage(localCount
      ? `${localCount} video(s) are saved only in this browser; tag them in Cloudinary to share them.`
      : videos.length ? "" : "Wala pang uploaded na videos.", localCount > 0);
  } catch (error) {
    videos = loadLocalVideos();
    renderLibrary();
    showMessage(videos.length
      ? `Hindi ma-load ang shared gallery. Ipinapakita muna ang ${videos.length} video(s) na naka-save sa browser na ito.`
      : `Hindi ma-load ang shared gallery: ${error.message}`, true);
  } finally {
    refreshButton.disabled = false;
  }
}

function isVideoRecord(video) {
  return video &&
    typeof video.name === "string" &&
    typeof video.secureUrl === "string" &&
    typeof video.createdAt === "string";
}

function renderLibrary() {
  const query = searchInput.value.trim().toLocaleLowerCase();
  const visibleVideos = videos.filter((video) => video.name.toLocaleLowerCase().includes(query));
  library.replaceChildren();
  if (!visibleVideos.length) {
    library.append(createEmptyState(query ? "Walang tugmang videos." : "Wala pang uploaded na videos."));
    return;
  }

  for (const video of visibleVideos) {
    const row = document.createElement("article");
    row.className = "file-row";
    const icon = document.createElement("span");
    icon.className = "file-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = "▶";
    const details = document.createElement("div");
    details.className = "file-details";
    const name = document.createElement("p");
    name.className = "file-name";
    name.textContent = video.name;
    const meta = document.createElement("p");
    meta.className = "file-meta";
    const dimensions = video.width && video.height ? `${video.width} × ${video.height}` : "Video";
    const localNote = video.localOnly ? " · This browser only" : "";
    meta.textContent = `${dimensions} · ${formatBytes(video.bytes)} · ${formatDate(video.createdAt)}${localNote}`;
    details.append(name, meta);
    const download = document.createElement("a");
    download.className = "download-button";
    download.href = optimizedDownloadUrl(video.secureUrl);
    download.textContent = "Download";
    download.setAttribute("aria-label", `Download ${video.name}, optimized up to 1080p`);
    row.append(icon, details, download);
    library.append(row);
  }
}

function createEmptyState(text) {
  const empty = document.createElement("div");
  empty.className = "empty-state";
  empty.textContent = text;
  return empty;
}

async function uploadFiles(files) {
  const videoFiles = files.filter((file) => file.type.startsWith("video/"));
  const invalidFiles = files.filter((file) => !file.type.startsWith("video/"));
  if (invalidFiles.length) {
    showMessage(`Video files lang ang puwedeng i-upload. Hindi isinama: ${invalidFiles.map((file) => file.name).join(", ")}`, true);
  } else if (videoFiles.length) {
    showMessage("");
  }
  for (const file of videoFiles) {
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
    status.textContent = "Uploading…";
    const track = document.createElement("div");
    track.className = "progress-track";
    const bar = document.createElement("div");
    bar.className = "progress-bar";
    track.append(bar);
    top.append(name, status);
    item.append(top, track);
    queue.prepend(item);

    const request = new XMLHttpRequest();
    request.open("POST", `https://api.cloudinary.com/v1_1/${encodeURIComponent(CLOUD_NAME)}/video/upload`);
    request.responseType = "json";
    request.upload.addEventListener("progress", (event) => {
      if (!event.lengthComputable) return;
      const percent = Math.round((event.loaded / event.total) * 100);
      bar.style.width = `${percent}%`;
      status.textContent = `${percent}%`;
    });
    request.addEventListener("load", async () => {
      if (request.status < 200 || request.status >= 300) {
        const detail = request.response?.error?.message || `Upload failed (HTTP ${request.status}).`;
        setQueueError(status, detail);
        showMessage(`Hindi na-upload ang ${file.name}: ${detail}`, true);
        resolve();
        return;
      }
      if (!request.response ||
          typeof request.response.secure_url !== "string" ||
          typeof request.response.public_id !== "string") {
        setQueueError(status, "Invalid upload response.");
        showMessage(`Hindi mabasa ang matagumpay na upload response para sa ${file.name}.`, true);
        resolve();
        return;
      }
      status.textContent = "Uploaded";
      bar.style.width = "100%";
      saveLocalVideo({
        name: file.name,
        originalUrl: request.response.secure_url,
        publicId: request.response.public_id,
        bytes: request.response.bytes,
        width: request.response.width,
        height: request.response.height,
        createdAt: new Date().toISOString(),
      });
      showMessage(`${file.name} uploaded. Refreshing shared gallery…`);
      await loadVideos();
      resolve();
    });
    request.addEventListener("error", () => {
      setQueueError(status, "Network error.");
      showMessage(`Hindi ma-upload ang ${file.name}. I-check ang internet connection.`, true);
      resolve();
    });
    request.addEventListener("abort", () => {
      setQueueError(status, "Cancelled.");
      resolve();
    });

    const formData = new FormData();
    formData.append("file", file);
    formData.append("upload_preset", UPLOAD_PRESET);
    formData.append("tags", GALLERY_TAG);
    request.send(formData);
  });
}

function setQueueError(status, text) {
  status.textContent = text;
  status.classList.add("error");
}

function loadLocalVideos() {
  try {
    const saved = JSON.parse(localStorage.getItem(LOCAL_LIBRARY_KEY) || "[]");
    if (!Array.isArray(saved)) throw new Error("Invalid local video list.");
    return saved
      .filter((video) => video && typeof video.name === "string" && typeof video.originalUrl === "string")
      .map((video) => ({
        name: video.name,
        secureUrl: video.originalUrl,
        bytes: video.bytes,
        width: video.width,
        height: video.height,
        createdAt: typeof video.createdAt === "string" ? video.createdAt : "",
        localOnly: true,
      }));
  } catch (error) {
    showMessage(`Hindi mabasa ang mga video na naka-save sa browser: ${error.message}`, true);
    return [];
  }
}

function mergeVideos(sharedVideos, localVideos) {
  const sharedUrls = new Set(sharedVideos.map((video) => video.secureUrl));
  return [
    ...sharedVideos,
    ...localVideos.filter((video) => !sharedUrls.has(video.secureUrl)),
  ];
}

function saveLocalVideo(video) {
  try {
    const saved = JSON.parse(localStorage.getItem(LOCAL_LIBRARY_KEY) || "[]");
    const videosInBrowser = Array.isArray(saved) ? saved : [];
    const filtered = videosInBrowser.filter((item) => item && item.originalUrl !== video.originalUrl);
    localStorage.setItem(LOCAL_LIBRARY_KEY, JSON.stringify([video, ...filtered]));
  } catch (error) {
    showMessage(`Na-upload ang video pero hindi ma-save ang local backup: ${error.message}`, true);
  }
}

function optimizedDownloadUrl(originalUrl) {
  const uploadSegment = "/video/upload/";
  if (!originalUrl.includes(uploadSegment)) return originalUrl;
  const transform = `c_limit,w_${MAX_DELIVERY_DIMENSION},h_1080,vc_h264,q_auto:good,f_mp4,fl_attachment`;
  return originalUrl.replace(uploadSegment, `${uploadSegment}${transform}/`);
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return "Size unknown";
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
