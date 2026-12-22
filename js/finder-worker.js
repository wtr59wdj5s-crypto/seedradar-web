import { SeedEngine } from "./engine-client.js";
import { formatSeed, parseSeedInput, randomSeed } from "./seed.js";
import { STRUCTURE_BY_NAME } from "./structures.js";

/**
 * Local seed finder.
 *
 * Random 64-bit seeds are scored by their estimated spawn. A seed is accepted
 * only when every selected structure has a viable position inside the chosen
 * radius. One generator handle is reused for each candidate (the facade
 * recreates it because a seed change is infrequent compared with scanning).
 */

let enginePromise = null;
let running = false;
let cancelled = false;

function getEngine() {
  if (!enginePromise) enginePromise = new SeedEngine().init();
  return enginePromise;
}

function nearestStructure(engine, name, spawn, maxDistance, version) {
  const regionSize = engine.regionSize(name, version);
  if (!regionSize) return null;
  const regionBlocks = regionSize * 16;
  const rxMin = Math.floor((spawn.x - maxDistance) / regionBlocks);
  const rxMax = Math.floor((spawn.x + maxDistance) / regionBlocks);
  const rzMin = Math.floor((spawn.z - maxDistance) / regionBlocks);
  const rzMax = Math.floor((spawn.z + maxDistance) / regionBlocks);

  let best = null;
  for (let rx = rxMin; rx <= rxMax; rx++) {
    for (let rz = rzMin; rz <= rzMax; rz++) {
      const position = engine.structurePosition(name, rx, rz);
      if (!position) continue;
      const dx = position.x - spawn.x;
      const dz = position.z - spawn.z;
      const distance = Math.hypot(dx, dz);
      if (distance > maxDistance) continue;
      if (best && distance >= best.distance) continue;
      if (!engine.isStructureViable(name, position.x, position.z)) continue;

      const info = STRUCTURE_BY_NAME[name];
      best = {
        name,
        label: info.label,
        icon: info.icon,
        color: info.color,
        x: position.x,
        z: position.z,
        distance,
        biome: engine.biomeName(engine.biomeIdAtBlock(position.x, position.z), version),
      };
    }
  }
  return best;
}

async function runSearch(message) {
  if (running) {
    self.postMessage({ type: "error", message: "已有搜索正在进行，请先停止。" });
    return;
  }

  running = true;
  cancelled = false;
  const version = Number(message.version);
  const count = Math.max(1, Math.min(20, Number(message.count) || 3));
  const maxDistance = Math.max(250, Number(message.maxDistance) || 1500);
  const maxAttempts = Math.max(100, Math.min(60000, Number(message.maxAttempts) || 15000));
  const startedAt = performance.now();
  const deadline = startedAt + 5 * 60 * 1000;
  let attempts = 0;
  let accepted = 0;
  let lastProgressAt = 0;

  try {
    const engine = await getEngine();
    const targets = [...new Set(message.targets || [])].filter(
      (name) => STRUCTURE_BY_NAME[name] && engine.isStructureAvailable(name, version),
    );
    if (!targets.length) {
      throw new Error("当前版本下没有可用的目标结构。");
    }

    const seenSeeds = new Set();
    const targetInfo = targets.map((name) => ({ name, label: STRUCTURE_BY_NAME[name].label }));

    while (!cancelled && accepted < count && attempts < maxAttempts) {
      if (performance.now() > deadline) break;

      attempts++;
      const seed = randomSeed();
      const seedText = formatSeed(seed);
      if (seenSeeds.has(seedText)) {
        attempts--;
        continue;
      }
      seenSeeds.add(seedText);

      engine.initWorld(version, seed);
      const spawn = engine.getSpawn();
      if (!spawn) continue;

      const found = [];
      let allFound = true;
      for (const name of targets) {
        const match = nearestStructure(engine, name, spawn, maxDistance, version);
        if (!match) {
          allFound = false;
          break;
        }
        found.push(match);
      }

      const now = performance.now();
      if (allFound && found.length === targets.length) {
        accepted++;
        const spawnBiome = engine.biomeName(engine.biomeIdAtBlock(spawn.x, spawn.z), version);
        self.postMessage({
          type: "result",
          index: accepted - 1,
          result: {
            seed: seedText,
            spawn,
            spawnBiome,
            structures: found,
            attempts,
            edition: "java",
            version,
            maxDistance,
          },
        });
        lastProgressAt = now;
      }

      if (now - lastProgressAt > 160) {
        lastProgressAt = now;
        self.postMessage({
          type: "progress",
          attempts,
          found: accepted,
          targetCount: count,
          elapsedMs: now - startedAt,
          targets: targetInfo,
        });
      }

      // Let queued cancel messages and progress renders through periodically.
      if (attempts % 25 === 0) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }

    if (!cancelled) {
      self.postMessage({
        type: "progress",
        attempts,
        found: accepted,
        targetCount: count,
        elapsedMs: performance.now() - startedAt,
        targets: targetInfo,
      });
    }

    self.postMessage({
      type: "done",
      cancelled,
      attempts,
      found: accepted,
      reason: cancelled
        ? "cancelled"
        : accepted >= count
          ? "complete"
          : attempts >= maxAttempts
            ? "limit"
            : "timeout",
    });
  } catch (error) {
    self.postMessage({
      type: "error",
      message: error instanceof Error ? error.message : String(error),
    });
    self.postMessage({
      type: "done",
      cancelled,
      attempts,
      found: accepted,
      reason: "error",
    });
  } finally {
    running = false;
  }
}

async function runCheck(message) {
  if (running) {
    self.postMessage({ type: "error", message: "已有搜索正在进行，请先停止。" });
    return;
  }

  running = true;
  cancelled = false;

  try {
    const engine = await getEngine();
    const version = Number(message.version);
    const maxDistance = Math.max(250, Number(message.maxDistance) || 1500);
    const seed = parseSeedInput(message.seed);
    const targets = [...new Set(message.targets || [])].filter(
      (name) => STRUCTURE_BY_NAME[name] && engine.isStructureAvailable(name, version),
    );
    if (!targets.length) throw new Error("当前版本下没有可用的目标结构。");

    engine.initWorld(version, seed);
    const spawn = engine.getSpawn();
    if (!spawn) throw new Error("无法计算这个种子的出生点。");

    const found = [];
    const missing = [];
    for (const name of targets) {
      const match = nearestStructure(engine, name, spawn, maxDistance, version);
      if (match) {
        found.push(match);
      } else {
        const info = STRUCTURE_BY_NAME[name];
        missing.push({
          name,
          label: info.label,
          icon: info.icon,
          color: info.color,
        });
      }
    }

    const spawnBiome = engine.biomeName(engine.biomeIdAtBlock(spawn.x, spawn.z), version);
    self.postMessage({
      type: "checkResult",
      result: {
        kind: "check",
        seed: formatSeed(seed),
        spawn,
        spawnBiome,
        structures: found,
        missing,
        version,
        maxDistance,
      },
    });
    self.postMessage({
      type: "done",
      cancelled: false,
      attempts: 1,
      found: found.length,
      targetCount: targets.length,
      reason: "checked",
    });
  } catch (error) {
    self.postMessage({
      type: "error",
      message: error instanceof Error ? error.message : String(error),
    });
    self.postMessage({
      type: "done",
      cancelled: false,
      attempts: 1,
      found: 0,
      targetCount: 0,
      reason: "error",
    });
  } finally {
    running = false;
  }
}

self.onmessage = (event) => {
  const message = event.data || {};
  if (message.type === "cancel") {
    cancelled = true;
    return;
  }
  if (message.type === "start") {
    void runSearch(message);
  }
  if (message.type === "check") {
    void runCheck(message);
  }
};
