'use strict';

const { Plugin, PluginSettingTab, Setting, Notice, Modal } = require('obsidian');
const path = require('path');
const core = require('./style-core');

const DEFAULT_SETTINGS = {
  role: 'master',
  masterPath: null,
  excludedPlugins: [],
  managedPlugins: [],
  lastSync: null,
  profileHash: null,
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

class PushModal extends Modal {
  constructor(app, plugin) {
    super(app);
    this.plugin = plugin;
    this.selected = new Set();
  }

  onOpen() {
    this.renderList();
  }

  onClose() {
    this.contentEl.empty();
  }

  renderList() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass('style-hub-modal');
    contentEl.appendChild(el('h2', '', '更新样式到其他仓库'));
    contentEl.appendChild(el('p', 'style-hub-muted', '主库当前样式：在点击“更新”时即时读取，主库刚改过的主题、片段和样式插件也会带上。'));
    const masterPath = this.plugin.getVaultPath();
    contentEl.appendChild(el('div', 'style-hub-master', '主库：' + masterPath));
    const vaults = core.getRegisteredVaults().filter((v) => !core.samePath(v.path, masterPath));
    const list = el('div', 'style-hub-list');
    contentEl.appendChild(list);
    this.selected.clear();
    if (!vaults.length) {
      list.appendChild(el('div', 'style-hub-empty', '还没有发现其他 Obsidian 仓库。先在 Obsidian 里添加本地文件夹，再回来点更新。'));
    }
    let profileError = null;
    for (const vault of vaults) {
      let status;
      try {
        status = core.targetStatus(masterPath, vault, this.plugin.settings.excludedPlugins);
      } catch (error) {
        profileError = error;
        status = { status: 'error', label: '无法读取状态', defaultChecked: false };
      }
      if (!vault.exists) status = { status: 'missing', label: '文件夹不存在', defaultChecked: false };
      const row = el('label', 'style-hub-row');
      const box = el('input');
      box.type = 'checkbox';
      box.disabled = !vault.exists;
      box.checked = vault.exists && status.defaultChecked;
      if (box.checked) this.selected.add(vault.path);
      box.addEventListener('change', () => {
        if (box.checked) this.selected.add(vault.path);
        else this.selected.delete(vault.path);
        this.updateButton();
      });
      const info = el('div', 'style-hub-info');
      const top = el('div', 'style-hub-top');
      top.appendChild(el('span', 'style-hub-name', vault.name || vault.path));
      top.appendChild(el('span', 'style-hub-badge is-' + status.status, status.label));
      info.appendChild(top);
      info.appendChild(el('div', 'style-hub-path', vault.path));
      row.appendChild(box);
      row.appendChild(info);
      list.appendChild(row);
    }
    if (profileError) {
      contentEl.appendChild(el('div', 'style-hub-error', '主库样式读取失败：' + profileError.message));
    }
    contentEl.appendChild(el('p', 'style-hub-muted', '只会写入外观、主题、CSS 片段和勾选的插件；不会动笔记、工作区和私有设置。目标仓库若已在 Obsidian 中打开，更新后按 Ctrl+R 重新加载即可看到完整效果。'));
    const actions = el('div', 'style-hub-actions');
    this.buttonEl = el('button', 'mod-cta', '更新到所选仓库');
    this.buttonEl.addEventListener('click', () => this.applySelected());
    actions.appendChild(this.buttonEl);
    contentEl.appendChild(actions);
    this.updateButton();
  }

  updateButton() {
    if (!this.buttonEl) return;
    this.buttonEl.disabled = this.selected.size === 0;
    this.buttonEl.textContent = this.selected.size
      ? `更新到所选仓库（${this.selected.size}）`
      : '请选择要更新的仓库';
  }

  async applySelected() {
    const masterPath = this.plugin.getVaultPath();
    const targets = [...this.selected];
    if (!targets.length) return;
    this.buttonEl.disabled = true;
    this.buttonEl.textContent = '正在同步…';
    const results = [];
    for (const target of targets) {
      try {
        const result = core.applyStyle(masterPath, target, {
          excludedPlugins: this.plugin.settings.excludedPlugins,
          backupRoot: path.join(core.appDataDir(), 'backups'),
        });
        core.hubLog('push', { from: masterPath, target, ok: true, syncedPlugins: result.syncedPlugins });
        results.push({ ok: true, target, result });
      } catch (error) {
        core.hubLog('push', { from: masterPath, target, ok: false, error: String(error && error.stack || error) });
        results.push({ ok: false, target, error });
      }
    }
    this.plugin.settings.lastSync = new Date().toISOString();
    await this.plugin.saveSettings();
    this.showResults(results);
  }

  showResults(results) {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.appendChild(el('h2', '', '同步完成'));
    const list = el('div', 'style-hub-results');
    for (const item of results) {
      const line = el('div', item.ok ? 'style-hub-result is-ok' : 'style-hub-result is-fail');
      const name = path.basename(item.target);
      line.textContent = item.ok
        ? `✓ ${name}：已写入主题、${item.result.syncedPlugins.length} 个样式插件和样式中枢`
        : `✗ ${name}：${item.error && item.error.message ? item.error.message : item.error}`;
      list.appendChild(line);
    }
    contentEl.appendChild(list);
    if (results.some((r) => r.ok)) {
      contentEl.appendChild(el('p', 'style-hub-muted', '目标仓库如果正在 Obsidian 中打开：切换到该窗口按 Ctrl+R 重新加载。首次接入后，它会自带“从主库更新样式”按钮，以后也可以直接在那边点。'));
    }
    if (results.some((r) => r.ok)) {
      contentEl.appendChild(el('p', 'style-hub-muted', '更新前的原配置已自动备份到：' + path.join(core.appDataDir(), 'backups')));
    }
    const actions = el('div', 'style-hub-actions');
    const close = el('button', 'mod-cta', '好的');
    close.addEventListener('click', () => this.close());
    actions.appendChild(close);
    contentEl.appendChild(actions);
  }
}

class StyleHubSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    const plugin = this.plugin;
    const ownPath = plugin.getVaultPath();
    containerEl.empty();
    containerEl.addClass('style-hub-settings');
    containerEl.appendChild(el('h2', '', 'Style Hub · 样式中枢'));
    const master = plugin.isMaster();
    containerEl.appendChild(el('p', 'style-hub-muted',
      master ? '当前仓库是主库（样式来源）。在这里调好的外观会在点击更新时复制给其他仓库。'
        : '当前仓库是受管仓库（跟随主库）。点下方按钮即可重新套用主库最新样式。'));
    new Setting(containerEl).setName('当前仓库').setDesc(ownPath).setDisabled(true);
    if (master) {
      new Setting(containerEl)
        .setName('手动更新到其他仓库')
        .setDesc('打开仓库列表，勾选目标后点一次“更新”。不会后台自动运行。')
        .addButton((button) => button.setButtonText('更新样式…').setCta().onClick(() => plugin.openPushModal()));
      containerEl.appendChild(el('h3', '', '随样式一起复制的社区插件'));
      containerEl.appendChild(el('p', 'style-hub-muted', '主库当前启用的非视觉功能插件可以取消勾选，例如 Typora 快捷键属于编辑功能，默认不随视觉样式复制。以后新装的插件默认勾选。'));
      const cfg = path.join(ownPath, '.obsidian');
      const enabled = core.readJson(path.join(cfg, 'community-plugins.json'), []);
      for (const id of enabled) {
        if (id === core.HUB_ID) continue;
        const manifest = core.readJson(path.join(cfg, 'plugins', id, 'manifest.json'), {});
        let included = !plugin.settings.excludedPlugins.includes(id);
        new Setting(containerEl)
          .setName(manifest.name || id)
          .setDesc(`${id}${manifest.version ? ' · v' + manifest.version : ''}`)
          .addToggle((toggle) => toggle.setValue(included).onChange(async (value) => {
            if (value) plugin.settings.excludedPlugins = plugin.settings.excludedPlugins.filter((x) => x !== id);
            else if (!plugin.settings.excludedPlugins.includes(id)) plugin.settings.excludedPlugins.push(id);
            included = value;
            await plugin.saveSettings();
            new Notice(value ? `已纳入样式同步：${manifest.name || id}` : `不再复制该插件：${manifest.name || id}`);
          }));
      }
      new Setting(containerEl)
        .setName('上次从主库推送')
        .setDesc(plugin.settings.lastSync ? String(plugin.settings.lastSync).replace('T', ' ').slice(0, 19) : '还没有推送过');
    } else {
      new Setting(containerEl).setName('样式来源主库').setDesc(plugin.settings.masterPath || '未设置');
      new Setting(containerEl)
        .setName('从主库更新样式')
        .setDesc('立即读取主库当前的主题、CSS 片段、字号和样式插件，覆盖本仓库的外观配置。')
        .addButton((button) => button.setButtonText('从主库更新').setCta().onClick(async () => { await plugin.pullFromMaster(); this.display(); }));
      new Setting(containerEl)
        .setName('上次同步')
        .setDesc(plugin.settings.lastSync ? String(plugin.settings.lastSync).replace('T', ' ').slice(0, 19) : '尚未同步');
      new Setting(containerEl)
        .setName('受管插件')
        .setDesc((plugin.settings.managedPlugins || []).join('、') || '无');
    }
  }
}

class StyleHubPlugin extends Plugin {
  async onload() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, (await this.loadData()) || {});
    if (!this.settings.masterPath) {
      this.settings.masterPath = this.getVaultPath();
      this.settings.role = 'master';
      await this.saveSettings();
    }
    if (!Array.isArray(this.settings.excludedPlugins)) this.settings.excludedPlugins = [];
    core.hubLog('onload', { vault: this.getVaultPath(), role: this.settings.role, masterPath: this.settings.masterPath, version: this.manifest.version });
    if (this.isMaster()) {
      this.addRibbonIcon('refresh-cw', '更新样式到其他仓库', () => this.openPushModal());
      this.addCommand({ id: 'push-style-to-vaults', name: '更新样式到其他仓库…', callback: () => this.openPushModal() });
    } else {
      this.addRibbonIcon('refresh-cw', '从主库更新样式', async () => { await this.pullFromMaster(); });
      this.addCommand({ id: 'pull-style-from-master', name: '从主库更新样式', callback: async () => { await this.pullFromMaster(); } });
    }
    this.addSettingTab(new StyleHubSettingTab(this.app, this));
  }

  getVaultPath() {
    const adapter = this.app.vault.adapter;
    if (typeof adapter.getBasePath === 'function') return adapter.getBasePath();
    return adapter.basePath;
  }

  isMaster() {
    return this.settings.role === 'master';
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  openPushModal() {
    new PushModal(this.app, this).open();
  }

  async pullFromMaster() {
    const target = this.getVaultPath();
    const master = this.settings.masterPath;
    try {
      const result = core.applyStyle(master, target, { backupRoot: path.join(core.appDataDir(), 'backups') });
      this.settings = Object.assign({}, this.settings, result.follower);
      await this.saveSettings();
      core.hubLog('pull', { master, target, ok: true, syncedPlugins: result.syncedPlugins, fingerprint: result.fingerprint });
      new Notice(`样式已从主库更新\n包含 ${result.syncedPlugins.length} 个样式插件。\n如果主题或插件没有立即刷新，请按 Ctrl+R 重新加载。`, 9000);
    } catch (error) {
      core.hubLog('pull', { master, target, ok: false, error: String(error && error.stack || error) });
      new Notice('从主库更新样式失败：' + (error && error.message ? error.message : String(error)), 10000);
    }
  }
}

module.exports = StyleHubPlugin;
