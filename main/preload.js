'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

const EVENT_CHANNELS = new Set([
  'proxy:progress',
  'proxy:updates',
  'proxy:done',
  'proxy:error',
  'proxy:cancelled',
  'export:progress',
  'export:done',
  'export:error',
  'export:cancelled',
  'maya:status',
  'maya:bridge',
  'p1:maya-frame',
  'video:derivative',
  'p1:crop-payload', 'p1:montage-payload', 'p1:montage-apply',
  'p1:open-psd',
  'p1:crop-apply',
]);

function invoke(channel, payload) {
  return ipcRenderer.invoke(channel, payload);
}

contextBridge.exposeInMainWorld('api', {
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
  getPathForFile(file) {
    return webUtils.getPathForFile(file);
  },
  pickFolder: () => invoke('dialog:pickFolder'),
  pickImages: () => invoke('dialog:pickImages'),
  scanPaths: (paths) => invoke('scan:paths', paths),
  analyze: (sessionId, rule) => invoke('scan:analyze', { sessionId, rule }),
  commitImport: (payload) => invoke('import:commit', payload),
  cancelProxy: (sequenceId) => invoke('proxy:cancel', sequenceId),
  chooseMovPath: (defaultName) => invoke('export:chooseMov', defaultName),
  defaultMovPath: (defaultName) => invoke('export:defaultMovPath', defaultName),
  defaultPngDir: () => invoke('export:defaultPngDir'),
  writableExportDir: () => invoke('export:writableDir'),
  getRecentLog: () => invoke('logs:getRecent'),
  openLog: () => invoke('logs:open'),
  setZoom: (factor) => invoke('ui:setZoom', factor),
  chooseDir: () => invoke('export:chooseDir'),
  startExport: (payload) => invoke('export:start', payload),
  cancelExport: (jobId) => invoke('export:cancel', jobId),
  getSettings: () => invoke('settings:get'),
  updateSettings: (patch) => invoke('settings:update', patch),
  setMayaFrame: (frame) => invoke('maya:setFrame', frame),
  reconnectMaya: () => invoke('maya:reconnect'),
  getMayaStatus: () => invoke('maya:status'),
  getMayaBridgeStatus: () => invoke('maya:bridgeStatus'),
  disconnectMayaBridge: () => invoke('maya:disconnectBridge'),
  getAppInfo: () => invoke('app:info'),
  openPath: (target) => invoke('shell:openPath', target),
  showItemInFolder: (target) => invoke('shell:showItemInFolder', target),
  windowControl: (action) => invoke('window:control', action),
  p1: {
    pickImageFolder: () => invoke('p1:pickImageFolder'),
    pickImages: () => invoke('p1:pickImages'),
    pickVideo: () => invoke('p1:pickVideo'),
    pickSingleImage: () => invoke('p1:pickSingleImage'),
    pickAudio: () => invoke('p1:pickAudio'),
    scanImages: (paths) => invoke('p1:scanImages', paths),
    pickFbx: () => invoke('p1:pickFbx'),
    readFbx: (filePath) => invoke('p1:readFbx', filePath),
    pickPsd: () => invoke('p1:pickPsd'),
    readPsd: (filePath) => invoke('p1:readPsd', filePath),
    writePsdLayer: (dataUrl) => invoke('p1:writePsdLayer', dataUrl),
    pickExposureCsv: () => invoke('p1:pickExposureCsv'),
    analyzeImages: (sessionId, rule) => invoke('p1:analyzeImages', { sessionId, rule }),
    detectNaming: (sessionId, mode) => invoke('p1:detectNaming', { sessionId, mode }),
    saveMarkersCsv: (payload) => invoke('p1:saveMarkersCsv', payload),
  cacheStats: () => invoke('p1:cacheStats'),
  clearCache: (keys) => invoke('p1:clearCache', keys),
    commitImages: (payload) => invoke('p1:commitImages', payload),
    getImageSource: (sequenceId) => invoke('p1:getImageSource', sequenceId),
    importVideo: (filePath) => invoke('p1:importVideo', filePath),
    importSingleImage: (filePath) => invoke('p1:importSingleImage', filePath),
    importAudio: (payload) => invoke('p1:importAudio', payload),
    waveform: (filePath) => invoke('p1:waveform', filePath),
    separateAudio: (payload) => invoke('p1:separateAudio', payload),
    saveSession: (project) => invoke('p1:saveSession', project),
    loadSession: () => invoke('p1:loadSession'),
    clearSession: () => invoke('p1:clearSession'),
    beginExport: (payload) => invoke('p1:beginExport', payload),
    writeFrame: (jobId, index, buffer) => invoke('p1:writeFrame', { jobId, index, buffer }),
    finishExport: (jobId, count) => invoke('p1:finishExport', { jobId, count }),
    cancelExport: (jobId) => invoke('p1:cancelExport', jobId),
    openCropWindow: (payload) => invoke('p1:openCropWindow', payload),
    openMontageWindow: (payload) => invoke('p1:openMontageWindow', payload),
    cropPreview: (payload) => ipcRenderer.send('p1:crop-preview', payload),
    applyMontageWindow: (payload) => ipcRenderer.send('p1:montage-apply', payload),
    cancelMontageWindow: () => ipcRenderer.send('p1:montage-cancel'),
    applyCropWindow: (payload) => ipcRenderer.send('p1:crop-apply', payload),
    cancelCropWindow: () => ipcRenderer.send('p1:crop-cancel'),
  },
  on(channel, callback) {
    if (!EVENT_CHANNELS.has(channel)) throw new Error('unknown event channel');
    const listener = (_event, data) => callback(data);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
});
