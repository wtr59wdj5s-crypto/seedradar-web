/**
 * Small DOM-level Chinese/English translation layer.
 *
 * The app's source copy stays in Chinese. When English is active, a
 * MutationObserver translates Chinese text nodes and the handful of
 * user-facing attributes (title / aria-label / placeholder) as they appear,
 * including text generated later by the app. Switching back restores every
 * original value, so no dynamic view has to be rebuilt just to change
 * languages.
 */
import { BIOME_LABELS, humaniseBiomeName } from "./biomes.js";
import { STRUCTURES } from "./structures.js";

const LANGUAGE_KEY = "seedradar-language";
const TRANSLATE_ATTRS = ["title", "aria-label", "placeholder"];

const TRANSLATIONS = {
  // Static shell
  "种子雷达 · Minecraft Java 种子地图与查找器（含基岩版 Beta）": "Seed Radar · Minecraft Java Seed Map & Finder (Bedrock Beta)",
  "跳到种子输入框": "Skip to seed input",
  "种子雷达": "Seed Radar",
  "本地运算": "On-device",
  "安装应用": "Install app",
  "下载安卓 App": "Download Android App",
  "种子地图": "Seed Map",
  "寻找种子": "Seed Finder",
  "游戏版本": "Game version",
  "游戏版本类型": "Edition",
  "Java 版": "Java",
  "基岩版": "Bedrock",
  "基岩版 Beta": "Bedrock Beta",
  "基岩版 Beta 群系参考": "Bedrock Beta biome preview",
  "当前仅提供 1.18+ 群系地图参考；结构、出生点和种子查找暂不支持。": "Currently provides a 1.18+ biome map preview only; structures, spawn, and seed search are not supported yet.",
  "群系参考 · 仅 1.18+": "Biome preview · 1.18+ only",
  "输入世界种子": "Enter world seed",
  "本地生成": "Generated locally",
  "世界种子": "World seed",
  "输入数字或文本种子；文本会按 Java 规则转换。": "Enter a numeric or text seed; text seeds are converted using Java rules.",
  "生成地图": "Generate map",
  "分享": "Share",
  "复制种子数字": "Copy seed number",
  "支持负数和文本种子": "Supports negative and text seeds",
  "世界出生点": "World spawn",
  "点击定位": "Click to locate",
  "地图中心": "Map center",
  "点击回到原点": "Click to return to origin",
  "跳到我的坐标": "Jump to my coordinates",
  "X 坐标": "X coordinate",
  "Z 坐标": "Z coordinate",
  "跳转": "Go",
  "地图是主世界群系图，不画建筑和地形。在游戏里按 F3 查看 X / Z，填进去就能移到基地附近。": "This is an Overworld biome map; it does not draw buildings or terrain. Press F3 in-game to read X / Z and jump near your base.",
  "结构图层": "Structure layers",
  "全选": "Select all",
  "清空": "Clear",
  "勾选想在地图上看到的结构。多个标记重叠时，放大地图即可分开查看。": "Select the structures to show on the map. If markers overlap, zoom in to separate them.",
  "出生点": "Spawn",
  "结构": "Structures",
  "已选 1 项": "1 selected",
  "拖拽移动地图，滚轮或双指缩放，双击放大。可以用": "Drag to pan, scroll or pinch to zoom, double-click to zoom in. Use",
  "聚焦地图，再用方向键平移、": "to focus the map, then use the arrow keys to pan and",
  "缩放。": "to zoom.",
  "寻找理想种子": "Find ideal seeds",
  "本地搜索": "Local search",
  "随机找新种子": "Find new seeds",
  "验证当前种子": "Check current seed",
  "随机生成 Java 种子，要求所有选中的结构都出现在出生点附近。全程在浏览器内计算，种子不会上传。": "Generates random Java seeds where every selected structure appears near spawn. Everything runs in your browser; seeds are never uploaded.",
  "目标结构": "Target structures",
  "同时满足": "All required",
  "搜索半径": "Search radius",
  "1,500 格": "1,500 blocks",
  "500 格": "500 blocks",
  "5,000 格": "5,000 blocks",
  "找到数量": "Results",
  "1 个": "1",
  "2 个": "2",
  "3 个": "3",
  "5 个": "5",
  "8 个": "8",
  "10 个": "10",
  "当前版本": "Current version",
  "开始寻找": "Start search",
  "停止": "Stop",
  "准备中…": "Preparing…",
  "结构越稀有、半径越小，需要尝试的种子就越多。": "Rarer structures and smaller radii require trying more seeds.",
  "候选种子": "Candidate seeds",
  "还没有候选种子": "No candidate seeds yet",
  "选择目标结构，然后开始寻找。结果会出现在这里，并可一键在地图中打开。": "Select target structures and start a search. Results appear here and can be opened in the map with one click.",
  "正在读取群系…": "Reading biome…",
  "关于种子雷达": "About Seed Radar",
  "种子雷达是一个为 Minecraft Java Edition 制作的种子地图与查找工具，并提供基岩版群系地图 Beta。打开页面后，世界生成引擎会下载到本机并在浏览器内运行，种子不会发送到任何服务器。": "Seed Radar is a seed map and finder for Minecraft Java Edition, with a Bedrock Edition biome map beta. The world-generation engine is loaded onto your device and runs in the browser; your seed is never sent to any server.",
  "版本：": "Versions:",
  "支持 Java 1.7 至 1.21.4。版本列表来自内置的 Cubiomes 引擎，例如引擎标签“1.21 WD”在界面中显示为 1.21.4；引擎的 1.20 版本同时覆盖 1.20 和 1.20.1。": "Supports Java 1.7 through 1.21.4. Version labels come from the bundled Cubiomes engine; for example, engine tag “1.21 WD” is shown as 1.21.4, and engine 1.20 covers both 1.20 and 1.20.1.",
  "出生点：": "Spawn:",
  "使用引擎的出生点搜索算法计算，通常与游戏内实际出生点一致；使用自定义世界类型、模组或数据包时可能不同。": "Computed with the engine's spawn search algorithm, which usually matches the in-game spawn; custom world types, mods, or data packs may differ.",
  "结构：": "Structures:",
  "可定位村庄、神殿、海底神殿、林地府邸、远古城市、试炼密室等 14 种主世界结构。要塞、废弃矿井、沙漠水井、紫水晶洞和下界/末地结构使用特殊算法，当前版本暂不显示。": "Locates 14 Overworld structures, including villages, temples, ocean monuments, woodland mansions, ancient cities, and trial chambers. Strongholds, mineshafts, desert wells, amethyst geodes, and Nether/End structures use special algorithms and are not shown in this version.",
  "版本限制：": "Version limits:",
  "Java 版支持 1.7 至 1.21.4；基岩版 Beta 仅提供 1.18+ 群系地图参考（使用 Java 引擎近似），结构、出生点和种子查找暂不支持。地图只画主世界群系和结构，不画建筑、地形，也不是以你的基地为中心（默认在地图原点）。": "Java supports 1.7 through 1.21.4. Bedrock Beta provides only a 1.18+ biome map preview (approximated with the Java engine); structures, spawn, and seed search are not supported yet. The map draws Overworld biomes and structures only; it does not draw buildings or terrain, and it is not centered on your base (it starts at the map origin).",
  "离线使用：": "Offline use:",
  "首次加载完成后，可作为 PWA 安装到桌面或主屏幕，并在离线状态下使用。": "After the first successful load, you can install it as a PWA to your desktop or home screen and use it offline.",
  "生成引擎：": "Engine:",
  "（MIT）。查看": "(MIT). See",
  "第三方许可": "third-party licenses",
  "。本项目与 Mojang Studios、Microsoft 无关，Minecraft 是其各自的商标。": ". This project is not affiliated with Mojang Studios or Microsoft. Minecraft is a trademark of its respective owners.",
  "知道了": "Got it",
  "把种子雷达装到设备上": "Install Seed Radar on your device",
  "点击底部的“分享”按钮，然后选择“添加到主屏幕”。": "Tap the Share button at the bottom, then choose “Add to Home Screen”.",
  "打开浏览器菜单，选择“安装应用”或“添加到主屏幕”。": "Open the browser menu and choose “Install app” or “Add to Home Screen”.",
  "电脑（Chrome / Edge）": "Desktop (Chrome / Edge)",
  "点击地址栏右侧的安装图标，或打开浏览器菜单选择“安装种子雷达”。": "Click the install icon at the right of the address bar, or open the browser menu and choose “Install Seed Radar”.",
  "安装后无需联网也能打开，前提是至少成功加载过一次。": "Once installed, it can open without a network connection, as long as it has loaded successfully at least once.",
  "iPhone / iPad（Safari）": "iPhone / iPad (Safari)",
  "Android（Chrome / Edge）": "Android (Chrome / Edge)",
  "好的": "OK",
  "正在加载本地世界生成引擎…": "Loading the local world-generation engine…",
  "重新加载": "Reload",
  "种子雷达需要启用 JavaScript 才能生成地图和查找种子。": "Seed Radar requires JavaScript to generate maps and find seeds.",

  // Attributes / titles
  "关于与帮助": "About & help",
  "控制面板": "Control panel",
  "使用模式": "Mode",
  "Minecraft Java 版本": "Minecraft Java version",
  "Minecraft 基岩版 Beta 版本": "Minecraft Bedrock Beta version",
  "数字或文本种子": "Numeric or text seed",
  "随机种子": "Random seed",
  "随机生成一个种子": "Generate a random seed",
  "复制当前种子和视角的分享链接": "Copy a share link for the current seed and view",
  "将地图定位到世界出生点": "Locate the world spawn on the map",
  "将地图移回坐标原点": "Move the map back to the origin",
  "地图结构图层": "Map structure layers",
  "查找模式": "Finder mode",
  "寻找的目标结构": "Target structures to find",
  "找种进度": "Seed search progress",
  "可交互的 Minecraft 群系与结构地图。拖拽平移，滚轮缩放。": "Interactive Minecraft biome and structure map. Drag to pan, scroll to zoom.",
  "编辑当前种子": "Edit current seed",
  "地图控制": "Map controls",
  "打开全屏地图": "Open fullscreen map",
  "退出全屏地图": "Exit fullscreen map",
  "放大": "Zoom in",
  "放大地图": "Zoom in the map",
  "缩小": "Zoom out",
  "缩小地图": "Zoom out the map",
  "定位到出生点": "Go to spawn",
  "回到坐标原点": "Go to origin",
  "关闭": "Close",

  // Dynamic app copy
  "还没有结果": "No results yet",
  "选择目标结构，然后开始寻找或验证当前种子。结果会出现在这里，并可一键在地图中打开。": "Select target structures, then start a search or check the current seed. Results appear here and can be opened in the map with one click.",
  "无法解析这个种子。": "Could not parse this seed.",
  "未知版本": "Unknown version",
  "用当前地图中的种子，检查选中的结构是否都在出生点附近。不会生成新种子。": "Uses the seed currently in the map to check whether the selected structures are near spawn. It does not generate new seeds.",
  "检查这个种子": "Check this seed",
  "检查结果": "Check results",
  "当前种子检查": "Current seed check",
  "复制": "Copy",
  "种子已复制": "Seed copied",
  "复制失败，请长按种子手动复制": "Copy failed; press and hold the seed to copy it manually",
  "在地图中打开": "Open in map",
  "地图已更新": "Map updated",
  "已切换到基岩版 Beta（仅群系预览）": "Switched to Bedrock Beta (biome preview only)",
  "已切换到 Java 版": "Switched to Java Edition",
  "正在寻找种子，请先停止": "A seed search is running; stop it first",
  "搜索线程出错": "Search worker error",
  "请刷新页面后重试。你的浏览器需要支持 Web Worker 和 WebAssembly。": "Refresh the page and try again. Your browser must support Web Worker and WebAssembly.",
  "搜索线程出错，请重试。": "Search worker error. Please try again.",
  "搜索线程出错，请重试": "Search worker error. Please try again.",
  "至少选择一个当前版本可用的目标结构": "Select at least one target structure available in this version",
  "无法启动本地搜索线程": "Could not start the local search worker",
  "只检查这一个种子，不会生成新的候选种子。": "Only this seed is checked; no new candidates are generated.",
  "检查中": "Checking",
  "正在准备本地搜索…": "Preparing local search…",
  "正在停止…": "Stopping…",
  "搜索出错": "Search error",
  "已保留停止前找到的候选种子。": "Candidate seeds found before stopping were kept.",
  "可以调整半径或目标结构后重新开始。": "Adjust the radius or target structures and start again.",
  "搜索已停止": "Search stopped",
  "还没有找到候选种子。增大搜索半径，或减少同时满足的结构后再试。": "No candidate seeds found yet. Increase the search radius or require fewer structures and try again.",
  "点击候选种子卡片上的“在地图中打开”，即可查看群系和结构位置。": "Click “Open in map” on a candidate card to view its biomes and structure positions.",
  "请重新开始搜索。": "Please start a new search.",
  "请刷新页面后重试。": "Refresh the page and try again.",
  "这次没有凑齐所有条件。增大搜索半径或减少目标结构通常更容易找到。": "This attempt did not satisfy all conditions. Increasing the radius or requiring fewer structures usually makes it easier.",
  "这次没有找到": "Nothing found this time",
  "可以增大搜索半径，或减少同时满足的结构后再试。": "Increase the search radius or require fewer structures and try again.",
  "离线模式": "Offline mode",
  "离线可用": "Offline ready",
  "种子雷达已安装到设备": "Seed Radar has been installed",
  "地图生成失败，请尝试切换版本或重新加载页面": "Map generation failed. Try switching versions or reloading the page.",
  "种子数字已复制": "Seed number copied",
  "复制失败，请手动复制": "Copy failed; please copy manually",
  "种子雷达 · Minecraft Java": "Seed Radar · Minecraft Java",
  "种子雷达": "Seed Radar",
  "种子信息已复制": "Seed info copied",
  "分享失败，请手动复制种子": "Share failed; manually copy the seed",
  "分享链接已复制": "Share link copied",
  "复制失败，请复制地址栏中的链接": "Copy failed; copy the link from the address bar",
  "请填写 X 和 Z 两个坐标": "Enter both X and Z coordinates",
  "生成引擎加载失败。请确认浏览器支持 WebAssembly，并通过 HTTP(S) 打开页面。": "Engine failed to load. Confirm the browser supports WebAssembly and that the page is opened over HTTP(S).",
  "当前种子检查": "Current seed check",
  "请输入世界种子": "Enter a world seed",
  "数字种子，将按 Java long 解析。": "Numeric seed; parsed as a Java long.",
  "超出 64 位范围，将按文本种子哈希。": "Outside the 64-bit range; hashed as a text seed.",
  "已有搜索正在进行，请先停止。": "A search is already running; stop it first.",
  "当前版本下没有可用的目标结构。": "No target structures are available in this version.",
  "无法计算这个种子的出生点。": "Could not calculate the spawn for this seed.",
  "未知群系": "Unknown biome",
};

const TRANSLATIONS_BY_KEY = new Map(Object.entries(TRANSLATIONS));

function plural(value, word) {
  const n = Number(String(value).replace(/,/g, ""));
  return n === 1 ? word : `${word}s`;
}

function biomeInEnglish(value) {
  const key = String(value || "").trim();
  if (!key) return "Unknown biome";
  if (key === "未知群系") return "Unknown biome";
  for (const [id, zh] of Object.entries(BIOME_LABELS)) {
    if (zh === key) return humaniseBiomeName(id);
  }
  return TRANSLATIONS_BY_KEY.get(key) || key;
}

const PATTERNS = [
  { re: /^已选 (\d+) 项$/, en: (m) => `${m[1]} selected` },
  { re: /^候选 #(\d+)$/, en: (m) => `Candidate #${m[1]}` },
  { re: /^半径 ([\d,]+) 格内未找到$/, en: (m) => `Not found within ${m[1]} blocks` },
  {
    re: /^在出生点 ([\d,]+) 格内，还缺少 (\d+) 个目标结构。$/,
    en: (m) => `Missing ${m[2]} target ${plural(m[2], "structure")} within ${m[1]} blocks of spawn.`,
  },
  {
    re: /^检查通过：选中的 (\d+) 个目标结构都在出生点 ([\d,]+) 格内。$/,
    en: (m) => Number(m[1]) === 1
      ? `Check passed: the selected target structure is within ${m[2]} blocks of spawn.`
      : `Check passed: all ${m[1]} selected target structures are within ${m[2]} blocks of spawn.`,
  },
  {
    re: /^([\d,]+) 格 · X (-?[\d,]+) · Z (-?[\d,]+) · (.+)$/,
    en: (m) => `${m[1]} blocks · X ${m[2]} · Z ${m[3]} · ${biomeInEnglish(m[4])}`,
  },
  { re: /^([\d,]+) 格$/, en: (m) => `${m[1]} blocks` },
  { re: /^正在检查当前种子 (-?\d+)…$/, en: (m) => `Checking current seed ${m[1]}…` },
  { re: /^已尝试 ([\d,]+) 个种子 · ([\d.]+) 秒$/, en: (m) => `Tried ${m[1]} ${plural(m[1], "seed")} · ${m[2]} s` },
  { re: /^已停止 · 共尝试 ([\d,]+) 个种子$/, en: (m) => `Stopped · ${m[1]} ${plural(m[1], "seed")} tried` },
  { re: /^搜索完成 · 共尝试 ([\d,]+) 个种子$/, en: (m) => `Search complete · ${m[1]} ${plural(m[1], "seed")} tried` },
  { re: /^达到尝试上限 · 共尝试 ([\d,]+) 个种子$/, en: (m) => `Attempt limit reached · ${m[1]} ${plural(m[1], "seed")} tried` },
  { re: /^文本种子已转换为 (-?\d+)$/, en: (m) => `Text seed converted to ${m[1]}` },
  { re: /^已生成种子 (-?\d+)$/, en: (m) => `Generated seed ${m[1]}` },
  { re: /^已在地图中打开候选种子 (-?\d+)$/, en: (m) => `Opened candidate seed ${m[1]} in the map` },
  { re: /^已跳到 X (-?[\d,]+) · Z (-?[\d,]+)$/, en: (m) => `Jumped to X ${m[1]} · Z ${m[2]}` },
  { re: /^版本：(.+)$/, en: (m) => `Version: ${m[1]}` },
  { re: /^种子：(-?\d+)$/, en: (m) => `Seed: ${m[1]}` },
  { re: /^出生点：X (-?[\d,]+) · Z (-?[\d,]+)$/, en: (m) => `Spawn: X ${m[1]} · Z ${m[2]}` },
  { re: /^Cubiomes 版本标签：(.+)$/, en: (m) => `Cubiomes version tag: ${m[1]}` },
  { re: /^文本种子 → Java 哈希结果 (-?\d+)$/, en: (m) => `Text seed → Java hash result ${m[1]}` },
];

// Chinese and English labels for the structures that appear as complete text
// nodes (chips, result rows, title attributes and tooltip headings).
for (const structure of STRUCTURES) {
  const english = structure.labelEn || structure.label;
  TRANSLATIONS_BY_KEY.set(structure.label, english);
  TRANSLATIONS_BY_KEY.set(`${structure.icon} ${structure.label}`, `${structure.icon} ${english}`);
}
for (const [id, label] of Object.entries(BIOME_LABELS)) {
  const english = humaniseBiomeName(id);
  if (!TRANSLATIONS_BY_KEY.has(label)) TRANSLATIONS_BY_KEY.set(label, english);
  TRANSLATIONS_BY_KEY.set(`· ${label}`, `· ${english}`);
}

const TITLES = {
  zh: "种子雷达 · Minecraft Java 种子地图与查找器（含基岩版 Beta）",
  en: "Seed Radar · Minecraft Java Seed Map & Finder (Bedrock Beta)",
};
const DESCRIPTIONS = {
  zh: "种子雷达：Minecraft Java 1.7+ 世界种子地图与本地种子查找器，含基岩版 1.18+ 群系地图 Beta；支持离线使用。",
  en: "Seed Radar: world seed map and local seed finder for Minecraft Java 1.7+, with a 1.18+ Bedrock biome map beta, available offline.",
};
const APPLE_TITLES = { zh: "种子雷达", en: "Seed Radar" };
const MANIFESTS = { zh: "./manifest.zh.webmanifest", en: "./manifest.webmanifest" };

function detectLanguage() {
  const query = new URLSearchParams(window.location.search).get("lang");
  if (query === "zh" || query === "en") return query;
  try {
    const saved = window.localStorage.getItem(LANGUAGE_KEY);
    if (saved === "zh" || saved === "en") return saved;
  } catch {
    // Storage can be blocked in private browsing; fall back to the browser language.
  }
  return (navigator.language || "").toLowerCase().startsWith("zh") ? "zh" : "en";
}

let language = detectLanguage();
let observer = null;
const textOriginals = new WeakMap();
const trackedTexts = new Set();
const attrOriginals = new Map();

function translateCore(text) {
  if (!text) return text;
  if (TRANSLATIONS_BY_KEY.has(text)) return TRANSLATIONS_BY_KEY.get(text);
  for (const pattern of PATTERNS) {
    if (pattern.re.test(text)) return text.replace(pattern.re, (...args) => pattern.en(args));
  }
  return text;
}

/** Translate a single string, preserving any surrounding whitespace. */
export function translateText(value) {
  const source = String(value ?? "");
  const match = source.match(/^(\s*)([\s\S]*?)(\s*)$/);
  if (!match) return source;
  const translated = translateCore(match[2]);
  return translated === match[2] ? source : `${match[1]}${translated}${match[3]}`;
}

/** Translate only when English is active. Useful for native share sheets. */
export function localize(value) {
  return language === "en" ? translateText(value) : String(value ?? "");
}

function isIgnored(node) {
  const element = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
  if (!element?.closest) return true;
  return Boolean(element.closest("script, style, noscript, [data-i18n-ignore]"));
}

function translateTextNode(node) {
  if (!node || node.nodeType !== Node.TEXT_NODE || isIgnored(node)) return;
  const source = node.nodeValue;
  if (!source || !/\S/.test(source)) return;
  const translated = translateText(source);
  if (translated === source) return;
  textOriginals.set(node, source);
  trackedTexts.add(node);
  node.nodeValue = translated;
}

function translateAttribute(element, attribute) {
  if (!element || isIgnored(element)) return;
  const current = element.getAttribute(attribute);
  if (!current) return;
  const translated = translateText(current);
  if (translated === current) return;
  let values = attrOriginals.get(element);
  if (!values) {
    values = new Map();
    attrOriginals.set(element, values);
  }
  values.set(attribute, current);
  element.setAttribute(attribute, translated);
}

function translateElementTree(root) {
  if (!root || root.nodeType === Node.DOCUMENT_TYPE_NODE) return;
  if (root.nodeType === Node.TEXT_NODE) {
    translateTextNode(root);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
  if (root.nodeType === Node.ELEMENT_NODE && isIgnored(root)) return;

  if (root.nodeType === Node.ELEMENT_NODE) {
    for (const attribute of TRANSLATE_ATTRS) translateAttribute(root, attribute);
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let node;
  while ((node = walker.nextNode())) {
    if (node.nodeType === Node.TEXT_NODE) {
      translateTextNode(node);
    } else {
      for (const attribute of TRANSLATE_ATTRS) translateAttribute(node, attribute);
    }
  }
}

function restoreAll() {
  for (const node of trackedTexts) {
    const original = textOriginals.get(node);
    if (original !== undefined) node.nodeValue = original;
    textOriginals.delete(node);
  }
  trackedTexts.clear();
  for (const [element, values] of attrOriginals) {
    for (const [attribute, original] of values) element.setAttribute(attribute, original);
  }
  attrOriginals.clear();
}

function updateLanguageChrome(lang) {
  const root = document.documentElement;
  const manifestLink = document.getElementById("manifestLink");
  const description = document.querySelector('meta[name="description"]');
  const appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
  const toggle = document.getElementById("langToggle");

  root.lang = lang === "zh" ? "zh-CN" : "en";
  document.title = TITLES[lang];
  if (description) description.setAttribute("content", DESCRIPTIONS[lang]);
  if (appleTitle) appleTitle.setAttribute("content", APPLE_TITLES[lang]);
  if (manifestLink) manifestLink.setAttribute("href", MANIFESTS[lang]);
  if (toggle) {
    toggle.textContent = lang === "zh" ? "EN" : "中文";
    const label = lang === "zh" ? "切换到英文" : "Switch to Chinese";
    toggle.setAttribute("title", label);
    toggle.setAttribute("aria-label", label);
  }
}

function applyLanguage(lang, { initial = false } = {}) {
  language = lang;
  updateLanguageChrome(lang);
  if (lang === "en") {
    translateElementTree(document.body);
    observe();
  } else {
    stopObserving();
    restoreAll();
  }
  if (!initial) window.dispatchEvent(new CustomEvent("seedradar:languagechange", { detail: { language: lang } }));
}

function stopObserving() {
  if (!observer) return;
  observer.disconnect();
  observer = null;
}

function observe() {
  if (observer || language !== "en") return;
  observer = new MutationObserver((mutations) => {
    if (language !== "en") return;
    for (const mutation of mutations) {
      if (mutation.type === "childList") {
        for (const node of mutation.addedNodes) translateElementTree(node);
      } else if (mutation.type === "characterData") {
        translateTextNode(mutation.target);
      } else if (mutation.type === "attributes") {
        translateAttribute(mutation.target, mutation.attributeName);
      }
    }
  });
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: TRANSLATE_ATTRS,
  });
}

/** Call once after the initial DOM is available. */
export function initI18n() {
  applyLanguage(language, { initial: true });
  return language;
}

export function getLanguage() {
  return language;
}

export function setLanguage(lang) {
  const next = lang === "en" ? "en" : "zh";
  try {
    window.localStorage.setItem(LANGUAGE_KEY, next);
  } catch {
    // Ignore blocked storage.
  }
  if (next === language) return language;
  applyLanguage(next);
  return next;
}

export function toggleLanguage() {
  return setLanguage(language === "zh" ? "en" : "zh");
}
