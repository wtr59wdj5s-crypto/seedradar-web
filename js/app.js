import { SeedEngine } from "./engine-client.js";
import { DEFAULT_ZOOM, MAX_ZOOM, MIN_ZOOM, MapView } from "./map-view.js";
import { STRUCTURES, STRUCTURE_BY_NAME, DEFAULT_FINDER_TARGETS } from "./structures.js";
import {
  SeedInputError,
  clamp,
  describeSeedInput,
  formatDistance,
  formatInt,
  formatSeed,
  parseSeedInput,
  randomSeed,
} from "./seed.js";
import { biomeLabel } from "./biomes.js";
import { initI18n, localize, toggleLanguage } from "./i18n.js";

const STORAGE_KEY = "seed-compass-v1";
const DEFAULT_SEED_TEXT = "123456789";
const DEFAULT_EMPTY_RESULTS = Object.freeze({
  title: "还没有结果",
  text: "选择目标结构，然后开始寻找或验证当前种子。结果会出现在这里，并可一键在地图中打开。",
});
const RANGE_MIN = 500;
const RANGE_MAX = 5000;
const RANGE_STEP = 250;
const BEDROCK_VERSIONS = Object.freeze([
  { value: 28, label: "1.21" },
  { value: 25, label: "1.20" },
  { value: 24, label: "1.19" },
  { value: 22, label: "1.18" },
]);

const state = {
  mode: "explore",
  edition: "java",
  versionValue: null,
  seed: null,
  spawn: null,
  view: { centerX: 0, centerZ: 0, zoom: DEFAULT_ZOOM },
  selectedStructures: new Set(),
  finder: {
    mode: "random",
    targets: new Set(),
    maxDistance: 1500,
    count: 3,
  },
  finderRunning: false,
  results: [],
  emptyResults: { ...DEFAULT_EMPTY_RESULTS },
};

const el = {};
let engine = null;
let mapView = null;
let finderWorker = null;
let deferredInstallPrompt = null;
let persistTimer = 0;
let toastTimer = 0;
let serviceWorkerReady = false;
let lastSearchError = null;
let lastMapErrorAt = 0;
let lastScaleZoom = null;
let lastScaleNarrow = null;

function $(id) {
  return document.getElementById(id);
}

function cacheDom() {
  const ids = [
    "langToggle", "installBtn", "androidDownloadBtn", "aboutBtn", "offlinePill", "offlinePillText",
    "editionPill", "editionJavaBtn", "editionBedrockBtn", "bedrockBanner", "modeTabs",
    "exploreTab", "findTab", "explorePane", "findPane",
    "versionSelect", "versionNote",
    "seedInput", "seedHint", "randomSeedBtn", "applySeedBtn", "shareBtn", "copySeedBtn",
    "spawnStat", "centerStat", "spawnCoords", "centerCoords", "structureCard",
    "jumpX", "jumpZ", "jumpBtn",
    "structureChips", "selectAllStructures", "clearStructures", "structureCountLabel",
    "finderModeRandom", "finderModeCheck", "finderModeHelp",
    "finderChips", "maxDistance", "maxDistanceOutput", "findCount", "finderVersionLabel",
    "findCountBlock", "startFindLabel",
    "startFindBtn", "stopFindBtn", "findProgress", "findProgressText", "findProgressFound",
    "findProgressBar", "findProgressBarOuter", "findProgressNote", "clearResultsBtn", "findResults", "resultsTitle",
    "mapShell", "mapCanvas", "seedPill", "seedPillVersion", "seedPillValue",
    "zoomInBtn", "zoomOutBtn", "locateBtn", "originBtn", "fullscreenBtn",
    "mapScale", "mapScaleBar", "mapScaleLabel",
    "mapCoords", "mapBiome", "mapTooltip", "panel",
    "aboutDialog", "closeAboutBtn", "aboutDoneBtn",
    "installDialog", "closeInstallBtn", "installDoneBtn",
    "toast", "bootOverlay", "bootMessage", "bootRetryBtn",
  ];
  for (const id of ids) el[id] = $(id);
}

// --------------------------------------------------------------- persistence

function readSavedState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw);
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

function readHashState() {
  const raw = location.hash.replace(/^#/, "");
  if (!raw) return null;
  const params = new URLSearchParams(raw);
  const result = {};

  if (params.has("v")) {
    const value = Number(params.get("v"));
    if (Number.isFinite(value)) result.version = Math.trunc(value);
  }
  if (params.has("seed")) result.seed = params.get("seed");
  for (const key of ["x", "z", "zoom"]) {
    if (!params.has(key)) continue;
    const value = Number(params.get(key));
    if (Number.isFinite(value)) result[key] = value;
  }
  if (params.has("s")) {
    result.structures = params.get("s").split(",").map((name) => name.trim()).filter(Boolean);
  }
  if (params.get("m") === "find" || params.get("m") === "explore") {
    result.mode = params.get("m");
  }
  const edition = params.get("e") ?? params.get("edition");
  if (edition === "java" || edition === "bedrock") result.edition = edition;
  return result;
}

function bedrockVersionValue(value) {
  const version = Number(value);
  if (BEDROCK_VERSIONS.some((item) => item.value === version)) return version;
  if (version >= 26) return BEDROCK_VERSIONS[0].value;
  if (version >= 25) return 25;
  if (version >= 23) return 24;
  return BEDROCK_VERSIONS[BEDROCK_VERSIONS.length - 1].value;
}

function availableStructureNames(versionValue) {
  return STRUCTURES
    .filter((structure) => engine.isStructureAvailable(structure.name, versionValue))
    .map((structure) => structure.name);
}

function pickFinite(...values) {
  for (const value of values) {
    const number = Number(value);
    if (Number.isFinite(number)) return number;
  }
  return 0;
}

function initStateFromStorage() {
  const saved = readSavedState() || {};
  const hash = readHashState() || {};
  const fallbackVersion = engine.defaultVersion.value;
  const hasHash = Object.keys(hash).length > 0;
  const edition = hash.edition ?? (!hasHash && saved.edition === "bedrock" ? "bedrock" : "java");

  let versionValue = Number(hash.version ?? saved.version ?? fallbackVersion);
  if (!engine.getVersion(versionValue)) versionValue = fallbackVersion;
  if (edition === "bedrock") versionValue = bedrockVersionValue(versionValue);

  let seed;
  try {
    seed = parseSeedInput(hash.seed ?? saved.seed ?? DEFAULT_SEED_TEXT);
  } catch {
    seed = parseSeedInput(DEFAULT_SEED_TEXT);
  }

  const zoomSource = pickFinite(hash.zoom, saved.view?.zoom, DEFAULT_ZOOM);
  const view = {
    centerX: pickFinite(hash.x, saved.view?.centerX, 0),
    centerZ: pickFinite(hash.z, saved.view?.centerZ, 0),
    zoom: clamp(zoomSource, MIN_ZOOM, MAX_ZOOM),
  };

  const available = availableStructureNames(versionValue);
  const rawStructures = Array.isArray(hash.structures)
    ? hash.structures
    : Array.isArray(saved.structures)
      ? saved.structures
      : STRUCTURES.filter((structure) => structure.defaultLayer).map((structure) => structure.name);
  const selected = new Set(rawStructures.filter((name) => available.includes(name)));

  const rawTargets = Array.isArray(saved.finder?.targets)
    ? saved.finder.targets
    : DEFAULT_FINDER_TARGETS;
  const targets = new Set(rawTargets.filter((name) => available.includes(name)));
  if (targets.size === 0) {
    const fallback = STRUCTURES.find((structure) => available.includes(structure.name));
    if (fallback) targets.add(fallback.name);
  }

  const savedMaxDistance = Number(saved.finder?.maxDistance);
  const maxDistance = Number.isFinite(savedMaxDistance)
    ? clamp(Math.round(savedMaxDistance / RANGE_STEP) * RANGE_STEP, RANGE_MIN, RANGE_MAX)
    : 1500;
  const savedCount = Number(saved.finder?.count);
  const count = [1, 2, 3, 5, 8, 10].includes(savedCount) ? savedCount : 3;

  state.finder.mode = saved.finder?.mode === "check" ? "check" : "random";
  state.edition = edition;
  state.versionValue = versionValue;
  state.seed = seed;
  state.view = view;
  state.selectedStructures = selected;
  state.finder.targets = targets;
  state.finder.maxDistance = maxDistance;
  state.finder.count = count;
  state.mode =
    edition === "bedrock"
      ? "explore"
      : hash.mode === "find" || saved.mode === "find"
        ? "find"
        : "explore";
}

function serializableState() {
  return {
    edition: state.edition,
    version: state.versionValue,
    seed: formatSeed(state.seed),
    view: {
      centerX: Math.round(state.view.centerX),
      centerZ: Math.round(state.view.centerZ),
      zoom: Number(state.view.zoom.toFixed(4)),
    },
    structures: STRUCTURES
      .map((structure) => structure.name)
      .filter((name) => state.selectedStructures.has(name)),
    mode: state.mode,
    finder: {
      mode: state.finder.mode,
      targets: STRUCTURES
        .map((structure) => structure.name)
        .filter((name) => state.finder.targets.has(name)),
      maxDistance: state.finder.maxDistance,
      count: state.finder.count,
    },
  };
}

function buildHash() {
  const params = new URLSearchParams();
  params.set("v", String(state.versionValue));
  params.set("seed", formatSeed(state.seed));
  params.set("x", String(Math.round(state.view.centerX)));
  params.set("z", String(Math.round(state.view.centerZ)));
  params.set("zoom", state.view.zoom.toFixed(3));
  params.set(
    "s",
    STRUCTURES.map((structure) => structure.name)
      .filter((name) => state.selectedStructures.has(name))
      .join(","),
  );
  params.set("m", state.mode);
  params.set("e", state.edition);
  return `#${params.toString()}`;
}

function persistNow() {
  window.clearTimeout(persistTimer);
  persistTimer = 0;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(serializableState()));
  } catch {
    // Private mode or a full storage quota should not break map interaction.
  }
  try {
    history.replaceState(null, "", buildHash());
  } catch {
    // History may be unavailable in sandboxed webviews.
  }
}

function schedulePersist() {
  if (persistTimer) return;
  persistTimer = window.setTimeout(() => {
    persistTimer = 0;
    persistNow();
  }, 220);
}

// ------------------------------------------------------------------- toasts

function showToast(message, duration = 2400) {
  if (!el.toast || !message) return;
  el.toast.textContent = message;
  el.toast.classList.add("is-visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    el.toast.classList.remove("is-visible");
  }, duration);
}

async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy path below.
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.left = "-9999px";
  area.style.top = "0";
  document.body.appendChild(area);
  area.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    area.remove();
  }
}

// --------------------------------------------------------------- UI snippets

function setSeedHint(message, style = "") {
  el.seedHint.textContent = message;
  el.seedHint.classList.toggle("is-error", style === "error");
  el.seedHint.classList.toggle("is-text", style === "text");
}

function updateSeedHint() {
  const text = el.seedInput.value;
  try {
    const info = describeSeedInput(text);
    setSeedHint(info.text, info.kind === "text" ? "text" : info.kind === "empty" ? "" : "");
  } catch {
    setSeedHint("无法解析这个种子。", "error");
  }
}

function versionLabel(versionValue = state.versionValue) {
  if (state.edition === "bedrock") {
    const match = BEDROCK_VERSIONS.find((item) => item.value === versionValue);
    return match ? `Bedrock ${match.label}` : "Bedrock";
  }
  return engine.getVersion(versionValue)?.label || "未知版本";
}

function populateVersionOptions() {
  const entries = state.edition === "bedrock"
    ? BEDROCK_VERSIONS.map((version) => ({
        value: version.value,
        label: version.label,
        title: "基岩版 Beta 群系参考",
      }))
    : engine.versionsNewestFirst.map((version) => ({
        value: version.value,
        label: version.label,
        title: `Cubiomes 版本标签：${version.engineLabel}`,
      }));

  el.versionSelect.replaceChildren(
    ...entries.map((entry) => {
      const option = document.createElement("option");
      option.value = String(entry.value);
      option.textContent = entry.label;
      option.title = entry.title;
      return option;
    }),
  );
  el.versionSelect.value = String(state.versionValue);
}

function applyEditionUi() {
  const isBedrock = state.edition === "bedrock";
  el.editionJavaBtn.classList.toggle("is-active", !isBedrock);
  el.editionBedrockBtn.classList.toggle("is-active", isBedrock);
  el.editionJavaBtn.setAttribute("aria-pressed", String(!isBedrock));
  el.editionBedrockBtn.setAttribute("aria-pressed", String(isBedrock));
  el.bedrockBanner.hidden = !isBedrock;
  el.modeTabs.classList.toggle("is-single", isBedrock);
  el.findTab.hidden = isBedrock;
  el.findTab.disabled = isBedrock;
  el.structureCard.hidden = isBedrock;
  el.spawnStat.hidden = isBedrock;
  el.locateBtn.hidden = isBedrock;
  el.versionSelect.setAttribute(
    "aria-label",
    isBedrock ? "Minecraft 基岩版 Beta 版本" : "Minecraft Java 版本",
  );
  if (el.editionPill) {
    el.editionPill.textContent = isBedrock ? "BEDROCK BETA" : "JAVA EDITION";
  }
  document.documentElement.classList.toggle("is-bedrock-beta", isBedrock);
}

function handleEditionChange(edition) {
  const nextEdition = edition === "bedrock" ? "bedrock" : "java";
  if (nextEdition === state.edition) return;
  if (state.finderRunning) {
    showToast("正在寻找种子，请先停止");
    return;
  }

  state.edition = nextEdition;
  state.mode = "explore";
  if (nextEdition === "bedrock") {
    state.versionValue = bedrockVersionValue(state.versionValue);
  }
  state.results = [];
  state.emptyResults = { ...DEFAULT_EMPTY_RESULTS };
  el.findProgress.hidden = true;
  el.findProgressNote.textContent = "结构越稀有、半径越小，需要尝试的种子就越多。";

  populateVersionOptions();
  applyEditionUi();
  setMode(state.mode);
  commitWorld({
    seed: state.seed,
    view: state.view,
    toastText: nextEdition === "bedrock"
      ? "已切换到基岩版 Beta（仅群系预览）"
      : "已切换到 Java 版",
  });
  renderResults();
}

function updateFinderVersionUi() {
  el.finderVersionLabel.textContent = versionLabel();
  el.versionNote.textContent = state.edition === "bedrock"
    ? "群系参考 · 仅 1.18+"
    : `Java 1.7 – ${engine.versionsNewestFirst[0]?.label || "1.21.4"}`;
}

function syncCenterHud() {
  el.centerCoords.textContent = `X ${formatInt(state.view.centerX)} · Z ${formatInt(state.view.centerZ)}`;
}

function niceScaleDistance(maxBlocks) {
  const safe = Math.max(Number(maxBlocks) || 0, 1e-9);
  const base = 10 ** Math.floor(Math.log10(safe));
  let nice = base;
  for (const step of [1, 2, 5, 10]) {
    if (step * base <= safe + 1e-9) nice = step * base;
  }
  return nice;
}

function updateScaleBar(force = false) {
  if (!el.mapScale || !el.mapScaleBar || !el.mapScaleLabel) return;
  const zoom = Number(state.view?.zoom);
  if (!Number.isFinite(zoom) || zoom <= 0) return;
  const narrow = window.matchMedia("(max-width: 1023px)").matches;
  if (!force && zoom === lastScaleZoom && narrow === lastScaleNarrow) return;
  lastScaleZoom = zoom;
  lastScaleNarrow = narrow;
  const maxBarPx = narrow ? 64 : 84;
  const distance = niceScaleDistance(maxBarPx / zoom);
  el.mapScaleBar.style.width = `${Math.max(1, distance * zoom).toFixed(1)}px`;
  el.mapScaleLabel.textContent = `${formatInt(distance)} 格`;
  el.mapScale.hidden = false;
}

function setReadout(x, z, biomeName = null) {
  el.mapCoords.textContent = `X ${formatInt(x)} · Z ${formatInt(z)}`;
  if (biomeName !== null) {
    el.mapBiome.textContent = biomeLabel(biomeName);
  }
}

function updateReadoutToCenter() {
  if (!engine || !state.seed) return;
  const x = Math.round(state.view.centerX);
  const z = Math.round(state.view.centerZ);
  const biomeId = engine.biomeIdAtBlock(x, z);
  const name = engine.biomeName(biomeId, state.versionValue);
  setReadout(x, z, name);
  el.mapBiome.textContent = biomeLabel(name);
}

function hideMapTooltip() {
  el.mapTooltip.hidden = true;
}

function resetReadout() {
  hideMapTooltip();
  updateReadoutToCenter();
}

function syncWorldUi() {
  el.seedInput.value = formatSeed(state.seed);
  el.seedPillValue.textContent = formatSeed(state.seed);
  el.seedPillVersion.textContent = versionLabel();
  el.versionSelect.value = String(state.versionValue);
  el.spawnCoords.textContent = state.spawn
    ? `X ${formatInt(state.spawn.x)} · Z ${formatInt(state.spawn.z)}`
    : "—";
  updateSeedHint();
  updateFinderVersionUi();
  updateFinderModeUi();
  syncCenterHud();
  updateScaleBar();
  updateRangeUi();
  updateProgressUi();
}

function updateFinderModeUi() {
  const isCheck = state.finder.mode === "check";
  el.finderModeRandom.classList.toggle("is-active", !isCheck);
  el.finderModeCheck.classList.toggle("is-active", isCheck);
  el.finderModeRandom.setAttribute("aria-pressed", String(!isCheck));
  el.finderModeCheck.setAttribute("aria-pressed", String(isCheck));
  el.finderModeHelp.textContent = isCheck
    ? "用当前地图中的种子，检查选中的结构是否都在出生点附近。不会生成新种子。"
    : "随机生成 Java 种子，要求所有选中的结构都出现在出生点附近。全程在浏览器内计算，种子不会上传。";
  el.findCountBlock.hidden = isCheck;
  el.findCountBlock.closest(".finder-grid")?.classList.toggle("is-check", isCheck);
  el.startFindLabel.textContent = isCheck ? "检查这个种子" : "开始寻找";
  el.resultsTitle.textContent = isCheck ? "检查结果" : "候选种子";
  updateFindControls();
}

function updateRangeUi() {
  el.maxDistance.value = String(state.finder.maxDistance);
  el.maxDistanceOutput.textContent = `${formatInt(state.finder.maxDistance)} 格`;
  el.findCount.value = String(state.finder.count);
  const progress = ((state.finder.maxDistance - RANGE_MIN) / (RANGE_MAX - RANGE_MIN)) * 100;
  el.maxDistance.style.setProperty("--range-progress", `${clamp(progress, 0, 100)}%`);
}

function updateProgressUi() {
  el.findProgressFound.textContent = `${state.results.length} / ${state.finder.count}`;
  const percent = clamp((state.results.length / state.finder.count) * 100, 0, 100);
  el.findProgressBar.style.width = `${percent}%`;
  el.findProgressBarOuter.setAttribute("aria-valuemax", String(state.finder.count));
  el.findProgressBarOuter.setAttribute("aria-valuenow", String(state.results.length));
}

// -------------------------------------------------------------- structure UI

function createChip(structure, pressed) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "chip";
  button.dataset.structure = structure.name;
  button.style.setProperty("--struct-color", structure.color);
  button.setAttribute("aria-pressed", String(pressed));
  button.title = structure.label;

  const icon = document.createElement("span");
  icon.className = "chip-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = structure.icon;
  const label = document.createElement("span");
  label.textContent = structure.label;
  button.append(icon, label);
  return button;
}

function renderStructureChips() {
  const available = STRUCTURES.filter((structure) =>
    engine.isStructureAvailable(structure.name, state.versionValue),
  );

  el.structureChips.replaceChildren(
    ...available.map((structure) => createChip(structure, state.selectedStructures.has(structure.name))),
  );
  el.finderChips.replaceChildren(
    ...available.map((structure) => createChip(structure, state.finder.targets.has(structure.name))),
  );

  el.structureCountLabel.textContent = `已选 ${state.selectedStructures.size} 项`;
  updateFindControls();
}

function updateExploreChipStates() {
  el.structureChips.querySelectorAll("[data-structure]").forEach((button) => {
    button.setAttribute("aria-pressed", String(state.selectedStructures.has(button.dataset.structure)));
  });
  el.structureCountLabel.textContent = `已选 ${state.selectedStructures.size} 项`;
}

function updateFinderChipStates() {
  el.finderChips.querySelectorAll("[data-structure]").forEach((button) => {
    button.setAttribute("aria-pressed", String(state.finder.targets.has(button.dataset.structure)));
  });
  updateFindControls();
}

function updateFindControls() {
  const available = new Set(availableStructureNames(state.versionValue));
  const hasTargets = [...state.finder.targets].some((name) => available.has(name));
  const isCheck = state.finder.mode === "check";
  el.startFindBtn.disabled = state.finderRunning || !hasTargets;
  if (!state.finderRunning) {
    el.startFindBtn.hidden = false;
    el.stopFindBtn.hidden = true;
    el.stopFindBtn.disabled = false;
    el.stopFindBtn.textContent = "停止";
  }
  el.findCount.disabled = state.finderRunning || isCheck;
  el.maxDistance.disabled = state.finderRunning;
  el.finderModeRandom.disabled = state.finderRunning;
  el.finderModeCheck.disabled = state.finderRunning;
  el.finderChips.querySelectorAll("button").forEach((button) => {
    button.disabled = state.finderRunning;
  });
  el.versionSelect.disabled = state.finderRunning;
}

function setSearchingUi(running) {
  el.startFindBtn.hidden = running;
  el.stopFindBtn.hidden = !running;
  el.stopFindBtn.disabled = false;
  el.stopFindBtn.textContent = "停止";
  el.findCount.disabled = running;
  el.maxDistance.disabled = running;
  el.versionSelect.disabled = running;
  el.finderModeRandom.disabled = running;
  el.finderModeCheck.disabled = running;
  el.finderChips.querySelectorAll("button").forEach((button) => {
    button.disabled = running;
  });
  if (!running) updateFindControls();
}

// ------------------------------------------------------------------ results

function emptyResultsElement(title, text) {
  const wrap = document.createElement("div");
  wrap.className = "empty-results";

  const icon = document.createElement("span");
  icon.className = "empty-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.innerHTML = '<svg viewBox="0 0 64 64"><circle cx="28" cy="28" r="17"/><path d="m41 41 13 13"/><path d="M21 28h14M28 21v14"/></svg>';

  const strong = document.createElement("strong");
  strong.textContent = title;
  const paragraph = document.createElement("p");
  paragraph.textContent = text;
  wrap.append(icon, strong, paragraph);
  return wrap;
}

function buildResultCard(result, index) {
  const article = document.createElement("article");
  article.className = "result-card";

  const top = document.createElement("div");
  top.className = "result-top";

  const seedWrap = document.createElement("div");
  seedWrap.className = "result-seed-wrap";
  const rank = document.createElement("span");
  rank.className = "result-rank";
  rank.textContent = result.kind === "check" ? "当前种子检查" : `候选 #${index + 1}`;
  const seed = document.createElement("span");
  seed.className = "result-seed";
  seed.textContent = result.seed;
  seed.title = result.seed;
  seedWrap.append(rank, seed);

  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "btn btn-secondary result-copy";
  copyBtn.textContent = "复制";
  copyBtn.addEventListener("click", async () => {
    const ok = await copyText(result.seed);
    showToast(ok ? "种子已复制" : "复制失败，请长按种子手动复制");
  });
  top.append(seedWrap, copyBtn);

  const spawn = document.createElement("div");
  spawn.className = "result-spawn";
  const spawnLabel = document.createElement("span");
  spawnLabel.textContent = "出生点";
  const spawnCoords = document.createElement("span");
  spawnCoords.className = "mono";
  spawnCoords.textContent = `X ${formatInt(result.spawn.x)} · Z ${formatInt(result.spawn.z)}`;
  const spawnBiome = document.createElement("span");
  spawnBiome.textContent = `· ${biomeLabel(result.spawnBiome)}`;
  spawn.append(spawnLabel, spawnCoords, spawnBiome);

  const structures = document.createElement("div");
  structures.className = "result-structures";
  for (const match of result.structures) {
    const row = document.createElement("div");
    row.className = "result-structure";

    const icon = document.createElement("span");
    icon.className = "result-structure-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = match.icon;

    const copy = document.createElement("div");
    copy.className = "result-structure-copy";
    const name = document.createElement("strong");
    name.textContent = match.label;
    const detail = document.createElement("span");
    detail.textContent = `${formatDistance(match.distance)} · X ${formatInt(match.x)} · Z ${formatInt(match.z)} · ${biomeLabel(match.biome)}`;
    copy.append(name, detail);
    row.append(icon, copy);
    structures.append(row);
  }

  for (const absent of result.missing || []) {
    const row = document.createElement("div");
    row.className = "result-structure is-missing";

    const icon = document.createElement("span");
    icon.className = "result-structure-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = absent.icon;

    const copy = document.createElement("div");
    copy.className = "result-structure-copy";
    const name = document.createElement("strong");
    name.textContent = absent.label;
    const detail = document.createElement("span");
    detail.textContent = `半径 ${formatInt(result.maxDistance)} 格内未找到`;
    copy.append(name, detail);
    row.append(icon, copy);
    structures.append(row);
  }

  let status = null;
  if (result.kind === "check") {
    status = document.createElement("p");
    const missing = result.missing?.length || 0;
    status.className = `result-status${missing > 0 ? " is-missing" : ""}`;
    status.textContent = missing > 0
      ? `在出生点 ${formatInt(result.maxDistance)} 格内，还缺少 ${missing} 个目标结构。`
      : `检查通过：选中的 ${result.structures.length} 个目标结构都在出生点 ${formatInt(result.maxDistance)} 格内。`;
  }

  const openBtn = document.createElement("button");
  openBtn.type = "button";
  openBtn.className = "btn btn-primary result-open";
  openBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>在地图中打开';
  openBtn.addEventListener("click", () => openResult(result));

  article.append(top, spawn, structures);
  if (status) article.append(status);
  article.append(openBtn);
  return article;
}

function renderResults() {
  el.findResults.replaceChildren();
  if (state.results.length === 0) {
    el.findResults.append(
      emptyResultsElement(state.emptyResults.title, state.emptyResults.text),
    );
    el.clearResultsBtn.hidden = true;
    updateProgressUi();
    return;
  }

  const fragment = document.createDocumentFragment();
  state.results.forEach((result, index) => {
    fragment.append(buildResultCard(result, index));
  });
  el.findResults.append(fragment);
  el.clearResultsBtn.hidden = state.finderRunning;
  updateProgressUi();
}

function clearFinderResults() {
  if (state.finderRunning) return;
  state.results = [];
  state.emptyResults = { ...DEFAULT_EMPTY_RESULTS };
  el.findProgress.hidden = true;
  el.findProgressNote.textContent = "结构越稀有、半径越小，需要尝试的种子就越多。";
  renderResults();
  el.clearResultsBtn.hidden = true;
}

// ------------------------------------------------------------------ map sync

function commitWorld({
  seed,
  versionValue = state.versionValue,
  view = state.view,
  selected = state.selectedStructures,
  toastText = null,
} = {}) {
  const version = Number(versionValue);
  const isBedrock = state.edition === "bedrock";
  engine.initWorld(version, seed);
  const spawn = isBedrock ? null : engine.getSpawn();

  state.versionValue = version;
  state.seed = seed;
  state.spawn = spawn;
  state.view = {
    centerX: clamp(Number(view.centerX) || 0, -29_999_984, 29_999_984),
    centerZ: clamp(Number(view.centerZ) || 0, -29_999_984, 29_999_984),
    zoom: clamp(Number(view.zoom) || DEFAULT_ZOOM, MIN_ZOOM, MAX_ZOOM),
  };
  state.selectedStructures = new Set(selected);

  mapView.setView(state.view, { redraw: false });
  mapView.setWorld({ versionValue: version, seed, spawn }, { redraw: false });
  mapView.setSelected(isBedrock ? new Set() : state.selectedStructures, { redraw: false });
  mapView.rebuild();

  syncWorldUi();
  renderStructureChips();
  resetReadout();
  persistNow();
  if (toastText) showToast(toastText);
}

function applySeedFromForm({ resetView = false, successToast = true } = {}) {
  let seed;
  try {
    seed = parseSeedInput(el.seedInput.value);
  } catch (error) {
    setSeedHint(error instanceof SeedInputError ? error.message : "无法解析这个种子。", "error");
    el.seedInput.focus();
    return false;
  }

  const changed = seed !== state.seed;
  const inputInfo = describeSeedInput(el.seedInput.value);
  const view = resetView || changed
    ? { centerX: 0, centerZ: 0, zoom: DEFAULT_ZOOM }
    : state.view;

  let toastText = "地图已更新";
  if (inputInfo.kind === "text" || inputInfo.kind === "hashed") {
    toastText = `文本种子已转换为 ${formatSeed(seed)}`;
  } else if (changed) {
    toastText = `已生成种子 ${formatSeed(seed)}`;
  }
  if (!successToast) toastText = null;

  commitWorld({ seed, view, toastText });
  if (changed && state.finder.mode === "check") {
    // A check result belongs to one specific seed; do not leave it on screen
    // after the map moves to a different world.
    state.results = [];
    state.emptyResults = { ...DEFAULT_EMPTY_RESULTS };
    el.findProgress.hidden = true;
    el.findProgressNote.textContent = "结构越稀有、半径越小，需要尝试的种子就越多。";
    renderResults();
  }
  return true;
}

function handleVersionChange() {
  if (state.finderRunning) {
    el.versionSelect.value = String(state.versionValue);
    return;
  }

  const nextVersion = Number(el.versionSelect.value);
  if (!engine.getVersion(nextVersion) || nextVersion === state.versionValue) return;

  const previousSelection = new Set(state.selectedStructures);
  const available = availableStructureNames(nextVersion);

  let selected = new Set([...state.selectedStructures].filter((name) => available.includes(name)));
  if (selected.size === 0 && previousSelection.size > 0) {
    for (const structure of STRUCTURES) {
      if (structure.defaultLayer && available.includes(structure.name)) selected.add(structure.name);
    }
  }

  let targets = new Set([...state.finder.targets].filter((name) => available.includes(name)));
  if (targets.size === 0) {
    const fallback = STRUCTURES.find((structure) => available.includes(structure.name));
    if (fallback) targets.add(fallback.name);
  }

  state.results = [];
  state.emptyResults = { ...DEFAULT_EMPTY_RESULTS };
  el.findProgress.hidden = true;
  el.findProgressNote.textContent = "结构越稀有、半径越小，需要尝试的种子就越多。";

  state.finder.targets = targets;
  commitWorld({
    seed: state.seed,
    versionValue: nextVersion,
    selected,
  });
  renderResults();
}

function openResult(result) {
  const seed = parseSeedInput(result.seed);
  const selected = new Set(
    result.structures
      .map((match) => match.name)
      .filter((name) => STRUCTURE_BY_NAME[name]),
  );

  const radius = Math.max(250, Number(result.maxDistance) || state.finder.maxDistance);
  const rect = el.mapCanvas.getBoundingClientRect();
  const width = Math.max(200, rect.width);
  const height = Math.max(200, rect.height);
  const fitZoom = Math.min(width / (radius * 2.15), height / (radius * 2.15), DEFAULT_ZOOM);
  const zoom = clamp(fitZoom, MIN_ZOOM, MAX_ZOOM);

  commitWorld({
    seed,
    view: { centerX: result.spawn.x, centerZ: result.spawn.z, zoom },
    selected,
    toastText: `已在地图中打开候选种子 ${result.seed}`,
  });

  setMode("explore");
  renderResults();
  persistNow();
}

// ------------------------------------------------------------------- worker

function ensureFinderWorker() {
  if (finderWorker) return finderWorker;
  finderWorker = new Worker(new URL("./finder-worker.js", import.meta.url), {
    type: "module",
  });
  finderWorker.onmessage = handleFinderMessage;
  finderWorker.onerror = (event) => {
    console.error("Seed finder worker error:", event);
    lastSearchError = event.message || "搜索线程出错";
    if (state.finderRunning) {
      state.finderRunning = false;
      setSearchingUi(false);
      if (state.results.length === 0) {
        state.emptyResults = {
          title: "搜索线程出错",
          text: "请刷新页面后重试。你的浏览器需要支持 Web Worker 和 WebAssembly。",
        };
        renderResults();
      }
      el.findProgressNote.textContent = "搜索线程出错，请重试。";
      showToast("搜索线程出错，请重试");
    }
  };
  return finderWorker;
}

function startFind() {
  if (state.finderRunning) return;
  const targets = STRUCTURES
    .map((structure) => structure.name)
    .filter((name) => state.finder.targets.has(name) && engine.isStructureAvailable(name, state.versionValue));

  if (targets.length === 0) {
    showToast("至少选择一个当前版本可用的目标结构");
    return;
  }

  let worker;
  try {
    worker = ensureFinderWorker();
  } catch (error) {
    console.error(error);
    showToast("无法启动本地搜索线程");
    return;
  }

  lastSearchError = null;
  state.results = [];
  state.emptyResults = { ...DEFAULT_EMPTY_RESULTS };
  state.finderRunning = true;
  renderResults();
  setSearchingUi(true);

  const isCheck = state.finder.mode === "check";
  el.findProgress.hidden = false;
  el.findProgressBar.style.width = "0%";
  el.findProgressBarOuter.setAttribute("aria-valuemax", String(isCheck ? targets.length : state.finder.count));
  el.findProgressBarOuter.setAttribute("aria-valuenow", "0");

  if (isCheck) {
    el.findProgressText.textContent = `正在检查当前种子 ${formatSeed(state.seed)}…`;
    el.findProgressNote.textContent = "只检查这一个种子，不会生成新的候选种子。";
    el.findProgressFound.textContent = "检查中";
    worker.postMessage({
      type: "check",
      version: state.versionValue,
      targets,
      maxDistance: state.finder.maxDistance,
      seed: formatSeed(state.seed),
    });
    return;
  }

  el.findProgressText.textContent = "正在准备本地搜索…";
  el.findProgressNote.textContent = "结构越稀有、半径越小，需要尝试的种子就越多。";
  el.findProgressFound.textContent = `0 / ${state.finder.count}`;

  worker.postMessage({
    type: "start",
    version: state.versionValue,
    targets,
    maxDistance: state.finder.maxDistance,
    count: state.finder.count,
    maxAttempts: 15000,
  });
}

function stopFind() {
  if (!state.finderRunning || !finderWorker) return;
  el.stopFindBtn.disabled = true;
  el.stopFindBtn.textContent = "正在停止…";
  finderWorker.postMessage({ type: "cancel" });
}

function handleFinderMessage(event) {
  const message = event.data || {};
  if (message.type === "progress") {
    el.findProgress.hidden = false;
    el.findProgressText.textContent =
      `已尝试 ${formatInt(message.attempts)} 个种子 · ${(message.elapsedMs / 1000).toFixed(1)} 秒`;
    el.findProgressFound.textContent = `${message.found} / ${message.targetCount}`;
    el.findProgressBar.style.width = `${clamp((message.found / Math.max(1, message.targetCount)) * 100, 0, 100)}%`;
    el.findProgressBarOuter.setAttribute("aria-valuemax", String(message.targetCount));
    el.findProgressBarOuter.setAttribute("aria-valuenow", String(message.found));
    return;
  }

  if (message.type === "result") {
    state.results.push(message.result);
    renderResults();
    updateProgressUi();
    return;
  }

  if (message.type === "checkResult") {
    state.results = [message.result];
    renderResults();
    return;
  }

  if (message.type === "error") {
    lastSearchError = message.message || "搜索出错";
    showToast(lastSearchError);
    return;
  }

  if (message.type === "done") {
    state.finderRunning = false;
    setSearchingUi(false);
    renderResults();
    el.clearResultsBtn.hidden = state.results.length === 0;

    if (message.reason === "checked") {
      el.findProgress.hidden = true;
      requestAnimationFrame(() => {
        el.findResults.querySelector(".result-card")?.scrollIntoView({ block: "nearest" });
      });
      return;
    }

    if (message.cancelled) {
      el.findProgressText.textContent = `已停止 · 共尝试 ${formatInt(message.attempts)} 个种子`;
      el.findProgressNote.textContent = state.results.length > 0
        ? "已保留停止前找到的候选种子。"
        : "可以调整半径或目标结构后重新开始。";
      if (state.results.length === 0) {
        state.emptyResults = {
          title: "搜索已停止",
          text: "还没有找到候选种子。增大搜索半径，或减少同时满足的结构后再试。",
        };
        renderResults();
      }
    } else if (message.reason === "complete") {
      el.findProgressText.textContent = `搜索完成 · 共尝试 ${formatInt(message.attempts)} 个种子`;
      el.findProgressNote.textContent = "点击候选种子卡片上的“在地图中打开”，即可查看群系和结构位置。";
    } else if (message.reason === "error") {
      el.findProgressText.textContent = "搜索出错";
      el.findProgressNote.textContent = "请重新开始搜索。";
      if (state.results.length === 0) {
        state.emptyResults = {
          title: "搜索出错",
          text: lastSearchError || "请刷新页面后重试。",
        };
        renderResults();
      }
    } else {
      el.findProgressText.textContent = `达到尝试上限 · 共尝试 ${formatInt(message.attempts)} 个种子`;
      el.findProgressNote.textContent = "这次没有凑齐所有条件。增大搜索半径或减少目标结构通常更容易找到。";
      if (state.results.length === 0) {
        state.emptyResults = {
          title: "这次没有找到",
          text: "可以增大搜索半径，或减少同时满足的结构后再试。",
        };
        renderResults();
      }
    }

    if (state.results.length > 0) {
      el.findProgressNote.textContent = "点击候选种子卡片上的“在地图中打开”，即可查看群系和结构位置。";
    }
  }
}

// --------------------------------------------------------------------- modes

function setMode(mode) {
  if (state.edition === "bedrock" && mode === "find") mode = "explore";
  state.mode = mode === "find" ? "find" : "explore";
  const isFind = state.mode === "find";
  el.exploreTab.classList.toggle("is-active", !isFind);
  el.findTab.classList.toggle("is-active", isFind);
  el.exploreTab.setAttribute("aria-selected", String(!isFind));
  el.findTab.setAttribute("aria-selected", String(isFind));
  el.explorePane.hidden = isFind;
  el.findPane.hidden = !isFind;
  if (isFind) {
    // Start the finder engine only when the finder is actually opened instead
    // of competing with the first map render for CPU and WebAssembly memory.
    try {
      ensureFinderWorker();
    } catch (error) {
      console.warn("Finder worker warmup failed:", error);
    }
  }
  schedulePersist();
}

function setFinderMode(mode) {
  if (state.finderRunning) return;
  const nextMode = mode === "check" ? "check" : "random";
  if (state.finder.mode === nextMode) return;
  state.finder.mode = nextMode;
  state.results = [];
  state.emptyResults = { ...DEFAULT_EMPTY_RESULTS };
  el.findProgress.hidden = true;
  el.findProgressNote.textContent = "结构越稀有、半径越小，需要尝试的种子就越多。";
  renderResults();
  updateFinderModeUi();
  schedulePersist();
}

// ----------------------------------------------------------------------- PWA

function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;
}

function isNativeApp() {
  return Boolean(window.Capacitor?.isNativePlatform?.());
}

function isEmbedded() {
  return new URLSearchParams(location.search).has("embed");
}

function isMapFullscreen() {
  return document.documentElement.classList.contains("map-fullscreen");
}

function setMapFullscreen(enabled) {
  const active = Boolean(enabled);
  document.documentElement.classList.toggle("map-fullscreen", active);
  if (el.fullscreenBtn) {
    const label = active ? "退出全屏地图" : "打开全屏地图";
    el.fullscreenBtn.setAttribute("aria-label", label);
    el.fullscreenBtn.setAttribute("title", label);
    el.fullscreenBtn.setAttribute("aria-pressed", String(active));
  }
  window.requestAnimationFrame(() => {
    if (mapView?.worldReady) mapView.rebuild();
  });
}

function isAndroidDevice() {
  const ua = navigator.userAgent || "";
  return /Android/i.test(ua) || /Android/i.test(navigator.userAgentData?.platform || "");
}

function shouldShowAndroidDownload() {
  return isAndroidDevice() && !isNativeApp() && !isEmbedded();
}

function updateAndroidDownloadButton() {
  if (!el.androidDownloadBtn) return;
  el.androidDownloadBtn.hidden = !shouldShowAndroidDownload();
}

function updateInstallButton() {
  if (!el.installBtn) return;
  // On Android, the floating APK download is the primary install action; the
  // browser's PWA install prompt would duplicate it.
  el.installBtn.hidden = isStandalone() || isNativeApp() || isEmbedded() || shouldShowAndroidDownload();
}

function updateConnectivityPill() {
  const offline = navigator.onLine === false;
  el.offlinePill.classList.toggle("is-offline", offline);
  if (offline) {
    el.offlinePillText.textContent = "离线模式";
  } else if (serviceWorkerReady) {
    el.offlinePillText.textContent = "离线可用";
  } else {
    el.offlinePillText.textContent = "本地运算";
  }
}

function setupInstall() {
  updateAndroidDownloadButton();
  updateInstallButton();
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    updateInstallButton();
  });
  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    updateInstallButton();
    showToast("种子雷达已安装到设备");
  });

  el.installBtn.addEventListener("click", async () => {
    if (deferredInstallPrompt) {
      const prompt = deferredInstallPrompt;
      deferredInstallPrompt = null;
      prompt.prompt();
      try {
        await prompt.userChoice;
      } catch {
        // The prompt can be dismissed by the browser.
      }
      updateInstallButton();
      return;
    }
    el.installDialog.showModal();
  });
  el.closeInstallBtn.addEventListener("click", () => el.installDialog.close());
  el.installDoneBtn.addEventListener("click", () => el.installDialog.close());
  el.installDialog.addEventListener("click", (event) => {
    if (event.target === el.installDialog) el.installDialog.close();
  });
}

async function registerServiceWorker() {
  if (isNativeApp()) {
    // Native Capacitor builds already bundle every asset; no HTTP cache is
    // needed for offline use.
    serviceWorkerReady = true;
    updateConnectivityPill();
    return;
  }
  if (!("serviceWorker" in navigator) || location.protocol === "file:") {
    updateConnectivityPill();
    return;
  }
  try {
    await navigator.serviceWorker.register("./sw.js", { scope: "./" });
    await navigator.serviceWorker.ready;
    serviceWorkerReady = true;
    updateConnectivityPill();
  } catch (error) {
    console.warn("Service worker registration failed:", error);
    updateConnectivityPill();
  }
}

// ------------------------------------------------------------------ map callbacks

const mapHandlers = {
  onViewChange(view) {
    state.view = {
      centerX: view.centerX,
      centerZ: view.centerZ,
      zoom: view.zoom,
    };
    syncCenterHud();
    updateScaleBar();
    resetReadout();
    schedulePersist();
  },
  onHover(info) {
    setReadout(info.x, info.z, info.biomeName);
    const tooltip = el.mapTooltip;
    tooltip.replaceChildren();
    const title = document.createElement("strong");
    const coordinates = document.createElement("span");

    if (info.marker) {
      title.textContent = `${info.marker.icon} ${info.marker.label}`;
      coordinates.textContent = `X ${formatInt(info.marker.x)} · Z ${formatInt(info.marker.z)}`;
    } else {
      title.textContent = biomeLabel(info.biomeName);
      coordinates.textContent = `X ${formatInt(info.x)} · Z ${formatInt(info.z)}`;
    }
    tooltip.append(title, coordinates);
    tooltip.hidden = false;

    const shellRect = el.mapShell.getBoundingClientRect();
    const tipWidth = tooltip.offsetWidth || 160;
    const tipHeight = tooltip.offsetHeight || 50;
    let left = info.clientX - shellRect.left + 16;
    let top = info.clientY - shellRect.top + 16;
    if (left + tipWidth > shellRect.width - 8) {
      left = info.clientX - shellRect.left - tipWidth - 16;
    }
    if (top + tipHeight > shellRect.height - 8) {
      top = info.clientY - shellRect.top - tipHeight - 16;
    }
    tooltip.style.left = `${Math.max(8, left)}px`;
    tooltip.style.top = `${Math.max(8, top)}px`;
  },
  onHoverEnd() {
    resetReadout();
  },
  onError(error) {
    console.error("Map render error:", error);
    const now = Date.now();
    if (now - lastMapErrorAt > 3500) {
      lastMapErrorAt = now;
      showToast("地图生成失败，请尝试切换版本或重新加载页面");
    }
  },
};

// ------------------------------------------------------------------- dialogs

function setupDialogs() {
  el.aboutBtn.addEventListener("click", () => el.aboutDialog.showModal());
  el.closeAboutBtn.addEventListener("click", () => el.aboutDialog.close());
  el.aboutDoneBtn.addEventListener("click", () => el.aboutDialog.close());
  el.aboutDialog.addEventListener("click", (event) => {
    if (event.target === el.aboutDialog) el.aboutDialog.close();
  });
}

// --------------------------------------------------------------- event wiring

function bindAppEvents() {
  el.exploreTab.addEventListener("click", () => setMode("explore"));
  el.findTab.addEventListener("click", () => setMode("find"));
  for (const tab of [el.exploreTab, el.findTab]) {
    tab.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      if (state.edition === "bedrock") return;
      const next = state.mode === "explore" ? "find" : "explore";
      setMode(next);
      (next === "explore" ? el.exploreTab : el.findTab).focus();
    });
  }

  el.editionJavaBtn.addEventListener("click", () => handleEditionChange("java"));
  el.editionBedrockBtn.addEventListener("click", () => handleEditionChange("bedrock"));
  el.versionSelect.addEventListener("change", handleVersionChange);

  el.seedInput.addEventListener("input", updateSeedHint);
  el.seedInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      applySeedFromForm({ resetView: true });
    }
  });
  el.applySeedBtn.addEventListener("click", () => applySeedFromForm({ resetView: false }));
  el.randomSeedBtn.addEventListener("click", () => {
    el.seedInput.value = formatSeed(randomSeed());
    updateSeedHint();
    applySeedFromForm({ resetView: true });
  });
  el.copySeedBtn.addEventListener("click", async () => {
    const ok = await copyText(formatSeed(state.seed));
    showToast(ok ? "种子数字已复制" : "复制失败，请手动复制");
  });
  el.shareBtn.addEventListener("click", async () => {
    persistNow();
    if (isNativeApp()) {
      // A Capacitor WebView lives on a local origin (https://localhost), so a
      // copied page URL would not open on another device. Share the seed and
      // spawn as text through the system share sheet instead.
      const text = [
        "种子雷达 · Minecraft Java",
        `版本：${versionLabel()}`,
        `种子：${formatSeed(state.seed)}`,
        state.spawn
          ? `出生点：X ${formatInt(state.spawn.x)} · Z ${formatInt(state.spawn.z)}`
          : "",
      ].filter(Boolean).map(localize).join("\n");
      if (navigator.share) {
        try {
          await navigator.share({ title: localize("种子雷达"), text });
          return;
        } catch (error) {
          if (error?.name === "AbortError") return;
        }
      }
      const ok = await copyText(text);
      showToast(ok ? "种子信息已复制" : "分享失败，请手动复制种子");
      return;
    }
    const ok = await copyText(location.href);
    showToast(ok ? "分享链接已复制" : "复制失败，请复制地址栏中的链接");
  });

  el.spawnStat.addEventListener("click", () => {
    if (state.spawn) mapView.locate(state.spawn.x, state.spawn.z);
  });
  el.centerStat.addEventListener("click", () => mapView.locate(0, 0));

  const jumpToCoordinates = () => {
    const xText = el.jumpX.value.trim();
    const zText = el.jumpZ.value.trim();
    const x = Number(xText);
    const z = Number(zText);
    if (xText === "" || zText === "" || !Number.isFinite(x) || !Number.isFinite(z)) {
      showToast("请填写 X 和 Z 两个坐标");
      return;
    }
    const targetX = Math.round(x);
    const targetZ = Math.round(z);
    mapView.setJumpTarget(targetX, targetZ, { redraw: false });
    mapView.locate(targetX, targetZ);
    showToast(`已跳到 X ${formatInt(targetX)} · Z ${formatInt(targetZ)}`);
  };
  el.jumpBtn.addEventListener("click", jumpToCoordinates);
  for (const input of [el.jumpX, el.jumpZ]) {
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        jumpToCoordinates();
      }
    });
  }
  el.locateBtn.addEventListener("click", () => {
    if (state.spawn) mapView.locate(state.spawn.x, state.spawn.z);
  });
  el.originBtn.addEventListener("click", () => mapView.locate(0, 0));
  el.fullscreenBtn?.addEventListener("click", () => setMapFullscreen(!isMapFullscreen()));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && isMapFullscreen()) {
      event.preventDefault();
      setMapFullscreen(false);
    }
  });
  el.zoomInBtn.addEventListener("click", () => mapView.zoomBy(1.35));
  el.zoomOutBtn.addEventListener("click", () => mapView.zoomBy(0.74));
  el.seedPill.addEventListener("click", () => {
    setMode("explore");
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.seedInput.scrollIntoView({ block: "center", behavior: reduceMotion ? "auto" : "smooth" });
    el.seedInput.focus({ preventScroll: true });
    el.seedInput.select();
  });

  el.structureChips.addEventListener("click", (event) => {
    const button = event.target.closest("[data-structure]");
    if (!button) return;
    const name = button.dataset.structure;
    if (state.selectedStructures.has(name)) state.selectedStructures.delete(name);
    else state.selectedStructures.add(name);
    updateExploreChipStates();
    mapView.setSelected(state.selectedStructures);
    schedulePersist();
  });
  el.selectAllStructures.addEventListener("click", () => {
    state.selectedStructures = new Set(availableStructureNames(state.versionValue));
    updateExploreChipStates();
    mapView.setSelected(state.selectedStructures);
    schedulePersist();
  });
  el.clearStructures.addEventListener("click", () => {
    state.selectedStructures = new Set();
    updateExploreChipStates();
    mapView.setSelected(state.selectedStructures);
    schedulePersist();
  });

  el.finderChips.addEventListener("click", (event) => {
    if (state.finderRunning) return;
    const button = event.target.closest("[data-structure]");
    if (!button) return;
    const name = button.dataset.structure;
    if (state.finder.targets.has(name)) state.finder.targets.delete(name);
    else state.finder.targets.add(name);
    updateFinderChipStates();
    schedulePersist();
  });
  el.maxDistance.addEventListener("input", () => {
    if (state.finderRunning) return;
    state.finder.maxDistance = clamp(
      Math.round(Number(el.maxDistance.value) / RANGE_STEP) * RANGE_STEP,
      RANGE_MIN,
      RANGE_MAX,
    );
    updateRangeUi();
    schedulePersist();
  });
  el.findCount.addEventListener("change", () => {
    if (state.finderRunning) return;
    state.finder.count = Number(el.findCount.value) || 3;
    updateRangeUi();
    schedulePersist();
  });
  el.finderModeRandom.addEventListener("click", () => setFinderMode("random"));
  el.finderModeCheck.addEventListener("click", () => setFinderMode("check"));
  el.startFindBtn.addEventListener("click", startFind);
  el.stopFindBtn.addEventListener("click", stopFind);
  el.clearResultsBtn.addEventListener("click", clearFinderResults);

  window.addEventListener("online", updateConnectivityPill);
  window.addEventListener("offline", updateConnectivityPill);
  window.addEventListener("resize", () => updateScaleBar(true));
  window.addEventListener("pagehide", persistNow);
}

// -------------------------------------------------------------------- boot

function showBootError(error) {
  console.error(error);
  const card = el.bootOverlay.querySelector(".boot-card");
  card?.classList.add("is-error");
  el.bootMessage.textContent = "生成引擎加载失败。请确认浏览器支持 WebAssembly，并通过 HTTP(S) 打开页面。";
  el.bootRetryBtn.hidden = false;
}

function hideBootOverlay() {
  el.bootOverlay.classList.add("is-hidden");
  window.setTimeout(() => {
    el.bootOverlay.hidden = true;
  }, 400);
}

function setupMap() {
  mapView = new MapView(el.mapCanvas, engine, mapHandlers);
  mapView.setView(state.view, { redraw: false });
  const isBedrock = state.edition === "bedrock";
  mapView.setSelected(isBedrock ? new Set() : state.selectedStructures, { redraw: false });
  engine.initWorld(state.versionValue, state.seed);
  state.spawn = isBedrock ? null : engine.getSpawn();
  mapView.setWorld(
    { versionValue: state.versionValue, seed: state.seed, spawn: state.spawn },
    { redraw: false },
  );
  mapView.rebuild();
}

function exposeDebugApi() {
  if (!new URLSearchParams(location.search).has("debug")) return;
  window.__seedCompass = {
    get state() {
      return {
        mode: state.mode,
        edition: state.edition,
        versionValue: state.versionValue,
        seed: formatSeed(state.seed),
        spawn: state.spawn,
        view: { ...state.view },
        selectedStructures: [...state.selectedStructures],
        finderTargets: [...state.finder.targets],
        finderRunning: state.finderRunning,
        resultCount: state.results.length,
        results: state.results,
      };
    },
    applySeed(text) {
      el.seedInput.value = text;
      return applySeedFromForm({ resetView: true });
    },
    setMode,
    openResult,
    engine,
    mapView,
  };
}

async function boot() {
  cacheDom();
  initI18n();
  el.langToggle?.addEventListener("click", toggleLanguage);
  if (isEmbedded()) document.documentElement.classList.add("is-embedded");
  el.bootRetryBtn.addEventListener("click", () => location.reload());
  setupInstall();
  setupDialogs();
  updateConnectivityPill();
  window.addEventListener("online", updateConnectivityPill);
  window.addEventListener("offline", updateConnectivityPill);

  try {
    engine = new SeedEngine();
    await engine.init();

    initStateFromStorage();
    populateVersionOptions();
    applyEditionUi();
    el.seedInput.value = formatSeed(state.seed);
    updateSeedHint();
    setupMap();
    bindAppEvents();
    syncWorldUi();
    renderStructureChips();
    resetReadout();
    setMode(state.mode);
    renderResults();
    updateConnectivityPill();
    exposeDebugApi();

    window.__seedCompassReady = true;
    hideBootOverlay();

    // Register the offline cache after the first paint. The finder worker is
    // created lazily when the finder tab is opened, so the map has the device
    // to itself during startup.
    window.setTimeout(() => {
      if ("requestIdleCallback" in window) {
        window.requestIdleCallback(() => registerServiceWorker(), { timeout: 2500 });
      } else {
        registerServiceWorker();
      }
    }, 800);
  } catch (error) {
    showBootError(error);
  }
}

boot();
