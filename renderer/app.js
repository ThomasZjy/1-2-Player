'use strict';

const M = window.PTModel;
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const state = {
  settings: null,
  appInfo: null,
  scan: null,
  importRule: null,
  importGroup: null,
  sequence: null,
  holds: {},
  selection: new Set(),
  lastSelectedAssetId: null,
  loop: null,
  loopEnabled: false,
  timeline: null,
  currentFrame: 0,
  playing: false,
  fps: '24',
  fpsInfo: M ? M.parseFps('24') : { num: 24, den: 1, value: 24, arg: '24' },
  maya: { state: 'disconnected', message: 'Maya 未连接' },
  proxy: { active: false, done: 0, total: 0 },
  export: { jobId: null, active: false, outputPath: null },
  pendingPlay: false,
  sheetTab: 'sheet',
  modal: null,
};

let viewerCtx = null;
let timelineCtx = null;
let viewerBitmap = null;
let viewerBitmapUrl = '';
let viewerLoadToken = 0;
let viewerMissing = false;
let viewerLoading = false;
let viewerStatus = '';
let checkerPattern = null;
let timelineDragging = false;
let holdDrag = null;
let lastPrefetchAt = 0;
let sheetScrollTop = 0;

class ImageCache {
  constructor(getMaxBytes) {
    this.getMaxBytes = getMaxBytes;
    this.map = new Map();
    this.inflight = new Map();
    this.queue = [];
    this.active = 0;
    this.maxConcurrent = 2;
    this.pinnedUrl = null;
    this.bytes = 0;
  }
  has(url) { return this.map.has(url); }
  get(url) { return this.map.get(url) || null; }
  pin(url) { this.pinnedUrl = url || null; }
  load(url, options) {
    if (!url) return Promise.reject(new Error('没有图片地址'));
    options = options || {};
    const key = options.cacheKey || url;
    if (this.map.has(key)) {
      const bitmap = this.map.get(key);
      this.map.delete(key);
      this.map.set(key, bitmap);
      return Promise.resolve(bitmap);
    }
    if (this.inflight.has(key)) return this.inflight.get(key);
    const priority = !!options.priority;
    const promise = new Promise((resolve, reject) => {
      this.queue.push({
        url,
        key,
        priority,
        resizeWidth: options.resizeWidth,
        resizeHeight: options.resizeHeight,
        resolve,
        reject,
      });
      this.queue.sort((a, b) => Number(b.priority) - Number(a.priority));
      this.pump();
    });
    this.inflight.set(key, promise);
    return promise;
  }
  pump() {
    while (this.active < this.maxConcurrent && this.queue.length) {
      const task = this.queue.shift();
      this.active++;
      this.decode(task)
        .then((bitmap) => {
          this.map.set(task.key, bitmap);
          this.bytes += bitmap.width * bitmap.height * 4;
          task.resolve(bitmap);
        })
        .catch((err) => task.reject(err))
        .finally(() => {
          this.active--;
          this.inflight.delete(task.key);
          this.trim();
          this.pump();
        });
    }
  }
  async decode(task) {
    const response = await fetch(task.url);
    if (!response.ok) throw new Error('图片读取失败：' + response.status);
    const blob = await response.blob();
    if (task.resizeWidth && task.resizeHeight) {
      return createImageBitmap(blob, {
        resizeWidth: task.resizeWidth,
        resizeHeight: task.resizeHeight,
        resizeQuality: 'medium',
      });
    }
    return createImageBitmap(blob);
  }
  trim() {
    const max = Math.max(64 * 1024 * 1024, Number(this.getMaxBytes()) || 512 * 1024 * 1024);
    while (this.bytes > max && this.map.size > 1) {
      let evicted = null;
      for (const entry of this.map) {
        if (entry[0] !== this.pinnedUrl) { evicted = entry; break; }
      }
      if (!evicted) break;
      const [url, bitmap] = evicted;
      this.map.delete(url);
      this.bytes -= bitmap.width * bitmap.height * 4;
      try { bitmap.close(); } catch {}
    }
  }
  dropQueued() {
    const pending = this.queue.splice(0);
    for (const task of pending) {
      this.inflight.delete(task.key);
      try { task.reject(new Error('已取消排队')); } catch {}
    }
  }
  clear() {
    for (const bitmap of this.map.values()) {
      try { bitmap.close(); } catch {}
    }
    this.map.clear();
    this.dropQueued();
    this.bytes = 0;
    this.pinnedUrl = null;
  }
  stats() {
    return { cached: this.map.size, inflight: this.inflight.size, queued: this.queue.length, active: this.active, bytes: this.bytes };
  }
}

const imageCache = new ImageCache(() => (state.settings ? state.settings.performance.memoryCacheMB : 512));

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message, type) {
  const root = $('#toastRoot');
  const node = document.createElement('div');
  node.className = 'toast' + (type ? ' ' + type : '');
  node.textContent = message;
  root.appendChild(node);
  setTimeout(() => {
    node.style.opacity = '0';
    node.style.transition = 'opacity .2s';
    setTimeout(() => node.remove(), 240);
  }, 3600);
}

function openModal(options) {
  if (state.modal) state.modal.close();
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  const modal = document.createElement('div');
  modal.className = 'modal' + (options.wide ? ' wide' : '') + (options.narrow ? ' narrow' : '');
  modal.innerHTML = `
    <div class="modal-header">
      <div class="modal-title">${esc(options.title || '')}</div>
      <button class="modal-close" data-modal-close>×</button>
    </div>
    <div class="modal-body">${options.body || ''}</div>
    <div class="modal-footer">${options.footer || ''}</div>
  `;
  overlay.appendChild(modal);
  $('#modalRoot').appendChild(overlay);

  const close = () => {
    document.removeEventListener('keydown', onKey);
    overlay.remove();
    if (state.modal && state.modal.overlay === overlay) state.modal = null;
    if (options.onClose) options.onClose();
  };
  const onKey = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  };
  document.addEventListener('keydown', onKey);
  modal.querySelector('[data-modal-close]').addEventListener('click', close);
  state.modal = { overlay, modal, close, options };
  if (options.onMount) {
    const target = state.modal;
    // 让调用方先拿到 openModal 的返回值（m），再执行绑定。
    setTimeout(() => {
      if (state.modal !== target) return;
      options.onMount({ overlay, modal, close, body: modal.querySelector('.modal-body'), footer: modal.querySelector('.modal-footer') });
    }, 0);
  }
  return state.modal;
}

function setModalFooter(html) {
  if (!state.modal) return;
  state.modal.modal.querySelector('.modal-footer').innerHTML = html;
}

function confirmDialog(title, message) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const m = openModal({
      title,
      narrow: true,
      body: `<p style="line-height:1.9;color:var(--text-2);margin:4px 0">${esc(message)}</p>`,
      footer: `<button class="btn" data-cancel>取消</button><button class="btn btn-primary" data-ok>确定</button>`,
      onClose: () => finish(false),
    });
    m.modal.querySelector('[data-cancel]').addEventListener('click', () => { m.close(); finish(false); });
    m.modal.querySelector('[data-ok]').addEventListener('click', () => { finish(true); m.close(); });
  });
}

/* ------------------------------------------------------------------ */
/* init                                                                */
/* ------------------------------------------------------------------ */

async function init() {
  viewerCtx = $('#viewer').getContext('2d');
  timelineCtx = $('#timeline').getContext('2d');
  try {
    state.settings = await window.api.getSettings();
  } catch (err) {
    state.settings = {
      import: { defaultHold: 2, fps: '24', recursive: false },
      playback: { prefetchFrames: 12, checkerboard: true, missingMode: 'previous' },
      performance: { memoryCacheMB: 512, diskCacheMB: 4096, proxyMode: 'auto', proxyMaxEdge: 1920, proxyQuality: 82 },
      export: { movCrf: 18, movPreset: 'medium', background: '#000000', pngNaming: 'numbered' },
      maya: { enabled: false, host: '127.0.0.1', port: 17890, offset: 0, autoReconnect: true },
    };
    showToast('读取设置失败，使用默认设置', 'error');
  }
  state.fps = state.settings.import.fps || '24';
  state.fpsInfo = M.parseFps(state.fps);
  state.settings.playback.prefetchFrames = Number(state.settings.playback.prefetchFrames) || 12;
  bindUi();
  setupResize();
  setupEvents();
  setupDragDrop();
  setupKeyboard();
  refreshMaya();
  setFpsOptions();
  updateEmptyState();
  updateTransport();
  drawViewer();
  drawTimeline();
  requestAnimationFrame(tick);
}

function bindUi() {
  $('#btnImport').addEventListener('click', importFolder);
  $('#btnEmptyFolder').addEventListener('click', importFolder);
  $('#btnEmptyFiles').addEventListener('click', importFiles);
  $('#btnSettings').addEventListener('click', () => openSettings());
  $('#mayaBadge').addEventListener('click', () => openSettings('maya'));
  $$('.win-btn').forEach((button) => {
    button.addEventListener('click', () => window.api.windowControl(button.dataset.win));
  });
  const titlebar = $('.titlebar');
  titlebar.addEventListener('dblclick', (event) => {
    if (event.target.closest('button, input, select')) return;
    window.api.windowControl('maximize');
  });

  $('#btnPlay').addEventListener('click', togglePlay);
  $('#btnPrevFrame').addEventListener('click', () => stepFrame(-1));
  $('#btnNextFrame').addEventListener('click', () => stepFrame(1));
  $('#btnPrevImage').addEventListener('click', () => stepImage(-1));
  $('#btnNextImage').addEventListener('click', () => stepImage(1));
  $('#btnExport').addEventListener('click', openExportDialog);
  $('#btnLoop').addEventListener('click', toggleLoop);
  $('#btnIn').addEventListener('click', setLoopIn);
  $('#btnOut').addEventListener('click', setLoopOut);
  $('#btnClearLoop').addEventListener('click', clearLoop);

  $('#frameInput').addEventListener('change', applyFrameInput);
  $('#frameInput').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      applyFrameInput();
      event.target.blur();
    }
  });
  $('#fpsSelect').addEventListener('change', (event) => changeFps(event.target.value));

  $$('.side-tab').forEach((tab) => {
    tab.addEventListener('click', () => switchSideTab(tab.dataset.tab));
  });

  $('#btnBulkHold').addEventListener('click', applyBulkHold);
  $('#btnSelectAll').addEventListener('click', selectAllImages);
  $('#btnClearSelection').addEventListener('click', clearSelection);

  const timeline = $('#timeline');
  timeline.addEventListener('mousedown', onTimelineMouseDown);
  window.addEventListener('mousemove', onTimelineMouseMove);
  window.addEventListener('mouseup', () => {
    timelineDragging = false;
    if (holdDrag) {
      holdDrag = null;
      renderSheet();
      updateTransport();
      drawTimeline();
      $('#timeline').style.cursor = 'crosshair';
    }
  });
}

function setupResize() {
  const resize = () => {
    drawViewer();
    drawTimeline();
  };
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(resize);
    ro.observe($('#viewerWrap'));
    ro.observe($('#timeline'));
    ro.observe($('.side-pane'));
  }
  window.addEventListener('resize', resize);
}

function setupEvents() {
  window.api.on('proxy:progress', (data) => {
    if (!state.sequence || data.sequenceId !== state.sequence.id) return;
    state.proxy = { active: true, done: data.done, total: data.total };
    updateProxyStatus();
  });
  window.api.on('proxy:updates', (data) => {
    if (!state.sequence || data.sequenceId !== state.sequence.id) return;
    for (const update of data.updates || []) {
      const asset = state.sequence.assets.find((a) => a.id === update.assetId);
      if (!asset) continue;
      if (update.proxyUrl) asset.proxyUrl = update.proxyUrl;
      if (update.thumbUrl) asset.thumbUrl = update.thumbUrl;
    }
    maybeStartPendingPlayback();
    const slot = state.timeline ? state.timeline.slotAt(state.currentFrame) : null;
    if (slot && slot.assetId) {
      const asset = state.sequence.assets.find((a) => a.id === slot.assetId);
      if (asset && asset.proxyUrl) loadCurrentImage();
    }
    renderInfo();
  });
  window.api.on('proxy:done', (data) => {
    if (!state.sequence || data.sequenceId !== state.sequence.id) return;
    state.proxy = { active: false, done: data.total, total: data.total };
    updateProxyStatus();
    maybeStartPendingPlayback();
    loadCurrentImage();
  });
  window.api.on('proxy:error', (data) => {
    if (state.sequence && data.sequenceId !== state.sequence.id) return;
    state.proxy.active = false;
    state.pendingPlay = false;
    updateProxyStatus();
    loadCurrentImage();
    updateTransport();
    showToast(data.message || '代理生成失败', 'error');
  });
  window.api.on('proxy:cancelled', () => {
    state.proxy.active = false;
    updateProxyStatus();
    showToast('已取消代理生成');
  });
  window.api.on('maya:status', (status) => {
    state.maya = status || { state: 'disconnected', message: 'Maya 未连接' };
    updateMayaBadge();
    renderInfo();
  });
  window.api.on('export:progress', (data) => {
    if (!state.export.jobId || data.jobId !== state.export.jobId) return;
    updateExportProgress(data.percent || 0, `正在导出 ${data.frame || 0} / ${data.total || 0} 帧`);
  });
  window.api.on('export:done', (data) => {
    if (!state.export.jobId || data.jobId !== state.export.jobId) return;
    state.export.active = false;
    state.export.outputPath = data.outputPath;
    state.export.format = data.format;
    updateExportProgress(100, '导出完成');
    const dialog = $('#exportDialog');
    const footer = state.modal ? state.modal.modal : document;
    if (dialog) {
      const status = dialog.querySelector('#exportStatus');
      if (status) {
        status.innerHTML = `<span class="export-done">已导出 ${data.frames != null ? data.frames : data.expected} 帧${data.warning ? '（' + esc(data.warning) + '）' : ''}</span><br><span class="muted small">${esc(data.outputPath)}</span>`;
      }
    }
    const start = footer.querySelector('#btnStartExport');
    if (start) { start.disabled = false; start.textContent = '再次导出'; }
    const cancel = footer.querySelector('#btnCancelExport');
    if (cancel) cancel.hidden = true;
    const open = footer.querySelector('#btnOpenExport');
    if (open) { open.hidden = false; open.dataset.path = data.outputPath; open.dataset.kind = data.format || ''; }
    showToast('导出完成：' + data.outputPath, 'ok');
  });
  window.api.on('export:error', (data) => {
    if (!state.export.jobId || data.jobId !== state.export.jobId) return;
    state.export.active = false;
    updateExportProgress(0, '导出失败：' + data.message);
    showToast('导出失败：' + data.message, 'error');
    const footer = state.modal ? state.modal.modal : document;
    const start = footer.querySelector('#btnStartExport');
    if (start) { start.disabled = false; start.textContent = '开始导出'; }
    const cancel = footer.querySelector('#btnCancelExport');
    if (cancel) cancel.hidden = true;
  });
  window.api.on('export:cancelled', () => {
    state.export.active = false;
    updateExportProgress(0, '已取消导出');
    const footer = state.modal ? state.modal.modal : document;
    const start = footer.querySelector('#btnStartExport');
    if (start) { start.disabled = false; start.textContent = '开始导出'; }
    const cancel = footer.querySelector('#btnCancelExport');
    if (cancel) cancel.hidden = true;
  });
}

function setupDragDrop() {
  const wrap = $('#viewerWrap');
  window.addEventListener('dragover', (event) => {
    event.preventDefault();
    if (!state.sequence) wrap.classList.add('dragover');
  });
  window.addEventListener('dragleave', (event) => {
    if (event.target === document.documentElement || event.relatedTarget == null) wrap.classList.remove('dragover');
  });
  window.addEventListener('drop', async (event) => {
    event.preventDefault();
    wrap.classList.remove('dragover');
    const files = Array.from(event.dataTransfer.files || []);
    if (!files.length) return;
    const paths = [];
    for (const file of files) {
      try {
        const p = window.api.getPathForFile(file);
        if (p) paths.push(p);
      } catch {}
    }
    if (!paths.length) {
      showToast('没有拿到文件路径，请改用“选择文件夹”', 'error');
      return;
    }
    await startScan(paths);
  });
}

function setupKeyboard() {
  document.addEventListener('keydown', (event) => {
    if (state.modal) return;
    const target = event.target;
    const tag = (target && target.tagName) || '';
    const type = ((target && target.type) || '').toLowerCase();
    const isTextEditing = tag === 'TEXTAREA' ||
      (tag === 'INPUT' && !['number', 'range', 'checkbox', 'radio'].includes(type));
    if (isTextEditing) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key;
    if (event.repeat && (key === ' ' || key === 'ArrowLeft' || key === 'ArrowRight')) return;
    if (key === ' ') {
      // 防止焦点在按钮上时同时触发按钮点击和全局播放，导致“播一下又暂停”。
      event.preventDefault();
      togglePlay();
      return;
    }
    if (key === 'ArrowLeft') {
      event.preventDefault();
      if (event.shiftKey) stepImage(-1);
      else stepFrame(-1);
      return;
    }
    if (key === 'ArrowRight') {
      event.preventDefault();
      if (event.shiftKey) stepImage(1);
      else stepFrame(1);
      return;
    }
    if (key === 'Home') { event.preventDefault(); seek(0); return; }
    if (key === 'End') { event.preventDefault(); seek((state.timeline ? state.timeline.totalFrames : 1) - 1); return; }
    if (key === 'i' || key === 'I') { event.preventDefault(); setLoopIn(); return; }
    if (key === 'o' || key === 'O') { event.preventDefault(); setLoopOut(); return; }
    if (key === 'l' || key === 'L') { event.preventDefault(); toggleLoop(); return; }
  });
}

/* ------------------------------------------------------------------ */
/* import                                                              */
/* ------------------------------------------------------------------ */

async function importFolder() {
  const p = await window.api.pickFolder();
  if (p) await startScan([p]);
}

async function importFiles() {
  const paths = await window.api.pickImages();
  if (paths && paths.length) await startScan(paths);
}

async function startScan(paths) {
  try {
    showToast('正在扫描素材…');
    const scan = await window.api.scanPaths(paths);
    if (!scan || !scan.files.length) {
      showToast('没有找到支持的图片文件（PNG / JPG / TGA）', 'error');
      return;
    }
    state.scan = scan;
    openImportDialog(scan);
  } catch (err) {
    showToast(err.message || '扫描失败', 'error');
  }
}

function openImportDialog(scan) {
  if (state.sequence && !state.export.active) {
    // 允许直接替换；当前 P0 没有工程文件，替换不丢项目数据。
  }
  const rules = scan.rules || M.NAMING_RULES;
  const defaultHold = state.settings.import.defaultHold || 2;
  const defaultFps = state.settings.import.fps || '24';
  const ruleOptions = rules.map((r) => `<option value="${esc(r.id)}">${esc(r.label)}</option>`).join('') +
    '<option value="custom">自定义正则…</option>';
  const fpsOptions = ['24', '25', '30', '23.976', '29.97', '60'].map((v) => `<option value="${v}"${v === defaultFps ? ' selected' : ''}>${v}</option>`).join('');
  const body = `
    <div class="import-summary">
      <div><div class="big">${scan.files.length}</div><div class="muted">个文件</div></div>
      <div style="min-width:0"><div style="font-weight:600">${esc(scan.folderLabel || '素材')}</div><div class="muted">识别为 ${scan.groups.length} 个图层组${scan.warnings && scan.warnings.length ? ' · ' + scan.warnings.length + ' 条警告' : ' · 顺序按帧号'}</div></div>
    </div>
    <div class="form-section">
      <div class="form-grid">
        <label>图层组</label>
        <select class="select" id="importGroup"></select>
        <label>命名规则</label>
        <select class="select" id="importRule">${ruleOptions}</select>
        <label id="customRuleLabel" hidden>正则表达式</label>
        <div class="form-row" id="customRuleRow" hidden>
          <input class="text-input" id="customRegex" value="^([A-Za-z]+)[-_]?(\\d+)$" spellcheck="false">
          <span class="muted small">帧号组</span><input class="text-input" id="customFrameGroup" style="width:48px" type="number" min="1" value="2">
          <span class="muted small">层号组</span><input class="text-input" id="customPrefixGroup" style="width:48px" type="number" min="0" value="1">
          <button class="btn" id="btnApplyRule">应用</button>
        </div>
        <label>一拍几</label>
        <div class="form-row">
          <input class="text-input" id="importHold" type="number" min="1" max="999" value="${defaultHold}" style="width:80px;flex:none">
          <span class="muted small">每张图默认持续帧数；导入后可在律表逐张修改</span>
        </div>
        <label>帧率</label>
        <div class="form-row">
          <select class="select compact" id="importFps">${fpsOptions}</select>
          <span class="muted small">默认 24；23.976 / 29.97 用分数帧率</span>
        </div>
      </div>
    </div>
    <div class="form-section">
      <h3 style="margin:0 0 8px;color:var(--text-2);font-size:12px">预览</h3>
      <div id="importPreview"></div>
      <ul class="warning-list" id="importWarnings"></ul>
    </div>
  `;
  const m = openModal({
    title: '导入序列',
    body,
    wide: true,
    footer: '<div class="footer-left" id="importFooterInfo"></div><button class="btn" data-cancel>取消</button><button class="btn btn-primary" id="btnDoImport">导入</button>',
    onMount: ({ close }) => {
      state.importRule = rules[0];
      state.importGroups = null;
      state.importGroup = null;
      const groupSelect = m.modal.querySelector('#importGroup');
      const ruleSelect = m.modal.querySelector('#importRule');
      const customRow = m.modal.querySelector('#customRuleRow');
      const customLabel = m.modal.querySelector('#customRuleLabel');
      const apply = () => {
        const rule = currentImportRule();
        state.importRule = rule;
        const analysis = M.analyzeFiles(scan.files, rule);
        state.importGroups = analysis.groups;
        state.importWarnings = analysis.warnings;
        renderImportGroups();
        renderImportPreview();
      };
      const currentImportRule = () => {
        if (ruleSelect.value === 'custom') {
          return {
            id: 'custom',
            label: '自定义',
            regex: m.modal.querySelector('#customRegex').value || '^(\\d+)$',
            frameGroup: Number(m.modal.querySelector('#customFrameGroup').value) || 1,
            prefixGroup: Number(m.modal.querySelector('#customPrefixGroup').value) || 0,
          };
        }
        return rules.find((r) => r.id === ruleSelect.value) || rules[0];
      };
      const updateCustomVisibility = () => {
        const custom = ruleSelect.value === 'custom';
        customRow.hidden = !custom;
        customLabel.hidden = !custom;
      };
      ruleSelect.addEventListener('change', () => {
        updateCustomVisibility();
        if (ruleSelect.value !== 'custom') apply();
      });
      m.modal.querySelector('#btnApplyRule').addEventListener('click', apply);
      groupSelect.addEventListener('change', () => {
        state.importGroup = (state.importGroups || []).find((g) => String(g.prefix) === groupSelect.value) || null;
        renderImportPreview();
      });
      m.modal.querySelector('[data-cancel]').addEventListener('click', close);
      m.modal.querySelector('#btnDoImport').addEventListener('click', async () => {
        const button = m.modal.querySelector('#btnDoImport');
        const group = state.importGroup;
        if (!group) { showToast('请选择图层组', 'error'); return; }
        if (group.duplicates && group.duplicates.length) { showToast('该图层有重复帧号，不能导入', 'error'); return; }
        if (group.tooLarge) { showToast('该图层帧号跨度过大，不能导入', 'error'); return; }
        const hold = Math.max(1, Math.min(999, parseInt(m.modal.querySelector('#importHold').value, 10) || 2));
        const fps = m.modal.querySelector('#importFps').value || '24';
        button.disabled = true;
        button.textContent = '导入中…';
        try {
          const sequence = await window.api.commitImport({
            sessionId: scan.sessionId,
            prefix: group.prefix,
            rule: state.importRule,
            hold,
            fps,
          });
          state.sequence = sequence;
          state.holds = {};
          state.selection = new Set();
          state.lastSelectedAssetId = null;
          state.loop = null;
          state.loopEnabled = false;
          state.currentFrame = 0;
          state.playing = false;
          state.pendingPlay = false;
          state.fps = sequence.fps;
          state.fpsInfo = M.parseFps(sequence.fps);
          state.settings.import.defaultHold = hold;
          state.settings.import.fps = fps;
          state.proxy = { active: true, done: 0, total: sequence.assets.length * 2 };
          rebuildTimeline({ resetFrame: true });
          setFpsOptions();
          updateEmptyState();
          const bulk = $('#bulkHold');
          if (bulk) bulk.value = String(hold);
          renderAll();
          close();
          showToast('已导入 ' + sequence.assets.length + ' 张图，' + state.timeline.totalFrames + ' 帧', 'ok');
        } catch (err) {
          button.disabled = false;
          button.textContent = '导入';
          showToast(err.message || '导入失败', 'error');
        }
      });
      apply();
    },
  });
  function renderImportGroups() {
    const select = m.modal.querySelector('#importGroup');
    const groups = state.importGroups || [];
    if (!groups.length) {
      select.innerHTML = '<option value="">没有匹配的文件</option>';
      state.importGroup = null;
      return;
    }
    const previous = state.importGroup ? String(state.importGroup.prefix) : null;
    select.innerHTML = groups.map((g) => {
      const name = (g.prefix || '（无前缀）');
      return `<option value="${esc(g.prefix)}">${esc(name)} · ${g.count} 张 · ${g.firstFrame}–${g.lastFrame}${g.missingCount ? ' · 缺 ' + g.missingCount : ''}</option>`;
    }).join('');
    const match = previous != null ? groups.find((g) => String(g.prefix) === previous) : null;
    state.importGroup = match || groups[0];
    select.value = String(state.importGroup.prefix);
  }
  function renderImportPreview() {
    const group = state.importGroup;
    const preview = m.modal.querySelector('#importPreview');
    const warnings = m.modal.querySelector('#importWarnings');
    const footerInfo = m.modal.querySelector('#importFooterInfo');
    const importButton = m.modal.querySelector('#btnDoImport');
    if (!group) {
      preview.innerHTML = '<div class="note danger">没有可导入的图层组。请检查命名规则。</div>';
      warnings.innerHTML = '';
      footerInfo.textContent = '';
      importButton.disabled = true;
      return;
    }
    const samples = group.sample || (group.entries || []).slice(0, 8).map((e) => ({
      frameNumber: e.frameNumber,
      name: e.file ? e.file.name : '',
      prefix: e.prefix || '',
    }));
    const rows = samples.map((e) => `
      <tr><td class="right">${e.frameNumber}</td><td>${esc(e.name)}</td><td>${esc(e.prefix || '')}</td></tr>
    `).join('');
    preview.innerHTML = `
      <table class="preview-table">
        <thead><tr><th class="right">帧号</th><th>文件名</th><th>层号</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="3" class="muted">没有样本</td></tr>'}</tbody>
      </table>
    `;
    const list = [];
    for (const w of (state.importWarnings || [])) list.push({ text: w, danger: false });
    if (group.duplicates && group.duplicates.length) list.push({ text: '重复帧号：' + group.duplicates.slice(0, 12).join(', ') + '（不能导入）', danger: true });
    if (group.tooLarge) list.push({ text: '帧号跨度过大，无法作为序列导入', danger: true });
    if (group.missingCount) list.push({ text: '缺帧：' + group.missingFrames.slice(0, 16).join(', ') + (group.missingCount > 16 ? ' …' : '') + '；导入后会显示缺帧提示', danger: false });
    if (!list.length) list.push({ text: '命名与帧号检查通过', danger: false });
    warnings.innerHTML = list.map((x) => `<li class="${x.danger ? 'danger' : ''}">${esc(x.text)}</li>`).join('');
    footerInfo.textContent = `${group.count} 张 · ${group.firstFrame}–${group.lastFrame}`;
    importButton.disabled = !!(group.duplicates && group.duplicates.length) || !!group.tooLarge;
  }
}

/* ------------------------------------------------------------------ */
/* timeline state                                                      */
/* ------------------------------------------------------------------ */

function rebuildTimeline(options) {
  options = options || {};
  if (!state.sequence) {
    state.timeline = null;
    state.currentFrame = 0;
    updateTransport();
    return;
  }
  const old = state.timeline;
  let sourceFrame = null;
  let offset = 0;
  if (old && !options.resetFrame) {
    const oldSlot = old.slotAt(state.currentFrame);
    if (oldSlot) {
      sourceFrame = oldSlot.frameNumber;
      offset = state.currentFrame - oldSlot.start;
    }
  }
  state.sequence.fps = state.fps;
  state.timeline = M.buildTimeline(state.sequence, state.holds);
  if (!state.timeline.totalFrames) {
    state.currentFrame = 0;
  } else if (options.resetFrame || sourceFrame == null) {
    state.currentFrame = 0;
  } else {
    const slot = state.timeline.slots.find((s) => s.frameNumber === sourceFrame);
    if (slot) state.currentFrame = Math.min(slot.start + offset, slot.end - 1);
    else state.currentFrame = Math.min(state.currentFrame, state.timeline.totalFrames - 1);
  }
  if (state.loop) {
    state.loop.in = Math.max(1, Math.min(state.timeline.totalFrames, state.loop.in));
    state.loop.out = Math.max(state.loop.in, Math.min(state.timeline.totalFrames, state.loop.out));
  }
  state.selection = new Set([...state.selection].filter((id) => state.sequence.assets.some((a) => a.id === id)));
  imageCache.trim();
  loadCurrentImage();
  updateTransport();
  if (!options.skipSheet) renderSheet();
  renderInfo();
  updateLoopSummary();
  drawViewer();
  drawTimeline();
}

function updateEmptyState() {
  const has = !!state.sequence;
  $('#emptyDrop').hidden = has;
  $('#seqTitle').textContent = has ? state.sequence.name + ' · ' + state.sequence.assets.length + ' 张' : '未导入序列';
  $('#btnExport').disabled = !has;
}

function renderAll() {
  updateEmptyState();
  setFpsOptions();
  updateTransport();
  renderSheet();
  renderInfo();
  updateLoopSummary();
  updateProxyStatus();
  drawViewer();
  drawTimeline();
}

function setFpsOptions() {
  const select = $('#fpsSelect');
  if (!select) return;
  const values = ['24', '25', '30', '23.976', '29.97', '60'];
  if (!values.includes(state.fps)) values.push(state.fps);
  select.innerHTML = values.map((v) => `<option value="${esc(v)}"${v === state.fps ? ' selected' : ''}>${esc(v)}</option>`).join('');
}

function updateTransport() {
  const total = state.timeline ? state.timeline.totalFrames : 0;
  const frameEl = $('#frameInput');
  if (document.activeElement !== frameEl) frameEl.value = total ? String(state.currentFrame + 1) : '1';
  frameEl.max = String(Math.max(1, total));
  $('#frameTotal').textContent = '/ ' + total;
  $('#btnPlay').textContent = state.pendingPlay ? '…' : (state.playing ? '❚❚' : '▶');
  $('#btnPlay').title = state.pendingPlay ? '代理生成中，完成自动播放；再按空格取消' : (state.playing ? '暂停（空格）' : '播放（空格）');
  $('#btnLoop').classList.toggle('active', state.loopEnabled);
  $('#btnLoop').textContent = state.loopEnabled ? '循环：开' : '循环：关';
  $('#timelineSummary').textContent = state.timeline
    ? `${state.timeline.imageSlots.length} 张 / ${state.timeline.slots.length} 个源帧 → ${total} 帧 · ${state.fps} fps`
    : '未导入序列';
  $('#sheetCount').textContent = state.timeline
    ? `${state.timeline.imageSlots.length} 张 / ${state.timeline.slots.length} 格`
    : '';
  const slot = state.timeline ? state.timeline.slotAt(state.currentFrame) : null;
  if (slot) {
    const asset = slot.asset;
    const name = asset ? asset.name : '缺帧 ' + slot.frameNumber;
    $('#hudLeft').textContent = `第 ${state.currentFrame + 1} / ${total} 帧 · ${name} · 持续 ${slot.hold} 帧`;
    $('#hudRight').textContent = state.sequence ? `${state.sequence.width || '?'}×${state.sequence.height || '?'} · ${state.fps} fps` : '';
    if (slot.missing) {
      const prev = state.timeline.nearestPreviousAsset(state.currentFrame);
      const prevText = prev ? ' · 显示前一张 ' + prev.asset.name : '';
      $('#missingBanner').hidden = false;
      $('#missingBanner').textContent = `缺帧：${slot.frameNumber}${prevText}`;
    } else {
      $('#missingBanner').hidden = true;
    }
  } else {
    $('#hudLeft').textContent = '';
    $('#hudRight').textContent = '';
    $('#missingBanner').hidden = true;
  }
  updateLoopSummary();
  updateMayaBadge();
}

function updateLoopSummary() {
  const el = $('#loopSummary');
  if (state.loopEnabled && state.loop) el.textContent = `循环 ${state.loop.in}–${state.loop.out}`;
  else if (state.loop) el.textContent = `区间 ${state.loop.in}–${state.loop.out}（未启用）`;
  else el.textContent = '';
}

function updateProxyStatus() {
  const el = $('#proxyStatus');
  if (!state.sequence) { el.textContent = ''; return; }
  if (state.proxy.active) {
    el.textContent = `代理 ${state.proxy.done}/${state.proxy.total}`;
  } else if (state.proxy.total) {
    el.textContent = '代理完成';
  } else {
    el.textContent = '';
  }
}

function updateMayaBadge() {
  const badge = $('#mayaBadge');
  if (!badge) return;
  const s = state.maya || { state: 'disconnected' };
  badge.className = 'badge ' + (s.state || 'disconnected');
  const text = badge.querySelector('span') || badge;
  const labels = {
    connected: 'Maya 已连接',
    connecting: '正在连接 Maya',
    error: 'Maya 连接异常',
    disconnected: 'Maya 未连接',
  };
  text.textContent = labels[s.state] || 'Maya 未连接';
  badge.title = s.message || '';
}

function sendMayaFrame() {
  if (!state.settings || !state.settings.maya.enabled) return;
  window.api.setMayaFrame(state.currentFrame + 1).catch(() => {});
}

/* ------------------------------------------------------------------ */
/* playback                                                            */
/* ------------------------------------------------------------------ */

function activePlayRange() {
  const total = state.timeline ? state.timeline.totalFrames : 0;
  if (state.loopEnabled && state.loop) {
    return { start: Math.max(0, state.loop.in - 1), end: Math.min(total, state.loop.out) };
  }
  return { start: 0, end: total };
}

function seek(frame, options) {
  options = options || {};
  if (!state.timeline || !state.timeline.totalFrames) return;
  const total = state.timeline.totalFrames;
  const next = Math.max(0, Math.min(total - 1, Math.floor(Number(frame) || 0)));
  if (next === state.currentFrame && !options.force) {
    updateTransport();
    return;
  }
  state.currentFrame = next;
  if (state.playing && !options.fromPlayback) {
    playAnchorFrame = next;
    playAnchorTime = performance.now();
  }
  loadCurrentImage();
  updateTransport();
  drawViewer();
  drawTimeline();
  sendMayaFrame();
}

function togglePlay() {
  if (!state.timeline || !state.timeline.totalFrames) return;
  if (state.playing) pausePlayback();
  else startPlayback();
}

function proxiesReadyForPlayback() {
  if (!state.sequence) return true;
  return state.sequence.assets.every((asset) => !assetNeedsProxy(asset) || !!asset.proxyUrl);
}

function maybeStartPendingPlayback() {
  if (!state.pendingPlay) return;
  if (!proxiesReadyForPlayback()) return;
  state.pendingPlay = false;
  showToast('代理已就绪，开始播放', 'ok');
  startPlayback();
}

function startPlayback() {
  if (!state.timeline || !state.timeline.totalFrames) return;
  if (state.pendingPlay) {
    state.pendingPlay = false;
    updateTransport();
    showToast('已取消等待代理');
    return;
  }
  if (!proxiesReadyForPlayback()) {
    state.pendingPlay = true;
    updateTransport();
    showToast('大图代理仍在生成，完成后会自动播放；再按空格可取消等待', 'ok');
    return;
  }
  const range = activePlayRange();
  if (state.currentFrame >= range.end - 1) {
    seek(range.start, { force: true });
  }
  state.playing = true;
  playAnchorFrame = state.currentFrame;
  playAnchorTime = performance.now();
  updateTransport();
}

function pausePlayback() {
  state.playing = false;
  updateTransport();
}

function stepFrame(delta) {
  if (!state.timeline) return;
  pausePlayback();
  seek(state.currentFrame + delta, { force: true });
}

function stepImage(dir) {
  if (!state.timeline) return;
  pausePlayback();
  const next = dir > 0
    ? state.timeline.nextImageStart(state.currentFrame)
    : state.timeline.prevImageStart(state.currentFrame);
  if (next != null) seek(next, { force: true });
}

let playAnchorTime = 0;
let playAnchorFrame = 0;

function tick(now) {
  if (state.playing && state.timeline) {
    const range = activePlayRange();
    if (range.end <= range.start) {
      pausePlayback();
    } else {
      let frame = playAnchorFrame + Math.floor((now - playAnchorTime) / 1000 * state.fpsInfo.value);
      if (frame >= range.end) {
        if (state.loopEnabled) {
          const span = range.end - range.start;
          frame = range.start + ((frame - range.start) % span);
          playAnchorFrame = frame;
          playAnchorTime = now;
        } else {
          frame = range.end - 1;
          pausePlayback();
        }
      }
      if (frame !== state.currentFrame) seek(frame, { fromPlayback: true });
    }
  }
  drawViewerIfNeeded();
  drawTimelineIfNeeded();
  requestAnimationFrame(tick);
}

let viewerDirty = true;
let timelineDirty = true;

function drawViewerIfNeeded() {
  if (!viewerDirty) return;
  viewerDirty = false;
  drawViewer();
}

function drawTimelineIfNeeded() {
  if (!timelineDirty) return;
  timelineDirty = false;
  drawTimeline();
}

/* ------------------------------------------------------------------ */
/* viewer                                                              */
/* ------------------------------------------------------------------ */

function setupChecker() {
  if (checkerPattern) return checkerPattern;
  const c = document.createElement('canvas');
  c.width = 24;
  c.height = 24;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#1a1d22';
  ctx.fillRect(0, 0, 24, 24);
  ctx.fillStyle = '#232830';
  ctx.fillRect(0, 0, 12, 12);
  ctx.fillRect(12, 12, 12, 12);
  checkerPattern = viewerCtx.createPattern(c, 'repeat');
  return checkerPattern;
}

function proxyThreshold() {
  return Math.max(320, Number(state.settings && state.settings.performance.proxyMaxEdge) || 1920);
}

function assetNeedsProxy(asset) {
  if (!asset) return false;
  const ext = String(asset.ext || '').toLowerCase();
  if (ext === 'tga' || ext === 'tif' || ext === 'tiff') return true;
  const mode = (state.settings && state.settings.performance.proxyMode) || 'auto';
  if (mode === 'all') return true;
  if (mode === 'off') return false;
  const edge = proxyThreshold();
  if (asset.width && asset.height && (asset.width > edge || asset.height > edge)) return true;
  return Number(asset.size) > 8 * 1024 * 1024;
}

function assetDisplayUrl(asset) {
  if (!asset) return null;
  if (asset.proxyUrl) return asset.proxyUrl;
  if (['tga', 'tif', 'tiff'].includes(String(asset.ext || '').toLowerCase())) return null;
  if (assetNeedsProxy(asset) && state.proxy.active) return null;
  return asset.originalUrl || null;
}

async function loadCurrentImage() {
  if (!state.timeline) {
    viewerBitmap = null;
    viewerBitmapUrl = '';
    viewerMissing = false;
    viewerDirty = true;
    return;
  }
  imageCache.dropQueued();
  const slot = state.timeline.slotAt(state.currentFrame);
  if (!slot) return;
  let asset = slot.asset;
  const missing = slot.missing;
  if (missing) {
    const prev = state.timeline.nearestPreviousAsset(state.currentFrame);
    asset = prev ? prev.asset : null;
  }
  if (!asset) {
    viewerBitmap = null;
    viewerBitmapUrl = '';
    viewerMissing = true;
    viewerLoading = false;
    viewerStatus = '';
    viewerDirty = true;
    return;
  }
  const waitingForProxy = assetNeedsProxy(asset) && !asset.proxyUrl && state.proxy.active;
  const url = assetDisplayUrl(asset);
  if (waitingForProxy) {
    const ext = String(asset.ext || '').toLowerCase();
    if (state.playing || ext === 'tga' || ext === 'tif' || ext === 'tiff') {
      // 播放中不逐帧解码 4K 原图，避免把播放线程拖死；保留上一张可见画面。
      viewerMissing = missing;
      viewerLoading = true;
      viewerStatus = '代理生成中…';
      viewerDirty = true;
      return;
    }
    const previewKey = asset.originalUrl + '#preview';
    if (viewerBitmap && viewerBitmapUrl === previewKey) {
      viewerMissing = missing;
      viewerLoading = false;
      viewerStatus = '代理生成中（低清预览）';
      viewerDirty = true;
      return;
    }
    const sourceW = Number(asset.width) || 1920;
    const sourceH = Number(asset.height) || 1080;
    const maxPreview = 1280;
    const previewScale = Math.min(1, maxPreview / Math.max(sourceW, sourceH));
    const previewW = Math.max(1, Math.round(sourceW * previewScale));
    const previewH = Math.max(1, Math.round(sourceH * previewScale));
    const token = ++viewerLoadToken;
    viewerLoading = true;
    viewerStatus = '代理生成中（低清预览）';
    viewerDirty = true;
    imageCache.pin(previewKey);
    try {
      const bitmap = await imageCache.load(asset.originalUrl, {
        priority: true,
        cacheKey: previewKey,
        resizeWidth: previewW,
        resizeHeight: previewH,
      });
      if (token !== viewerLoadToken) return;
      viewerBitmap = bitmap;
      viewerBitmapUrl = previewKey;
      viewerMissing = missing;
      viewerLoading = false;
      viewerStatus = '代理生成中（低清预览）';
      viewerDirty = true;
    } catch (err) {
      if (token !== viewerLoadToken) return;
      viewerLoading = false;
      viewerStatus = '代理生成中…';
      viewerDirty = true;
    }
    return;
  }
  if (!url) {
    viewerBitmap = null;
    viewerBitmapUrl = '';
    viewerMissing = missing;
    viewerLoading = true;
    viewerStatus = '代理不可用，请检查 FFmpeg';
    viewerDirty = true;
    return;
  }
  const token = ++viewerLoadToken;
  viewerLoading = true;
  viewerStatus = asset.proxyUrl ? '正在加载代理帧…' : '正在加载图像…';
  viewerDirty = true;
  imageCache.pin(url);
  if (window.__PT_DEBUG) console.log('[viewer] load', url, asset.name);
  try {
    const bitmap = await imageCache.load(url, { priority: true });
    if (token !== viewerLoadToken) return;
    viewerBitmap = bitmap;
    viewerBitmapUrl = url;
    viewerMissing = missing;
    viewerLoading = false;
    viewerStatus = '';
    viewerDirty = true;
    prefetchAround();
  } catch (err) {
    if (token !== viewerLoadToken) return;
    console.warn('[viewer] load failed', url, err && err.message);
    viewerBitmap = null;
    viewerBitmapUrl = '';
    viewerMissing = missing;
    viewerLoading = false;
    viewerStatus = '图像读取失败';
    viewerDirty = true;
  }
}

function prefetchAround() {
  if (!state.timeline) return;
  const now = performance.now();
  if (now - lastPrefetchAt < 350) return;
  lastPrefetchAt = now;
  if (imageCache.queue.length > 8) return;
  const configured = Math.max(2, Math.min(48, Number(state.settings.playback.prefetchFrames) || 12));
  const currentSlot = state.timeline.slotAt(state.currentFrame);
  const large = currentSlot && currentSlot.asset && assetNeedsProxy(currentSlot.asset);
  const ahead = state.playing ? (large ? 4 : Math.min(8, configured)) : (large ? 4 : configured);
  const behind = state.playing ? 2 : (large ? 2 : 4);
  const total = state.timeline.totalFrames;
  for (let d = 1; d <= ahead; d++) {
    prefetchFrame(state.currentFrame + d);
  }
  for (let d = 1; d <= behind; d++) {
    prefetchFrame(state.currentFrame - d);
  }
  function prefetchFrame(frame) {
    if (frame < 0 || frame >= total) return;
    const slot = state.timeline.slotAt(frame);
    if (!slot || !slot.asset) return;
    const asset = slot.asset;
    const url = assetDisplayUrl(asset);
    if (!url) return;
    if (imageCache.has(url) || imageCache.inflight.has(url)) return;
    imageCache.load(url, { priority: false }).catch(() => {});
  }
}

function drawViewer() {
  viewerDirty = false;
  const canvas = $('#viewer');
  const wrap = $('#viewerWrap');
  if (!viewerCtx || !canvas || !wrap) return;
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(1, wrap.clientWidth);
  const h = Math.max(1, wrap.clientHeight);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = viewerCtx;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#0b0c0f';
  ctx.fillRect(0, 0, w, h);
  if (state.settings && state.settings.playback.checkerboard) {
    ctx.fillStyle = setupChecker();
    ctx.fillRect(0, 0, w, h);
  }
  if (!viewerBitmap) {
    if (state.sequence) {
      ctx.fillStyle = 'rgba(0,0,0,.55)';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#8c96a5';
      ctx.font = '13px "Microsoft YaHei UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(viewerStatus || (viewerLoading ? '正在加载图像…' : '没有可显示的图像'), w / 2, h / 2);
    }
    return;
  }
  const iw = viewerBitmap.width;
  const ih = viewerBitmap.height;
  const scale = Math.min(w / iw, h / ih);
  const dw = Math.max(1, Math.floor(iw * scale));
  const dh = Math.max(1, Math.floor(ih * scale));
  const dx = Math.floor((w - dw) / 2);
  const dy = Math.floor((h - dh) / 2);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(viewerBitmap, dx, dy, dw, dh);
  if (viewerMissing) {
    ctx.fillStyle = 'rgba(8, 8, 10, .54)';
    ctx.fillRect(dx, dy, dw, dh);
  }
}

/* ------------------------------------------------------------------ */
/* timeline canvas                                                     */
/* ------------------------------------------------------------------ */

function timelineLayout(width) {
  const left = 12;
  const right = Math.max(12, width - 12);
  return {
    left,
    right,
    width: right - left,
    rulerTop: 0,
    rulerBottom: 30,
    blockTop: 38,
    blockHeight: 62,
    loopTop: 108,
    loopHeight: 16,
  };
}

function frameToX(frame, total, layout) {
  if (!total) return layout.left;
  return layout.left + (frame / total) * layout.width;
}

function xToFrame(x, total, layout) {
  if (!total) return 0;
  const ratio = (x - layout.left) / layout.width;
  return Math.max(0, Math.min(total - 1, Math.round(ratio * total)));
}

function drawTimeline() {
  timelineDirty = false;
  const canvas = $('#timeline');
  if (!canvas || !timelineCtx) return;
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(1, canvas.clientWidth);
  const h = Math.max(1, canvas.clientHeight);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = timelineCtx;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#101216';
  ctx.fillRect(0, 0, w, h);
  const layout = timelineLayout(w);
  const tl = state.timeline;
  if (!tl || !tl.totalFrames) {
    ctx.fillStyle = '#697382';
    ctx.font = '12px "Microsoft YaHei UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('导入序列后显示时间线', w / 2, h / 2);
    return;
  }
  const total = tl.totalFrames;
  ctx.strokeStyle = '#2a3039';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, layout.rulerBottom + .5);
  ctx.lineTo(w, layout.rulerBottom + .5);
  ctx.stroke();

  const targetTicks = Math.max(4, Math.floor(w / 100));
  const raw = Math.max(1, total / targetTicks);
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  let step = 1;
  for (const c of [1, 2, 5, 10]) {
    if (c * pow >= raw) { step = c * pow; break; }
  }
  ctx.font = '10px Consolas, "Microsoft YaHei UI", sans-serif';
  ctx.textAlign = 'center';
  for (let f = 0; f <= total; f += step) {
    const x = frameToX(f, total, layout);
    ctx.strokeStyle = f === 0 ? '#3a424e' : '#232932';
    ctx.beginPath();
    ctx.moveTo(x + .5, layout.rulerBottom - 5);
    ctx.lineTo(x + .5, layout.rulerBottom);
    ctx.stroke();
    if (f < total) {
      ctx.fillStyle = '#697382';
      ctx.fillText(String(f + 1), x, 13);
    }
  }

  for (const slot of tl.slots) {
    const x1 = frameToX(slot.start, total, layout);
    const x2 = frameToX(slot.end, total, layout);
    const bw = Math.max(1, x2 - x1);
    const selected = slot.assetId && state.selection.has(slot.assetId);
    if (slot.missing) {
      ctx.fillStyle = 'rgba(222,107,115,.14)';
      ctx.fillRect(x1, layout.blockTop, bw, layout.blockHeight);
      ctx.strokeStyle = 'rgba(222,107,115,.5)';
      ctx.strokeRect(x1 + .5, layout.blockTop + .5, Math.max(0, bw - 1), layout.blockHeight - 1);
      ctx.strokeStyle = 'rgba(222,107,115,.22)';
      for (let x = x1 + 6; x < x1 + bw - 2; x += 10) {
        ctx.beginPath();
        ctx.moveTo(x, layout.blockTop + 4);
        ctx.lineTo(x + 10, layout.blockTop + layout.blockHeight - 4);
        ctx.stroke();
      }
    } else {
      ctx.fillStyle = selected ? '#4a3a23' : '#2a303a';
      ctx.fillRect(x1, layout.blockTop, bw, layout.blockHeight);
      ctx.fillStyle = selected ? 'rgba(227,164,74,.22)' : 'rgba(255,255,255,.035)';
      ctx.fillRect(x1, layout.blockTop, bw, 18);
      ctx.strokeStyle = selected ? 'var(--accent)' : '#3a424e';
      ctx.strokeStyle = selected ? '#e3a44a' : '#3a424e';
      ctx.strokeRect(x1 + .5, layout.blockTop + .5, Math.max(0, bw - 1), layout.blockHeight - 1);
    }
    if (bw > 46) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x1 + 3, layout.blockTop, bw - 6, layout.blockHeight);
      ctx.clip();
      ctx.fillStyle = slot.missing ? '#e69ca2' : (selected ? '#f0c27d' : '#c3cad5');
      ctx.font = '10px Consolas, "Microsoft YaHei UI", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(String(slot.frameNumber), x1 + 5, layout.blockTop + 29);
      if (bw > 74) {
        ctx.fillStyle = '#8c96a5';
        ctx.font = '10px "Microsoft YaHei UI", sans-serif';
        const label = slot.missing ? '缺帧' : (slot.asset ? slot.asset.name : '');
        ctx.fillText(label, x1 + 5, layout.blockTop + 43);
      }
      ctx.restore();
    }
  }

  if (state.loop) {
    const x1 = frameToX(state.loop.in - 1, total, layout);
    const x2 = frameToX(state.loop.out, total, layout);
    ctx.fillStyle = state.loopEnabled ? 'rgba(227,164,74,.16)' : 'rgba(140,150,165,.10)';
    ctx.fillRect(x1, layout.loopTop, Math.max(1, x2 - x1), layout.loopHeight);
    ctx.strokeStyle = state.loopEnabled ? 'rgba(227,164,74,.65)' : 'rgba(140,150,165,.35)';
    ctx.strokeRect(x1 + .5, layout.loopTop + .5, Math.max(0, x2 - x1 - 1), layout.loopHeight - 1);
    ctx.fillStyle = state.loopEnabled ? '#e3a44a' : '#8c96a5';
    ctx.fillRect(x1, layout.loopTop, 2, layout.loopHeight);
    ctx.fillRect(x2 - 2, layout.loopTop, 2, layout.loopHeight);
    ctx.font = '10px Consolas, "Microsoft YaHei UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('循环', x1 + 5, layout.loopTop + 11);
  }

  const px = frameToX(state.currentFrame + .5, total, layout);
  ctx.strokeStyle = '#e3a44a';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(px + .5, layout.rulerBottom);
  ctx.lineTo(px + .5, layout.loopTop + layout.loopHeight + 4);
  ctx.stroke();
  ctx.fillStyle = '#e3a44a';
  ctx.beginPath();
  ctx.moveTo(px - 5, layout.rulerBottom);
  ctx.lineTo(px + 5, layout.rulerBottom);
  ctx.lineTo(px, layout.rulerBottom + 7);
  ctx.closePath();
  ctx.fill();
}

function findHoldEdgeSlot(x, layout) {
  if (!state.timeline) return null;
  for (const slot of state.timeline.slots) {
    if (!slot.assetId) continue;
    const edgeX = frameToX(slot.end, state.timeline.totalFrames, layout);
    if (Math.abs(x - edgeX) <= 7) return slot;
  }
  return null;
}

function onTimelineMouseDown(event) {
  if (!state.timeline || !state.timeline.totalFrames) return;
  const rect = $('#timeline').getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  const layout = timelineLayout(rect.width);
  const frame = xToFrame(x, state.timeline.totalFrames, layout);
  const slot = state.timeline.slotAt(frame);
  if (y >= layout.blockTop && y <= layout.blockTop + layout.blockHeight) {
    const edgeSlot = findHoldEdgeSlot(x, layout);
    if (edgeSlot) {
      holdDrag = {
        assetId: edgeSlot.assetId,
        startX: x,
        initialHold: edgeSlot.hold,
        lastHold: edgeSlot.hold,
        total: state.timeline.totalFrames,
        layout,
      };
      timelineDragging = false;
      $('#timeline').style.cursor = 'ew-resize';
      return;
    }
  }
  if (y >= layout.blockTop && y <= layout.blockTop + layout.blockHeight && slot) {
    if (event.shiftKey && state.lastSelectedAssetId) {
      selectRangeTo(slot.assetId, true);
    } else if (event.ctrlKey || event.metaKey) {
      toggleSelection(slot.assetId);
    } else if (slot.assetId) {
      state.selection = new Set([slot.assetId]);
      state.lastSelectedAssetId = slot.assetId;
      renderSheet();
    }
    if (slot.assetId) {
      seek(slot.start, { force: true });
      timelineDragging = true;
      return;
    }
  }
  timelineDragging = true;
  seek(frame, { force: true });
}

function onTimelineMouseMove(event) {
  if (!state.timeline) return;
  const rect = $('#timeline').getBoundingClientRect();
  const x = event.clientX - rect.left;
  const layout = timelineLayout(rect.width);
  if (holdDrag) {
    const deltaFrames = (x - holdDrag.startX) / layout.width * holdDrag.total;
    const nextHold = Math.max(1, Math.min(999, Math.round(holdDrag.initialHold + deltaFrames)));
    if (nextHold !== holdDrag.lastHold) {
      holdDrag.lastHold = nextHold;
      state.holds[holdDrag.assetId] = nextHold;
      rebuildTimeline({ skipSheet: true });
      drawTimeline();
    }
    return;
  }
  if (!timelineDragging) {
    const y = event.clientY - rect.top;
    let cursor = 'crosshair';
    if (y >= layout.blockTop && y <= layout.blockTop + layout.blockHeight && findHoldEdgeSlot(x, layout)) {
      cursor = 'ew-resize';
    }
    $('#timeline').style.cursor = cursor;
    return;
  }
  seek(xToFrame(x, state.timeline.totalFrames, layout), { force: true });
}

/* ------------------------------------------------------------------ */
/* selection & sheet                                                   */
/* ------------------------------------------------------------------ */

function toggleSelection(assetId) {
  if (!assetId) return;
  if (state.selection.has(assetId)) state.selection.delete(assetId);
  else state.selection.add(assetId);
  state.lastSelectedAssetId = assetId;
  renderSheet();
}

function selectRangeTo(assetId, keep) {
  if (!state.timeline || !assetId) return;
  const from = state.lastSelectedAssetId;
  if (!from || !keep) {
    state.selection = new Set([assetId]);
    state.lastSelectedAssetId = assetId;
    renderSheet();
    return;
  }
  const slots = state.timeline.imageSlots;
  const a = slots.findIndex((s) => s.assetId === from);
  const b = slots.findIndex((s) => s.assetId === assetId);
  if (a < 0 || b < 0) return;
  const start = Math.min(a, b);
  const end = Math.max(a, b);
  for (let i = start; i <= end; i++) state.selection.add(slots[i].assetId);
  state.lastSelectedAssetId = assetId;
  renderSheet();
}

function updateSelectionUI() {
  const count = state.selection.size;
  const info = $('#selectionInfo');
  const apply = $('#btnBulkHold');
  if (info) info.textContent = count ? `已选中 ${count} 张` : '未选中（Shift 连选 / Ctrl 多选）';
  if (apply) apply.disabled = count === 0;
}

function applyBulkHold() {
  if (!state.timeline || !state.selection.size) {
    showToast('请先选中要修改的图片', 'error');
    return;
  }
  const input = $('#bulkHold');
  const hold = Math.max(1, Math.min(999, parseInt(input.value, 10) || 1));
  const count = state.selection.size;
  for (const assetId of state.selection) state.holds[assetId] = hold;
  rebuildTimeline();
  renderSheet();
  showToast(`已将选中的 ${count} 张图改为 ${hold} 帧`, 'ok');
}

function selectAllImages() {
  if (!state.timeline) return;
  state.selection = new Set(state.timeline.imageSlots.map((slot) => slot.assetId));
  state.lastSelectedAssetId = null;
  renderSheet();
}

function clearSelection() {
  state.selection = new Set();
  state.lastSelectedAssetId = null;
  renderSheet();
}

function renderSheet() {
  const scroll = $('#sheetScroll');
  const empty = $('#sheetEmpty');
  if (!state.timeline || !state.timeline.slots.length) {
    scroll.innerHTML = '';
    empty.hidden = false;
    $('#sheetCount').textContent = '';
    updateSelectionUI();
    return;
  }
  empty.hidden = true;
  sheetScrollTop = scroll.scrollTop;
  const fragment = document.createDocumentFragment();
  for (const slot of state.timeline.slots) {
    const row = document.createElement('div');
    row.className = 'sheet-row' + (slot.missing ? ' missing' : '') + (slot.assetId && state.selection.has(slot.assetId) ? ' selected' : '');
    row.dataset.frame = String(slot.frameNumber);
    if (slot.assetId) row.dataset.assetId = slot.assetId;
    const frameNo = document.createElement('span');
    frameNo.className = 'frame-no';
    frameNo.textContent = String(slot.frameNumber);
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = slot.missing ? '缺帧' : slot.asset.name;
    name.title = name.textContent;
    const start = document.createElement('span');
    start.className = 'num';
    start.textContent = String(slot.start + 1);
    const hold = document.createElement('span');
    hold.className = 'num';
    if (slot.missing) {
      const tag = document.createElement('span');
      tag.className = 'missing-tag';
      tag.textContent = '缺帧';
      hold.appendChild(tag);
    } else {
      const input = document.createElement('input');
      input.className = 'hold-input';
      input.type = 'number';
      input.min = '1';
      input.max = '999';
      input.value = String(slot.hold);
      input.title = '持续帧数';
      input.addEventListener('click', (e) => e.stopPropagation());
      input.addEventListener('mousedown', (e) => e.stopPropagation());
      input.addEventListener('change', () => {
        const value = Math.max(1, Math.min(999, parseInt(input.value, 10) || 1));
        state.holds[slot.assetId] = value;
        rebuildTimeline();
        renderSheet();
        drawViewer();
        drawTimeline();
      });
      hold.appendChild(input);
    }
    const end = document.createElement('span');
    end.className = 'num';
    end.textContent = String(slot.end);
    row.append(frameNo, name, start, hold, end);
    row.addEventListener('click', (event) => {
      if (slot.assetId) {
        if (event.shiftKey) selectRangeTo(slot.assetId, true);
        else if (event.ctrlKey || event.metaKey) toggleSelection(slot.assetId);
        else {
          state.selection = new Set([slot.assetId]);
          state.lastSelectedAssetId = slot.assetId;
          renderSheet();
        }
        seek(slot.start, { force: true });
      } else {
        seek(slot.start, { force: true });
      }
    });
    fragment.appendChild(row);
  }
  scroll.innerHTML = '';
  scroll.appendChild(fragment);
  scroll.scrollTop = sheetScrollTop;
  $('#sheetCount').textContent = `${state.timeline.imageSlots.length} 张 / ${state.timeline.slots.length} 格`;
  updateSelectionUI();
}

function switchSideTab(tab) {
  state.sheetTab = tab;
  $$('.side-tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
  $('#sheetPanel').hidden = tab !== 'sheet';
  $('#infoPanel').hidden = tab !== 'info';
  if (tab === 'info') renderInfo();
}

function renderInfo() {
  if (!state.sequence) {
    $('#infoContent').innerHTML = '<p class="muted">导入序列后显示素材信息。</p>';
    return;
  }
  const seq = state.sequence;
  const tl = state.timeline;
  const missing = tl ? tl.slots.filter((s) => s.missing).length : seq.missingCount;
  const proxyActive = state.proxy.active ? `${state.proxy.done}/${state.proxy.total}` : (state.proxy.total ? '完成' : '未开始');
  const maya = state.maya || {};
  const rows = [
    ['序列', seq.name],
    ['图层前缀', seq.prefix || '（无）'],
    ['源帧范围', `${seq.firstFrame}–${seq.lastFrame}`],
    ['图片数量', `${seq.assets.length} 张`],
    ['源帧格数', `${tl ? tl.slots.length : (seq.lastFrame - seq.firstFrame + 1)} 格`],
    ['缺帧', `${missing} 帧`],
    ['时间线总帧数', `${tl ? tl.totalFrames : 0} 帧`],
    ['帧率', `${state.fps} fps`],
    ['分辨率', `${seq.width || '?'} × ${seq.height || '?'}`],
    ['代理/缩略图', proxyActive],
    ['Maya', maya.state === 'connected' ? '已连接' : (maya.message || '未连接')],
  ];
  let html = '<h3>素材</h3>';
  for (const [k, v] of rows) {
    html += `<div class="info-row"><span>${esc(k)}</span><span>${esc(v)}</span></div>`;
  }
  if (missing) {
    html += '<div class="warn-box">存在缺帧。播放器默认显示前一张并叠字“缺帧”；导出时缺帧按黑帧处理。</div>';
  }
  if (seq.missingFrames && seq.missingFrames.length) {
    html += '<h3>缺帧列表</h3><div class="note">' + seq.missingFrames.slice(0, 80).map(esc).join('、') + (seq.missingCount > 80 ? ' …' : '') + '</div>';
  }
  html += '<h3>Maya 同步</h3><div class="note">' + (state.settings && state.settings.maya.enabled ? '已启用，帧号 1:1 + 偏移 ' + esc(state.settings.maya.offset) : '未启用') + '</div>';
  $('#infoContent').innerHTML = html;
}

/* ------------------------------------------------------------------ */
/* loops & fps                                                         */
/* ------------------------------------------------------------------ */

function toggleLoop() {
  if (!state.timeline) return;
  state.loopEnabled = !state.loopEnabled;
  if (state.loopEnabled && !state.loop) {
    state.loop = { in: 1, out: state.timeline.totalFrames };
  }
  updateTransport();
  drawTimeline();
}

function setLoopIn() {
  if (!state.timeline) return;
  state.loop = state.loop || { in: 1, out: state.timeline.totalFrames };
  state.loop.in = state.currentFrame + 1;
  if (state.loop.out < state.loop.in) state.loop.out = state.timeline.totalFrames;
  state.loopEnabled = true;
  updateTransport();
  drawTimeline();
}

function setLoopOut() {
  if (!state.timeline) return;
  state.loop = state.loop || { in: 1, out: state.timeline.totalFrames };
  state.loop.out = state.currentFrame + 1;
  if (state.loop.in > state.loop.out) state.loop.in = 1;
  state.loopEnabled = true;
  updateTransport();
  drawTimeline();
}

function clearLoop() {
  state.loop = null;
  state.loopEnabled = false;
  updateTransport();
  drawTimeline();
}

function changeFps(value) {
  if (!state.sequence) { state.fps = value; state.fpsInfo = M.parseFps(value); return; }
  state.fps = value;
  state.fpsInfo = M.parseFps(value);
  pausePlayback();
  rebuildTimeline();
  setFpsOptions();
  state.settings.import.fps = value;
  window.api.updateSettings({ import: { fps: value } }).catch(() => {});
  showToast('帧率已改为 ' + value + ' fps；持续帧数不变，总时长随之变化');
}

function applyFrameInput() {
  if (!state.timeline) return;
  const value = parseInt($('#frameInput').value, 10);
  if (!isFinite(value)) {
    updateTransport();
    return;
  }
  pausePlayback();
  seek(value - 1, { force: true });
  const input = $('#frameInput');
  if (document.activeElement === input) input.blur();
}

/* ------------------------------------------------------------------ */
/* export                                                              */
/* ------------------------------------------------------------------ */

function openExportDialog() {
  if (!state.sequence || !state.timeline) {
    showToast('请先导入序列', 'error');
    return;
  }
  const hasLoop = !!(state.loop && state.loop.out > state.loop.in);
  const hasSelection = state.selection.size > 0;
  const defaultFormat = 'mov';
  const defaultRange = 'all';
  const settings = state.settings.export;
  const body = `
    <div id="exportDialog">
      <div class="form-section">
        <h3>格式</h3>
        <div class="radio-row">
          <label><input type="radio" name="exportFormat" value="mov" checked> H.264 MOV</label>
          <label><input type="radio" name="exportFormat" value="png"> PNG 序列</label>
        </div>
        <p class="form-hint" id="formatHint">MOV 使用 libx264，yuv420p，黑底合成；不支持 alpha。需要透明通道请导出 PNG 序列。</p>
      </div>
      <div class="form-section">
        <h3>范围</h3>
        <div class="radio-row">
          <label><input type="radio" name="exportRange" value="all" checked> 全部（${state.timeline.totalFrames} 帧）</label>
          <label><input type="radio" name="exportRange" value="loop"${hasLoop ? '' : ' disabled'}> 循环区间${hasLoop ? '（' + state.loop.in + '–' + state.loop.out + '）' : '（未设置）'}</label>
          <label><input type="radio" name="exportRange" value="selection"${hasSelection ? '' : ' disabled'}> 选中段${hasSelection ? '（' + state.selection.size + ' 张）' : '（未选中）'}</label>
        </div>
      </div>
      <div class="form-section">
        <h3>输出</h3>
        <div class="form-grid">
          <label>输出路径</label>
          <div class="form-row">
            <input class="text-input" id="exportPath" readonly placeholder="请选择输出路径">
            <button class="btn" id="btnBrowseExport">浏览…</button>
          </div>
          <label></label>
          <p class="form-hint">MOV 会写入指定文件；PNG 会在所选目录下新建 PNG_序列名_时间戳 子目录。</p>
        </div>
        <div class="note warn" style="margin-top:10px">Maya 2018 若无法通过 Image Plane 导入 MOV，请改用 PNG 序列；这是已确认的 fallback。</div>
      </div>
      <div class="form-section" id="movOptions">
        <h3>MOV 选项</h3>
        <div class="form-grid">
          <label>质量 CRF</label>
          <div class="form-row"><input class="text-input" id="movCrf" type="number" min="0" max="51" value="${Number(settings.movCrf) || 18}" style="width:90px"><span class="muted small">数值越小画质越高、文件越大；默认 18</span></div>
          <label>编码预设</label>
          <select class="select" id="movPreset">
            ${['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium', 'slow', 'slower', 'veryslow'].map((p) => `<option value="${p}"${p === settings.movPreset ? ' selected' : ''}>${p}</option>`).join('')}
          </select>
          <label>背景色</label>
          <div class="form-row"><input type="color" id="movBackground" value="${esc(settings.background || '#000000')}" style="width:52px;height:30px;border:1px solid var(--line);border-radius:5px;background:var(--bg-2)"><span class="muted small">H.264 不支持 alpha，透明区域合成到此颜色；默认黑底</span></div>
        </div>
      </div>
      <div class="form-section" id="pngOptions" hidden>
        <h3>PNG 选项</h3>
        <div class="form-grid">
          <label>命名</label>
          <select class="select" id="pngNaming" style="width:260px">
            <option value="numbered"${settings.pngNaming !== 'original' ? ' selected' : ''}>按时间线帧号（0001.png）</option>
            <option value="original"${settings.pngNaming === 'original' ? ' selected' : ''}>保留原图名（持续 &gt; 1 时追加帧号）</option>
          </select>
          <label></label>
          <p class="form-hint">默认按时间线帧号输出，并附带 frame_map.csv。选择“保留原图名”时，hold&gt;1 的图片会输出为“原名_f000123.png”。</p>
        </div>
      </div>
      <div class="export-progress"><div id="exportProgressBar"></div></div>
      <div class="export-status" id="exportStatus">尚未开始导出</div>
    </div>
  `;
  const m = openModal({
    title: '导出',
    body,
    footer: `
      <div class="footer-left" id="exportFooterInfo"></div>
      <button class="btn" id="btnOpenExport" hidden>打开目录</button>
      <button class="btn btn-danger" id="btnCancelExport" hidden>取消导出</button>
      <button class="btn" data-close>关闭</button>
      <button class="btn btn-primary" id="btnStartExport">开始导出</button>
    `,
    onMount: ({ close }) => {
      state.export = { jobId: null, active: false, outputPath: null };
      const dialog = m.modal;
      const formatRadios = Array.from(dialog.querySelectorAll('input[name="exportFormat"]'));
      const rangeRadios = Array.from(dialog.querySelectorAll('input[name="exportRange"]'));
      const pathInput = dialog.querySelector('#exportPath');
      const movOptions = dialog.querySelector('#movOptions');
      const pngOptions = dialog.querySelector('#pngOptions');
      const formatHint = dialog.querySelector('#formatHint');
      const status = dialog.querySelector('#exportStatus');
      const start = dialog.querySelector('#btnStartExport');
      const cancel = dialog.querySelector('#btnCancelExport');
      const open = dialog.querySelector('#btnOpenExport');

      const getFormat = () => formatRadios.find((r) => r.checked).value;
      const getRange = () => {
        const checked = rangeRadios.find((r) => r.checked && !r.disabled);
        return checked ? checked.value : 'all';
      };
      const updateFormat = () => {
        const f = getFormat();
        movOptions.hidden = f !== 'mov';
        pngOptions.hidden = f !== 'png';
        formatHint.textContent = f === 'mov'
          ? 'MOV 使用 libx264，yuv420p，黑底合成；不支持 alpha。需要透明通道请导出 PNG 序列。'
          : 'PNG 保留 alpha，默认 8-bit RGBA sRGB；文件名可用时间线帧号或原图名。';
        pathInput.value = state.export.paths ? (state.export.paths[f] || '') : '';
      };
      state.export.paths = { mov: '', png: '' };
      formatRadios.forEach((r) => r.addEventListener('change', updateFormat));
      dialog.querySelector('[data-close]').addEventListener('click', close);

      dialog.querySelector('#btnBrowseExport').addEventListener('click', async () => {
        if (getFormat() === 'mov') {
          const name = String(state.sequence.name || 'playback').replace(/[\\/:*?"<>|]/g, '_') + '.mov';
          const p = await window.api.chooseMovPath(name);
          if (p) {
            state.export.paths.mov = p;
            pathInput.value = p;
          }
        } else {
          const p = await window.api.chooseDir();
          if (p) {
            state.export.paths.png = p;
            pathInput.value = p;
          }
        }
      });

      cancel.addEventListener('click', () => {
        if (state.export.jobId) window.api.cancelExport(state.export.jobId);
      });
      open.addEventListener('click', () => {
        if (!open.dataset.path) return;
        if (open.dataset.kind === 'mov') window.api.showItemInFolder(open.dataset.path);
        else window.api.openPath(open.dataset.path);
      });

      start.addEventListener('click', async () => {
        const format = getFormat();
        const outputPath = pathInput.value;
        if (!outputPath) {
          status.textContent = '请先选择输出路径';
          return;
        }
        const options = {
          crf: Number(dialog.querySelector('#movCrf').value) || 18,
          preset: dialog.querySelector('#movPreset').value,
          background: dialog.querySelector('#movBackground').value,
          naming: dialog.querySelector('#pngNaming').value,
        };
        state.settings.export.movCrf = options.crf;
        state.settings.export.movPreset = options.preset;
        state.settings.export.background = options.background;
        state.settings.export.pngNaming = options.naming;
        window.api.updateSettings({ export: { movCrf: options.crf, movPreset: options.preset, background: options.background, pngNaming: options.naming } }).catch(() => {});
        const payload = {
          sequenceId: state.sequence.id,
          holds: state.holds,
          fps: state.fps,
          format,
          rangeMode: getRange(),
          loop: state.loop,
          selection: [...state.selection],
          outputPath,
          options,
        };
        const result = await window.api.startExport(payload);
        if (result.error) {
          status.textContent = result.error;
          return;
        }
        state.export.jobId = result.jobId;
        state.export.active = true;
        state.export.paths[format] = outputPath;
        start.disabled = true;
        start.textContent = '导出中…';
        cancel.hidden = false;
        open.hidden = true;
        updateExportProgress(0, '准备导出 ' + result.total + ' 帧…');
      });

      updateFormat();
    },
  });
}

function updateExportProgress(percent, text) {
  const bar = $('#exportProgressBar');
  if (bar) bar.style.width = Math.max(0, Math.min(100, percent)) + '%';
  const status = $('#exportStatus');
  if (status && text != null) status.textContent = text;
}

/* ------------------------------------------------------------------ */
/* settings                                                            */
/* ------------------------------------------------------------------ */

function openSettings(tab) {
  const settings = state.settings;
  const maya = settings.maya;
  const perf = settings.performance;
  const exp = settings.export;
  const mayaDir = (state.appInfo && state.appInfo.mayaDir) || 'D:\\dsh-bin\\playbacktool\\maya';
  const command = `import sys\nsys.path.append(r"${mayaDir}")\nimport playbacktool_bridge\nplaybacktool_bridge.start(${Number(maya.port) || 17890})`;
  const body = `
    <div class="settings-layout">
      <nav class="settings-nav">
        <button data-settings-tab="load" class="active">加载</button>
        <button data-settings-tab="sheet">律表</button>
        <button data-settings-tab="edit">剪辑</button>
        <button data-settings-tab="export">导出</button>
        <button data-settings-tab="maya">Maya 同步</button>
        <button data-settings-tab="perf">性能</button>
        <button data-settings-tab="keys">快捷键</button>
        <button data-settings-tab="project">工程 / 关于</button>
      </nav>
      <div class="settings-content">
        <section class="settings-section active" data-settings-panel="load">
          <h2>加载</h2><p class="section-desc">控制导入时的默认值。所有选项都会影响下一次导入。</p>
          <div class="settings-row"><div class="setting-label">默认一拍几<small>导入弹窗的初始持续帧数，会记住上次确认值。</small></div><div class="setting-control"><input class="text-input" id="setDefaultHold" type="number" min="1" max="999" value="${Number(settings.import.defaultHold) || 2}" style="width:100px"></div></div>
          <div class="settings-row"><div class="setting-label">默认帧率<small>默认 24；支持 23.976 / 29.97 分数帧率。</small></div><div class="setting-control"><select class="select" id="setDefaultFps">${['24', '25', '30', '23.976', '29.97', '60'].map((v) => `<option value="${v}"${v === settings.import.fps ? ' selected' : ''}>${v}</option>`).join('')}</select></div></div>
          <div class="settings-row disabled"><div class="setting-label">递归扫描子文件夹<small>P1 暂未支持；P0 只扫描所选文件夹的顶层。</small></div><div class="setting-control"><input type="checkbox" disabled></div></div>
          <div class="settings-row"><div class="setting-label">支持格式<small>PNG / JPG / JPEG / TGA / TIF / TIFF；TGA/TIF 会先生成代理帧。</small></div><div class="setting-control"><div class="note">当前固定支持上述格式，避免误读缓存文件。</div></div></div>
          <div class="settings-row disabled"><div class="setting-label">PSD 合成图 / 分层<span class="tag-p2">P2</span><small>暂未支持。P2 计划优先用 Photoshop 自动化导出合成图/图层；未装 Photoshop 时只考虑简单 RGB PSD 的实验支持。</small></div><div class="setting-control"><select class="select" disabled><option>暂未支持</option></select></div></div>
          <div class="settings-row disabled"><div class="setting-label">CLIP 分层<span class="tag-p2">P2</span><small>暂未支持。CLIP 无公开格式，请在 Clip Studio Paint 中导出 PNG 序列后拖入。</small></div><div class="setting-control"><select class="select" disabled><option>暂未支持</option></select></div></div>
        </section>

        <section class="settings-section" data-settings-panel="sheet">
          <h2>律表</h2><p class="section-desc">P0 以手动律表为主；自动识别属于 P1。</p>
          <div class="settings-row disabled"><div class="setting-label">律表模板<small>P1 暂未支持；先按手动表格处理。</small></div><div class="setting-control"><select class="select" disabled><option>通用手写表</option></select></div></div>
          <div class="settings-row disabled"><div class="setting-label">手写体 OCR<small>P1 暂未支持；识别结果必须可逐格修正，不能作为唯一入口。</small></div><div class="setting-control"><input class="text-input" disabled placeholder="暂未支持"></div></div>
          <div class="settings-row"><div class="setting-label">当前实现<small>导入后右侧“律表”可逐张修改持续帧数，修改后后续图片顺延。</small></div><div class="setting-control"><div class="note">缺帧会以红行显示；导出时缺帧按黑帧。</div></div></div>
        </section>

        <section class="settings-section" data-settings-panel="edit">
          <h2>剪辑</h2><p class="section-desc">P0 单轨，非破坏性多轨剪辑属于 P1。</p>
          <div class="settings-row disabled"><div class="setting-label">多轨 / 前后层<small>P1 暂未支持；P0 单轨序列。</small></div><div class="setting-control"><input type="checkbox" disabled></div></div>
          <div class="settings-row disabled"><div class="setting-label">Ripple 范围<small>P1 暂未支持；P0 修改持续帧数时只顺延当前轨。</small></div><div class="setting-control"><select class="select" disabled><option>仅当前轨</option></select></div></div>
          <div class="settings-row disabled"><div class="setting-label">标记 / 备注 / 画笔<small>P1 暂未支持。</small></div><div class="setting-control"><input class="text-input" disabled placeholder="暂未支持"></div></div>
        </section>

        <section class="settings-section" data-settings-panel="export">
          <h2>导出</h2><p class="section-desc">P0 支持 H.264 MOV 与 PNG 序列；ProRes 属于 P2。</p>
          <div class="settings-row"><div class="setting-label">MOV 质量 CRF<small>0–51，默认 18；越小越清晰、文件越大。</small></div><div class="setting-control"><input class="text-input" id="setCrf" type="number" min="0" max="51" value="${Number(exp.movCrf) || 18}" style="width:90px"></div></div>
          <div class="settings-row"><div class="setting-label">MOV 编码预设<small>medium 平衡速度与体积；4K 可选 faster。</small></div><div class="setting-control"><select class="select" id="setPreset">${['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium', 'slow', 'slower', 'veryslow'].map((p) => `<option value="${p}"${p === exp.movPreset ? ' selected' : ''}>${p}</option>`).join('')}</select></div></div>
          <div class="settings-row"><div class="setting-label">H.264 背景色<small>H.264 无 alpha；透明区域合成到此颜色。默认黑底。</small></div><div class="setting-control"><input type="color" id="setBackground" value="${esc(exp.background || '#000000')}" style="width:52px;height:30px;border:1px solid var(--line);border-radius:5px;background:var(--bg-2)"></div></div>
          <div class="settings-row"><div class="setting-label">PNG 默认命名<small>按时间线帧号，或保留原图名（hold&gt;1 时追加帧号）。</small></div><div class="setting-control"><select class="select" id="setPngNaming"><option value="numbered"${exp.pngNaming !== 'original' ? ' selected' : ''}>按时间线帧号</option><option value="original"${exp.pngNaming === 'original' ? ' selected' : ''}>保留原图名</option></select></div></div>
          <div class="settings-row disabled"><div class="setting-label">ProRes<small>P2 暂未支持；Windows 上需先验证 Maya 2018 的解码能力。</small></div><div class="setting-control"><select class="select" disabled><option>暂未支持</option></select></div></div>
        </section>

        <section class="settings-section" data-settings-panel="maya">
          <h2>Maya 同步</h2><p class="section-desc">P0 只做播放器 → Maya 当前帧单向同步；不改 Maya 播放范围。</p>
          <div class="settings-row"><div class="setting-label">启用 Maya 同步<small>关闭后播放器完全独立；Maya 未开时不会弹错。</small></div><div class="setting-control"><label class="check-row"><input type="checkbox" id="setMayaEnabled"${maya.enabled ? ' checked' : ''}><span>启用</span></label></div></div>
          <div class="settings-row"><div class="setting-label">主机 / 端口<small>默认 127.0.0.1:17890；必须与 Maya 端启动命令一致。</small></div><div class="setting-control"><div class="form-row"><input class="text-input" id="setMayaHost" value="${esc(maya.host || '127.0.0.1')}" style="width:150px"><input class="text-input" id="setMayaPort" type="number" min="1" max="65535" value="${Number(maya.port) || 17890}" style="width:100px"></div></div></div>
          <div class="settings-row"><div class="setting-label">帧号偏移<small>发送值 = 播放器帧号 + 偏移；默认 0，播放器第 1 帧对应 Maya 第 1 帧。</small></div><div class="setting-control"><input class="text-input" id="setMayaOffset" type="number" value="${Number(maya.offset) || 0}" style="width:100px"></div></div>
          <div class="settings-row"><div class="setting-label">自动重连<small>Maya 重启或端口短暂断开后自动重试；不会阻塞播放。</small></div><div class="setting-control"><label class="check-row"><input type="checkbox" id="setMayaReconnect"${maya.autoReconnect !== false ? ' checked' : ''}><span>启用</span></label></div></div>
          <div class="settings-row"><div class="setting-label">Maya 端启动命令<small>每次打开 Maya 后，在 Python 脚本编辑器运行一次。</small></div><div class="setting-control"><div class="maya-command" id="mayaCommand">${esc(command)}</div><div class="form-row" style="margin-top:8px"><button class="btn" id="btnCopyMaya">复制命令</button><button class="btn" id="btnTestMaya">保存并测试连接</button></div><p class="form-hint">Maya 2018 用 Python 2.7；2022+ 用 Python 3。commandPort 仅建议在本机使用，用完可在 Maya 中执行 playbacktool_bridge.stop() 关闭。</p></div></div>
          <div class="settings-row disabled"><div class="setting-label">双向同步 / 播放状态<small>P2 暂未支持；需要防循环触发设计。</small></div><div class="setting-control"><input type="checkbox" disabled></div></div>
          <div class="settings-row"><div class="setting-label">当前状态<small>来自 commandPort 连接状态。</small></div><div class="setting-control"><span class="badge ${state.maya.state || 'disconnected'}" id="settingsMayaBadge"><i class="dot"></i><span>${esc(state.maya.message || 'Maya 未连接')}</span></span></div></div>
        </section>

        <section class="settings-section" data-settings-panel="perf">
          <h2>性能</h2><p class="section-desc">大文件不整段预加载；内存/磁盘缓存有上限。</p>
          <div class="settings-row"><div class="setting-label">内存缓存上限<small>解码后的图像位图上限，默认 512 MB；超出后按 LRU 释放。</small></div><div class="setting-control"><div class="form-row"><input class="text-input" id="setMemCache" type="number" min="64" max="8192" value="${Number(perf.memoryCacheMB) || 512}" style="width:110px"><span class="muted small">MB</span></div></div></div>
          <div class="settings-row"><div class="setting-label">磁盘缓存上限<small>缩略图/代理/临时帧缓存，默认 4096 MB；启动时清理最旧目录。</small></div><div class="setting-control"><div class="form-row"><input class="text-input" id="setDiskCache" type="number" min="256" max="65536" value="${Number(perf.diskCacheMB) || 4096}" style="width:110px"><span class="muted small">MB</span></div></div></div>
          <div class="settings-row"><div class="setting-label">代理模式<small>自动：仅 TGA/TIF 或超过长边阈值的图片生成代理；全部：所有图片；关闭：只用原图。</small></div><div class="setting-control"><select class="select" id="setProxyMode"><option value="auto"${perf.proxyMode === 'auto' ? ' selected' : ''}>自动（推荐）</option><option value="all"${perf.proxyMode === 'all' ? ' selected' : ''}>全部</option><option value="off"${perf.proxyMode === 'off' ? ' selected' : ''}>关闭</option></select></div></div>
          <div class="settings-row"><div class="setting-label">代理长边<small>默认 1920；4K 序列播放时使用缩小后的 WebP 代理。</small></div><div class="setting-control"><div class="form-row"><input class="text-input" id="setProxyEdge" type="number" min="320" max="4096" step="2" value="${Number(perf.proxyMaxEdge) || 1920}" style="width:110px"><span class="muted small">px</span></div></div></div>
          <div class="settings-row"><div class="setting-label">预取范围<small>当前帧前后预取的帧数，默认 12；越大越流畅、内存越高。</small></div><div class="setting-control"><input class="text-input" id="setPrefetch" type="number" min="0" max="120" value="${Number(settings.playback.prefetchFrames) || 12}" style="width:100px"></div></div>
          <div class="settings-row"><div class="setting-label">缺帧显示<small>P0 固定“显示前帧并叠字”；黑屏留作 P1 选项。</small></div><div class="setting-control"><select class="select" id="setMissingMode"><option value="previous"${settings.playback.missingMode !== 'black' ? ' selected' : ''}>显示前帧 + 缺帧提示</option><option value="black" disabled>黑屏（P1）</option></select></div></div>
        </section>

        <section class="settings-section" data-settings-panel="keys">
          <h2>快捷键</h2><p class="section-desc">P0 固定快捷键；自定义和 Maya 冲突策略属于 P2。</p>
          <div class="settings-row"><div class="setting-label">播放 / 暂停</div><div class="setting-control"><span class="kbd">空格</span></div></div>
          <div class="settings-row"><div class="setting-label">逐帧</div><div class="setting-control"><span class="kbd">←</span> <span class="kbd">→</span></div></div>
          <div class="settings-row"><div class="setting-label">逐图</div><div class="setting-control"><span class="kbd">Shift</span> + <span class="kbd">←</span> / <span class="kbd">→</span></div></div>
          <div class="settings-row"><div class="setting-label">循环入点 / 出点</div><div class="setting-control"><span class="kbd">I</span> / <span class="kbd">O</span></div></div>
          <div class="settings-row disabled"><div class="setting-label">自定义快捷键<small>P2 暂未支持；全局快捷键会优先让给 Maya，避免抢焦点。</small></div><div class="setting-control"><button class="btn" disabled>暂未支持</button></div></div>
        </section>

        <section class="settings-section" data-settings-panel="project">
          <h2>工程 / 关于</h2><p class="section-desc">P0 只保存设置，不保存序列/剪辑工程；工程文件与自动保存属于 P1。</p>
          <div class="settings-row disabled"><div class="setting-label">工程文件 / 自动保存<small>P1 暂未支持；关闭播放器后当前序列不会恢复。</small></div><div class="setting-control"><input type="checkbox" disabled></div></div>
          <div class="settings-row"><div class="setting-label">缓存目录<small>缩略图、代理帧和导出临时文件；可手动清理。</small></div><div class="setting-control"><div class="form-row"><input class="text-input" readonly value="${esc((state.appInfo && state.appInfo.cache) || '加载中…')}"><button class="btn" id="btnOpenCache">打开</button></div></div></div>
          <div class="settings-row"><div class="setting-label">FFmpeg<small>内置版本；H.264 / PNG / WebP 编码器在启动时检查。</small></div><div class="setting-control"><div class="note" id="ffmpegInfo">读取中…</div></div></div>
          <div class="settings-row"><div class="setting-label">版本<small>P0 兼容模式；免安装包由 pack-1-2-Player.ps1 生成。</small></div><div class="setting-control"><div class="note" id="versionInfo">1-2-Player 0.1.0</div></div></div>
        </section>
      </div>
    </div>
  `;
  const m = openModal({
    title: '设置',
    body,
    wide: true,
    footer: '<div class="footer-left">设置会立即保存到本机；P1/P2 项暂不可用。</div><button class="btn" data-close>关闭</button><button class="btn btn-primary" id="btnSaveSettings">保存设置</button>',
    onMount: ({ close }) => {
      const navs = Array.from(m.modal.querySelectorAll('[data-settings-tab]'));
      const panels = Array.from(m.modal.querySelectorAll('[data-settings-panel]'));
      const show = (name) => {
        navs.forEach((n) => n.classList.toggle('active', n.dataset.settingsTab === name));
        panels.forEach((p) => p.classList.toggle('active', p.dataset.settingsPanel === name));
      };
      navs.forEach((n) => n.addEventListener('click', () => show(n.dataset.settingsTab)));
      show(tab || 'load');

      m.modal.querySelector('[data-close]').addEventListener('click', close);
      m.modal.querySelector('#btnCopyMaya').addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(m.modal.querySelector('#mayaCommand').textContent);
          showToast('Maya 启动命令已复制', 'ok');
        } catch {
          showToast('复制失败，请手动选择文本复制', 'error');
        }
      });
      m.modal.querySelector('#btnOpenCache').addEventListener('click', () => {
        if (state.appInfo && state.appInfo.cache) window.api.openPath(state.appInfo.cache);
      });
      m.modal.querySelector('#btnTestMaya').addEventListener('click', async () => {
        await saveSettings(m.modal, close, true);
      });
      m.modal.querySelector('#btnSaveSettings').addEventListener('click', async () => {
        await saveSettings(m.modal, close, false);
      });
      window.api.getAppInfo().then((info) => {
        state.appInfo = info;
        const ff = m.modal.querySelector('#ffmpegInfo');
        if (ff) {
          ff.textContent = (info.ffmpegVersion || '未找到 FFmpeg') + (info.capabilities ? ` · libx264:${info.capabilities.libx264 ? '有' : '无'} · libwebp:${info.capabilities.libwebp ? '有' : '无'}` : '');
        }
        const vi = m.modal.querySelector('#versionInfo');
        if (vi) vi.textContent = `1-2-Player ${info.version || '0.1.0'} · Electron ${info.electron || ''} · Chromium ${info.chrome || ''}`;
        const cacheInput = m.modal.querySelector('#btnOpenCache')?.previousElementSibling;
        if (cacheInput && info.cache) cacheInput.value = info.cache;
        const cmd = m.modal.querySelector('#mayaCommand');
        if (cmd) {
          const port = Number(m.modal.querySelector('#setMayaPort').value) || 17890;
          cmd.textContent = `import sys\nsys.path.append(r"${info.mayaDir || mayaDir}")\nimport playbacktool_bridge\nplaybacktool_bridge.start(${port})`;
        }
      }).catch(() => {});
      updateSettingsStatusBadge(m.modal);
    },
  });

  function updateSettingsStatusBadge(dialog) {
    const badge = dialog.querySelector('#settingsMayaBadge');
    if (!badge) return;
    badge.className = 'badge ' + (state.maya.state || 'disconnected');
    const span = badge.querySelector('span') || badge;
    span.textContent = state.maya.message || 'Maya 未连接';
  }

  async function saveSettings(dialog, close, testMaya) {
    const next = JSON.parse(JSON.stringify(state.settings));
    next.import = next.import || {};
    next.import.defaultHold = Math.max(1, Math.min(999, parseInt(dialog.querySelector('#setDefaultHold').value, 10) || 2));
    next.import.fps = dialog.querySelector('#setDefaultFps').value || '24';
    next.export = next.export || {};
    next.export.movCrf = Math.max(0, Math.min(51, parseInt(dialog.querySelector('#setCrf').value, 10) || 18));
    next.export.movPreset = dialog.querySelector('#setPreset').value || 'medium';
    next.export.background = dialog.querySelector('#setBackground').value || '#000000';
    next.export.pngNaming = dialog.querySelector('#setPngNaming').value || 'numbered';
    next.performance = next.performance || {};
    next.performance.memoryCacheMB = Math.max(64, parseInt(dialog.querySelector('#setMemCache').value, 10) || 512);
    next.performance.diskCacheMB = Math.max(256, parseInt(dialog.querySelector('#setDiskCache').value, 10) || 4096);
    next.performance.proxyMode = dialog.querySelector('#setProxyMode').value || 'auto';
    next.performance.proxyMaxEdge = Math.max(320, parseInt(dialog.querySelector('#setProxyEdge').value, 10) || 1920);
    next.playback = next.playback || {};
    next.playback.prefetchFrames = Math.max(0, parseInt(dialog.querySelector('#setPrefetch').value, 10) || 12);
    next.playback.missingMode = dialog.querySelector('#setMissingMode').value || 'previous';
    next.maya = next.maya || {};
    next.maya.enabled = dialog.querySelector('#setMayaEnabled').checked;
    next.maya.host = dialog.querySelector('#setMayaHost').value.trim() || '127.0.0.1';
    next.maya.port = Math.max(1, Math.min(65535, parseInt(dialog.querySelector('#setMayaPort').value, 10) || 17890));
    next.maya.offset = parseInt(dialog.querySelector('#setMayaOffset').value, 10) || 0;
    next.maya.autoReconnect = dialog.querySelector('#setMayaReconnect').checked;
    try {
      const saved = await window.api.updateSettings(next);
      state.settings = saved;
      if (!state.sequence) {
        state.fps = saved.import.fps || state.fps;
        state.fpsInfo = M.parseFps(state.fps);
      }
      setFpsOptions();
      state.settings.playback.prefetchFrames = Number(state.settings.playback.prefetchFrames) || 12;
      showToast(testMaya ? '设置已保存，正在测试 Maya 连接…' : '设置已保存', 'ok');
      if (testMaya) {
        await window.api.reconnectMaya();
        setTimeout(async () => {
          const status = await window.api.getMayaStatus();
          state.maya = status || state.maya;
          updateMayaBadge();
          updateSettingsStatusBadge(dialog);
          renderInfo();
          showToast(state.maya.state === 'connected' ? 'Maya 已连接' : 'Maya 未连接：请检查 commandPort 和启动命令', state.maya.state === 'connected' ? 'ok' : 'error');
        }, 700);
      } else {
        close();
      }
    } catch (err) {
      showToast(err.message || '保存设置失败', 'error');
    }
  }
}

async function refreshMaya() {
  try {
    const status = await window.api.getMayaStatus();
    if (status) state.maya = status;
  } catch {}
  updateMayaBadge();
}

/* ------------------------------------------------------------------ */
/* startup                                                             */
/* ------------------------------------------------------------------ */

const readyPromise = init().catch((err) => {
  console.error(err);
  const root = document.getElementById('app');
  if (root) {
    const box = document.createElement('div');
    box.style.cssText = 'padding:24px;color:#e06c75;white-space:pre-wrap;font:13px monospace';
    box.textContent = '启动失败：\n' + (err && err.stack ? err.stack : err);
    root.appendChild(box);
  }
});

// 仅用于本地开发/截图的测试入口；正常使用不会触发。
window.__ptOpenImportFor = async (dir) => {
  await readyPromise;
  const scan = await window.api.scanPaths([dir]);
  if (scan && scan.files.length) openImportDialog(scan);
  return scan;
};

window.__ptTest = {
  get state() { return state; },
  seek,
  rebuildTimeline,
  openExportDialog,
  openSettings,
  perf() {
    return {
      playing: state.playing,
      frame: state.currentFrame,
      total: state.timeline ? state.timeline.totalFrames : 0,
      proxy: state.proxy,
      cache: imageCache.stats(),
      status: viewerStatus,
    };
  },
};

window.__ptLoadDemo = async (sequence) => {
  await readyPromise;
  state.sequence = sequence;
  state.holds = {};
  state.selection = new Set();
  state.lastSelectedAssetId = null;
  state.loop = null;
  state.loopEnabled = false;
  state.currentFrame = 0;
  state.playing = false;
  state.pendingPlay = false;
  state.fps = sequence.fps;
  state.fpsInfo = M.parseFps(sequence.fps);
  state.proxy = { active: true, done: 0, total: sequence.assets.length * 2 };
  const bulk = $('#bulkHold');
  if (bulk) bulk.value = String(sequence.defaultHold || 3);
  rebuildTimeline({ resetFrame: true });
  setFpsOptions();
  updateEmptyState();
  renderAll();
};
