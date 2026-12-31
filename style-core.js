/* Style Hub core: pure Node.js, no Obsidian dependency, so it can be tested separately. */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const HUB_ID = 'style-hub';
const HUB_FILES = ['main.js', 'manifest.json', 'styles.css', 'style-core.js'];
const STYLE_DIRS = ['themes', 'snippets'];

function appDataDir() {
  const base = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(base, 'obsidian-style-hub');
}

function hubLog(event, data) {
  try {
    const dir = appDataDir();
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'hub.log'),
      `[${new Date().toISOString()}] ${event} ${JSON.stringify(data || {})}\n`, 'utf8');
  } catch (_error) {
    // Logging must never break the plugin.
  }
}

function norm(p) {
  const out = path.resolve(String(p || '')).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? out.toLowerCase() : out;
}

function samePath(a, b) {
  return norm(a) === norm(b);
}

function readJson(file, fallback) {
  try {
    const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(text);
  } catch (_error) {
    return fallback;
  }
}

function writeText(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.style-hub-${process.pid}-${Date.now()}.tmp`;
  fs.writeFileSync(temp, text, 'utf8');
  try {
    fs.renameSync(temp, file);
  } catch (error) {
    try { fs.unlinkSync(file); } catch (_ignored) { /* absent */ }
    fs.renameSync(temp, file);
  }
}

function writeJson(file, value) {
  writeText(file, JSON.stringify(value, null, 2) + '\n');
}

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDir(from, to);
    else if (entry.isFile()) fs.copyFileSync(from, to);
  }
}

function hashFile(hash, rel, file) {
  hash.update(rel.replace(/\\/g, '/'));
  hash.update('\0');
  hash.update(fs.readFileSync(file));
  hash.update('\0');
}

function hashDir(hash, root, prefix, skipTopData) {
  if (!fs.existsSync(root)) return;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, entry.name);
      const rel = prefix + '/' + path.relative(root, full);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        if (skipTopData && rel === prefix + '/data.json') continue;
        hashFile(hash, rel, full);
      }
    }
  };
  walk(root);
}

function getRegisteredVaults() {
  const file = path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'obsidian', 'obsidian.json');
  const data = readJson(file, {});
  const vaults = (data && data.vaults) || {};
  return Object.keys(vaults).map((id) => {
    const vault = vaults[id] || {};
    return {
      id,
      path: vault.path,
      name: path.basename(vault.path || ''),
      open: Boolean(vault.open),
      exists: Boolean(vault.path && fs.existsSync(vault.path)),
    };
  }).filter((v) => v.path);
}

/**
 * Read the live style from the master vault at click time.
 * Visual style = appearance.json + themes + snippets + enabled community plugins
 * (minus plugins the user chose not to copy). Workspace and notes never enter the profile.
 */
function collectProfile(masterPath, excludedPlugins) {
  const cfg = path.join(masterPath, '.obsidian');
  const appearance = readJson(path.join(cfg, 'appearance.json'), null);
  if (!appearance) throw new Error('主库里没有找到 .obsidian/appearance.json，请先在主库配置外观。');
  const enabled = readJson(path.join(cfg, 'community-plugins.json'), []);
  const excluded = new Set(Array.isArray(excludedPlugins) ? excludedPlugins : []);
  const pluginIds = (Array.isArray(enabled) ? enabled : []).filter((id) =>
    typeof id === 'string' && id !== HUB_ID && !excluded.has(id) && fs.existsSync(path.join(cfg, 'plugins', id)));
  const hubDir = path.join(cfg, 'plugins', HUB_ID);
  if (!fs.existsSync(path.join(hubDir, 'main.js'))) throw new Error('主库里没有安装 Style Hub 插件。');

  const hash = crypto.createHash('sha256');
  hash.update(JSON.stringify(appearance));
  hash.update('\nplugins=' + pluginIds.join(','));
  for (const dir of STYLE_DIRS) hashDir(hash, path.join(cfg, dir), dir, false);
  for (const id of pluginIds) hashDir(hash, path.join(cfg, 'plugins', id), 'plugins/' + id, false);
  hashDir(hash, hubDir, 'plugins/' + HUB_ID, true);
  return {
    masterPath,
    appearance,
    pluginIds,
    fingerprint: hash.digest('hex'),
  };
}

function targetStatus(masterPath, target, excludedPlugins) {
  const profile = collectProfile(masterPath, excludedPlugins);
  const cfg = path.join(target.path, '.obsidian');
  const appearance = readJson(path.join(cfg, 'appearance.json'), null);
  const hub = readJson(path.join(cfg, 'plugins', HUB_ID, 'data.json'), null);
  const managed = Boolean(hub && hub.role === 'follower' && samePath(hub.masterPath, masterPath));
  const styled = Boolean(appearance && appearance.cssTheme === profile.appearance.cssTheme);
  if (managed && hub.profileHash === profile.fingerprint) return { status: 'latest', label: '已是最新', defaultChecked: false };
  if (managed) return { status: 'outdated', label: '主库已更新', defaultChecked: true };
  if (styled) return { status: 'legacy', label: '已有旧样式 · 未接入中枢', defaultChecked: false };
  if (appearance) return { status: 'unmatched', label: '样式与主库不同', defaultChecked: true };
  return { status: 'empty', label: '未应用主库样式', defaultChecked: true };
}

/**
 * Apply the master's current appearance, themes, snippets and style plugins to targetPath.
 * Only master-managed files are written. Notes and target workspace.json are never touched.
 */
function applyStyle(masterPath, targetPath, options) {
  options = options || {};
  masterPath = path.resolve(masterPath);
  targetPath = path.resolve(targetPath);
  if (samePath(masterPath, targetPath)) throw new Error('目标仓库就是主库，无需同步。');
  if (!fs.existsSync(path.join(masterPath, '.obsidian'))) throw new Error('主库路径不存在：' + masterPath);
  let excludedPlugins = options.excludedPlugins;
  if (!Array.isArray(excludedPlugins)) {
    const masterHub = readJson(path.join(masterPath, '.obsidian', 'plugins', HUB_ID, 'data.json'), {}) || {};
    excludedPlugins = Array.isArray(masterHub.excludedPlugins) ? masterHub.excludedPlugins : [];
  }
  const profile = collectProfile(masterPath, excludedPlugins);
  const masterCfg = path.join(masterPath, '.obsidian');
  const targetCfg = path.join(targetPath, '.obsidian');
  fs.mkdirSync(targetPath, { recursive: true });

  let backup = null;
  if (options.backupRoot && fs.existsSync(targetCfg)) {
    const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14) + '-' + Math.random().toString(36).slice(2, 6);
    backup = path.join(options.backupRoot, `${path.basename(targetPath)}-${stamp}`);
    copyDir(targetCfg, backup);
  }

  const oldHub = readJson(path.join(targetCfg, 'plugins', HUB_ID, 'data.json'), {}) || {};
  // 1) copy theme packages and CSS snippets from master (add/update only).
  for (const dir of STYLE_DIRS) {
    const src = path.join(masterCfg, dir);
    if (fs.existsSync(src)) copyDir(src, path.join(targetCfg, dir));
  }
  // 2) copy included style plugins, plus this hub as a follower.
  const pluginsDir = path.join(targetCfg, 'plugins');
  fs.mkdirSync(pluginsDir, { recursive: true });
  for (const id of profile.pluginIds) copyDir(path.join(masterCfg, 'plugins', id), path.join(pluginsDir, id));
  const hubTarget = path.join(pluginsDir, HUB_ID);
  fs.mkdirSync(hubTarget, { recursive: true });
  for (const name of HUB_FILES) {
    const from = path.join(masterCfg, 'plugins', HUB_ID, name);
    if (fs.existsSync(from)) fs.copyFileSync(from, path.join(hubTarget, name));
  }
  // 3) appearance is authoritative from master.
  writeJson(path.join(targetCfg, 'appearance.json'), profile.appearance);
  // 4) enable master's style plugins + hub, preserving unrelated plugins already enabled in target.
  const oldCommunity = readJson(path.join(targetCfg, 'community-plugins.json'), []);
  const previousManaged = Array.isArray(oldHub.managedPlugins) ? oldHub.managedPlugins : [];
  const kept = (Array.isArray(oldCommunity) ? oldCommunity : []).filter((id) =>
    typeof id === 'string' && id !== HUB_ID && !previousManaged.includes(id));
  const managedPlugins = [...new Set([...profile.pluginIds, HUB_ID])];
  const community = [...new Set([...kept, ...managedPlugins])];
  writeJson(path.join(targetCfg, 'community-plugins.json'), community);
  // 5) follower state (never copy the master's own data.json).
  const syncedAt = new Date().toISOString();
  const follower = {
    role: 'follower',
    masterPath,
    lastSync: syncedAt,
    profileHash: profile.fingerprint,
    managedPlugins,
  };
  writeJson(path.join(hubTarget, 'data.json'), follower);
  return {
    targetPath, masterPath, backup, syncedAt, fingerprint: profile.fingerprint,
    syncedPlugins: profile.pluginIds, enabledPlugins: community, follower,
  };
}

function updateFollowerState(targetPath, masterPath, managedPlugins, fingerprint, previous) {
  const data = Object.assign({}, previous || {}, {
    role: 'follower', masterPath, lastSync: new Date().toISOString(),
    profileHash: fingerprint, managedPlugins,
  });
  writeJson(path.join(targetPath, '.obsidian', 'plugins', HUB_ID, 'data.json'), data);
  return data;
}

module.exports = {
  HUB_ID, appDataDir, hubLog, norm, samePath, readJson, writeJson, copyDir,
  getRegisteredVaults, collectProfile, targetStatus, applyStyle, updateFollowerState,
};
