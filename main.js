const { app, BrowserWindow, dialog, ipcMain, Menu, screen } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');

const SUPPORTED_EXTENSIONS = new Set(['.webp', '.webm', '.mp4', '.mov', '.gif', '.png']);

const BUILT_IN_ASSETS = [
  ['dd2aa46e-c01c-4db1-af79-dc3820287f58', '乖乖站着孙', 'pet-dd2aa46e.gif', 'gif'],
  ['hover', '悬停孙孙', 'hover.gif', 'gif'],
  ['sunsun-sitting', '坐姿孙孙', 'sunsun-sitting.gif', 'gif'],
  ['sunsun-love', '爱心孙孙', 'sunsun-love.gif', 'gif'],
  ['sunsun-task-done', '完成任务孙孙', 'sunsun-task-done.gif', 'gif'],
  ['sunsun-sleepy', '瞌睡孙孙', 'sunsun-sleepy.gif', 'gif'],
  ['sunsun-jump', '跳起来孙孙', 'sunsun-jump.gif', 'gif'],
  ['sunsun-offwork', '下班孙孙', 'sunsun-offwork.gif', 'gif']
];

const DEFAULT_ANIMATIONS = BUILT_IN_ASSETS.map(([, , fileName]) => fileName);
const DEFAULT_GIF_ACTIONS = [
  { fileName: 'pet-dd2aa46e.gif', name: '乖乖站着孙.gif', actionType: 'idle', trigger: 'idle', enabled: true, order: 0 },
  { fileName: 'hover.gif', name: '悬停孙孙', actionType: 'hover', trigger: 'hover', enabled: true, order: 1 },
  { fileName: 'sunsun-sitting.gif', name: '坐姿孙孙', actionType: 'idle', trigger: 'idle', enabled: true, order: 2 },
  { fileName: 'sunsun-love.gif', name: '爱心孙孙', actionType: 'click', trigger: 'click', enabled: true, order: 3 },
  { fileName: 'sunsun-task-done.gif', name: '完成任务孙孙', actionType: 'work', trigger: 'work', enabled: true, order: 4 },
  { fileName: 'sunsun-sleepy.gif', name: '瞌睡孙孙', actionType: 'sleep', trigger: 'sleep', enabled: true, order: 5 },
  { fileName: 'sunsun-jump.gif', name: '跳起来孙孙', actionType: 'click', trigger: 'click', enabled: true, order: 6 },
  { fileName: 'sunsun-offwork.gif', name: '下班孙孙', actionType: 'offwork', trigger: 'offwork', enabled: true, order: 7 }
];
const PET_SIZE_MIN = 120;
const PET_SIZE_MAX = 520;
const PET_STAGE_OFFSET_X = 0;
const PET_STAGE_OFFSET_Y = 0;
const PET_WINDOW_LAYOUT_VERSION = 4;
const PET_TRANSPARENT_WINDOW_MIN_SIZE = 280;
const PET_TRANSPARENT_WINDOW_PADDING = 120;
const FLOATING_GAP = 10;
const FLOATING_EDGE_PADDING = 8;
const FLOATING_PLACEMENT_PRIORITY = ['top', 'bottom', 'right', 'left'];
const DEFAULT_PET_VISUAL_OFFSET_Y = -10;
const DEFAULT_GIF_SAFE_MARGIN = 16;
const DEFAULT_BUBBLE_CONFIG = {
  minWidth: 120,
  maxWidth: 280,
  minHeight: 48,
  paddingX: 16,
  paddingY: 12,
  lineHeight: 22,
  maxHeight: 180
};

let petWindow;
let panelWindow;
let gifPreviewWindow;
let floatingWindow;
let floatingReadyPromise = null;
let floatingState = { visible: false, kind: null, payload: null };
let floatingBubbleTimer = null;
let currentStageOffset = { x: PET_STAGE_OFFSET_X, y: PET_STAGE_OFFSET_Y };
let currentPetBodySize = { width: PET_SIZE_MIN + DEFAULT_GIF_SAFE_MARGIN * 2, height: PET_SIZE_MIN + DEFAULT_GIF_SAFE_MARGIN * 2 };
let windowsMouseMonitorTimer = null;
let windowsRendererWantsInteraction = false;
let windowsInteractionLocked = false;
let windowsLastHitState = null;
const mouseIgnoreState = new WeakMap();

function logInteractionDebug(name, payload = {}) {
  const line = {
    tag: 'Lunar Desktop Pet 交互调试',
    platform: process.platform,
    name,
    ...payload
  };
  console.log('[Lunar Desktop Pet][interaction]', JSON.stringify(line));
  try {
    const paths = appPaths();
    ensureDir(paths.baseDir);
    fs.appendFileSync(path.join(paths.baseDir, 'interaction-debug.log'), `${new Date().toISOString()} ${JSON.stringify(line)}\n`);
  } catch {
    // 调试日志失败不影响交互。
  }
}

function browserWindowConfigSummary(options) {
  return {
    transparent: options.transparent === true,
    frame: options.frame !== false,
    focusable: options.focusable !== false,
    alwaysOnTop: options.alwaysOnTop === true,
    skipTaskbar: options.skipTaskbar === true
  };
}

function logBrowserWindowConfig(name, options) {
  logInteractionDebug('BrowserWindow 配置', {
    window: name,
    config: browserWindowConfigSummary(options)
  });
}

function keepWindowAlwaysOnTop(win) {
  if (!win || win.isDestroyed()) return;
  try {
    // macOS 可用 screen-saver 层级；Windows 用 floating 更稳，避免平台层级差异导致异常。
    win.setAlwaysOnTop(true, process.platform === 'darwin' ? 'screen-saver' : 'floating');
  } catch {
    try {
      win.setAlwaysOnTop(true);
    } catch {
      // 置顶失败不影响程序启动。
    }
  }
}

function setVisibleOnAllWorkspacesSafe(win) {
  if (!win || win.isDestroyed() || typeof win.setVisibleOnAllWorkspaces !== 'function') return;
  try {
    if (process.platform === 'darwin') {
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    } else {
      win.setVisibleOnAllWorkspaces(true);
    }
  } catch {
    // Windows 没有 macOS 的多工作区语义，失败时忽略。
  }
}

function setMouseEventsThrough(win, ignore, reason = 'unknown') {
  if (!win || win.isDestroyed()) return;
  const windowName = win === petWindow ? 'petWindow' : win === floatingWindow ? 'floatingWindow' : 'BrowserWindow';
  const nextIgnore = ignore === true;
  try {
    if (process.platform === 'darwin') {
      win.setIgnoreMouseEvents(nextIgnore, { forward: true });
    } else {
      win.setIgnoreMouseEvents(nextIgnore);
    }
  } catch {
    try {
      win.setIgnoreMouseEvents(nextIgnore);
    } catch {
      // 鼠标穿透失败不影响程序启动。
    }
  }
  const previous = mouseIgnoreState.get(win);
  mouseIgnoreState.set(win, nextIgnore);
  if (previous !== nextIgnore || reason.includes('debug')) {
    logInteractionDebug('setIgnoreMouseEvents 最终状态', {
      window: windowName,
      reason,
      ignore: nextIgnore,
      rendererWantsInteraction: windowsRendererWantsInteraction,
      interactionLocked: windowsInteractionLocked
    });
  }
}

function pointInRect(point, rect, padding = 0) {
  return point.x >= rect.x - padding
    && point.x <= rect.x + rect.width + padding
    && point.y >= rect.y - padding
    && point.y <= rect.y + rect.height + padding;
}

function updateWindowsPetMouseEvents(reason = 'poll') {
  if (process.platform !== 'win32' || !petWindow || petWindow.isDestroyed()) return;
  const cursor = screen.getCursorScreenPoint();
  const petRect = currentPetBodyBounds();
  const insidePet = pointInRect(cursor, petRect, 2);
  if (!insidePet && !windowsInteractionLocked) {
    windowsRendererWantsInteraction = false;
  }
  const shouldInteract = windowsInteractionLocked || windowsRendererWantsInteraction || insidePet;
  const nextIgnore = !shouldInteract;
  const stateKey = JSON.stringify({
    insidePet,
    nextIgnore,
    rendererWantsInteraction: windowsRendererWantsInteraction,
    interactionLocked: windowsInteractionLocked
  });
  setMouseEventsThrough(petWindow, nextIgnore, `windows-hit-test:${reason}`);
  if (windowsLastHitState !== stateKey || reason !== 'poll') {
    windowsLastHitState = stateKey;
    logInteractionDebug('Windows 命中测试区域', {
      reason,
      cursor,
      petRect,
      insidePet,
      rendererWantsInteraction: windowsRendererWantsInteraction,
      interactionLocked: windowsInteractionLocked,
      setIgnoreMouseEvents: nextIgnore
    });
  }
}

function startWindowsMouseInteractionMonitor() {
  if (process.platform !== 'win32' || windowsMouseMonitorTimer) return;
  windowsMouseMonitorTimer = setInterval(() => {
    updateWindowsPetMouseEvents('poll');
  }, 60);
  if (typeof windowsMouseMonitorTimer.unref === 'function') windowsMouseMonitorTimer.unref();
  logInteractionDebug('Windows 鼠标命中检测已启动', { intervalMs: 60 });
}

function quitApp() {
  app.exit(0);
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function appPaths() {
  const baseDir = path.join(app.getPath('userData'), 'desktop-pet');
  return {
    baseDir,
    assetsDir: path.join(baseDir, 'assets'),
    authorReleaseConfigPath: path.join(baseDir, 'release-config.json'),
    authorReleaseAssetsDir: path.join(baseDir, 'release-assets'),
    configPath: path.join(baseDir, 'config.json'),
    releaseConfigPath: path.join(__dirname, 'release-config.json'),
    bundledAssetsDir: path.join(__dirname, 'assets')
  };
}

function readJson(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
}

function getAppMetadata() {
  const packageInfo = readJson(path.join(__dirname, 'package.json'), {});
  const metadata = readJson(path.join(__dirname, 'app-metadata.json'), {});
  const appName = metadata.appName || metadata.displayName || packageInfo.appName || packageInfo.productName || 'Lunar Desktop Pet';
  const author = metadata.author || packageInfo.author || 'gapublaa';
  return {
    appName,
    displayName: metadata.displayName || appName,
    author,
    companyName: metadata.companyName || author,
    description: metadata.description || packageInfo.description || 'A transparent always-on-top desktop pet application.',
    copyright: metadata.copyright || packageInfo.copyright || `© 2026 ${author}. All rights reserved.`,
    license: metadata.license || packageInfo.license || 'All rights reserved.',
    appId: metadata.appId || packageInfo?.build?.appId || 'com.lunar.desktop-pet',
    version: packageInfo.version || app.getVersion()
  };
}

function configureAppMetadata() {
  const metadata = getAppMetadata();
  try {
    app.setName(metadata.appName);
  } catch {
    // 设置应用名称失败不影响启动。
  }
  try {
    if (process.platform === 'win32') app.setAppUserModelId(metadata.appId);
  } catch {
    // Windows AppUserModelId 失败不影响启动。
  }
  try {
    if (typeof app.setAboutPanelOptions === 'function') {
      app.setAboutPanelOptions({
        applicationName: metadata.appName,
        applicationVersion: metadata.version,
        version: metadata.version,
        copyright: metadata.copyright,
        credits: `Author: ${metadata.author}\n${metadata.description}\nLicense: Personal Use Only\n${metadata.license}\nCommercial use is prohibited without prior written permission.`
      });
    }
  } catch {
    // 关于面板设置失败不影响启动。
  }
  return metadata;
}

function assetFileName(asset) {
  return asset?.fileName || (asset?.filePath ? path.basename(asset.filePath) : '');
}

function rebaseAssetToDir(asset, assetsDir) {
  const fileName = assetFileName(asset);
  return {
    ...asset,
    fileName,
    filePath: fileName ? path.join(assetsDir, fileName) : asset?.filePath
  };
}

function readBundledReleaseConfig() {
  const paths = appPaths();
  const config = readJson(paths.releaseConfigPath, null);
  if (!config || typeof config !== 'object') return null;
  return {
    ...config,
    mode: config.mode === 'author' ? 'author' : 'release',
    assets: Array.isArray(config.assets)
      ? config.assets.map((asset) => rebaseAssetToDir(asset, paths.assetsDir))
      : config.assets
  };
}

function initialConfigSeed(assetsDir) {
  return readBundledReleaseConfig() || createDefaultConfig(assetsDir);
}

function bundledAssetFileNames(releaseConfig = null) {
  const fileNames = new Set(BUILT_IN_ASSETS.map(([, , fileName]) => fileName));
  for (const asset of releaseConfig?.assets || []) {
    const fileName = assetFileName(asset);
    if (fileName) fileNames.add(fileName);
  }
  for (const fileName of releaseConfig?.animations || []) {
    if (fileName) fileNames.add(String(fileName));
  }
  for (const action of releaseConfig?.gifActions || []) {
    if (action?.fileName) fileNames.add(String(action.fileName));
  }
  return [...fileNames];
}

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

function createBuiltInAssets(assetsDir) {
  return BUILT_IN_ASSETS.map(([id, name, fileName, type]) => ({
    id,
    name,
    type,
    fileName,
    filePath: path.join(assetsDir, fileName),
    builtIn: true
  }));
}

function normalizeBubbleConfig(input = {}) {
  const source = input && typeof input === 'object' ? input : {};
  const minWidth = clampNumber(source.minWidth, 60, 500, DEFAULT_BUBBLE_CONFIG.minWidth);
  const maxWidth = clampNumber(source.maxWidth, minWidth, 700, DEFAULT_BUBBLE_CONFIG.maxWidth);
  const minHeight = clampNumber(source.minHeight, 28, 260, DEFAULT_BUBBLE_CONFIG.minHeight);
  const maxHeight = clampNumber(source.maxHeight, minHeight, 500, DEFAULT_BUBBLE_CONFIG.maxHeight);
  return {
    minWidth,
    maxWidth,
    minHeight,
    paddingX: clampNumber(source.paddingX, 4, 48, DEFAULT_BUBBLE_CONFIG.paddingX),
    paddingY: clampNumber(source.paddingY, 4, 36, DEFAULT_BUBBLE_CONFIG.paddingY),
    lineHeight: clampNumber(source.lineHeight, 14, 40, DEFAULT_BUBBLE_CONFIG.lineHeight),
    maxHeight
  };
}

function inferActionType(asset) {
  const text = `${asset?.id || ''} ${asset?.fileName || ''} ${asset?.name || ''}`.toLowerCase();
  if (text.includes('hover')) return 'hover';
  if (text.includes('sitting') || text.includes('idle')) return 'idle';
  if (text.includes('sleep')) return 'sleep';
  if (text.includes('offwork')) return 'offwork';
  if (text.includes('work') || text.includes('done')) return 'work';
  if (text.includes('love') || text.includes('jump') || text.includes('click')) return 'click';
  return 'other';
}

function createDefaultConfig(assetsDir) {
  return {
    version: 6,
    mode: 'author',
    defaultAssetId: 'dd2aa46e-c01c-4db1-af79-dc3820287f58',
    size: 154,
    petVisualOffsetY: DEFAULT_PET_VISUAL_OFFSET_Y,
    gifSafeMargin: DEFAULT_GIF_SAFE_MARGIN,
    petPosition: null,
    petWindowLayoutVersion: PET_WINDOW_LAYOUT_VERSION,
    minSize: PET_SIZE_MIN,
    maxSize: PET_SIZE_MAX,
    hoverGif: 'hover.gif',
    animations: DEFAULT_ANIMATIONS,
    gifActions: DEFAULT_GIF_ACTIONS,
    draftGifActions: DEFAULT_GIF_ACTIONS,
    animationConfirmed: true,
    bubbleTextEnabled: true,
    bubble: { ...DEFAULT_BUBBLE_CONFIG },
    clickMenuEnabled: true,
    replies: [
      '今天也要闪闪发光。',
      '摸摸我，我会开心一整天。',
      '我在这里陪你写完这一页。',
      '喝口水，眼睛也休息一下。'
    ],
    idleMessagesEnabled: true,
    idleMessages: [
      '我刚刚发了一会儿呆。',
      '有什么新的想法了吗？',
      '我还在，别忘了我。',
      '桌面风景不错。'
    ],
    assets: createBuiltInAssets(assetsDir),
    actions: [
      { id: 'love', name: '爱心', assetId: 'sunsun-love', durationSeconds: 5 },
      { id: 'done', name: '完成任务', assetId: 'sunsun-task-done', durationSeconds: 5 },
      { id: 'sleepy', name: '瞌睡', assetId: 'sunsun-sleepy', durationSeconds: 5 },
      { id: 'jump', name: '跳起来', assetId: 'sunsun-jump', durationSeconds: 5 },
      { id: 'offwork', name: '下班', assetId: 'sunsun-offwork', durationSeconds: 5 }
    ],
    schedules: [
      {
        id: 'daily-offwork',
        enabled: false,
        type: 'daily',
        time: '18:00',
        actionId: 'offwork'
      },
      {
        id: 'interval-sleepy',
        enabled: false,
        type: 'interval',
        intervalMinutes: 60,
        actionId: 'sleepy'
      }
    ]
  };
}

function normalizeConfig(config) {
  const paths = appPaths();
  const defaultConfig = createDefaultConfig(paths.assetsDir);
  const incoming = config && typeof config === 'object' ? config : {};
  const next = {
    version: defaultConfig.version,
    mode: incoming.mode === 'release' ? 'release' : 'author',
    defaultAssetId: incoming.defaultAssetId || defaultConfig.defaultAssetId,
    size: incoming.size ?? defaultConfig.size,
    petVisualOffsetY: incoming.petVisualOffsetY ?? defaultConfig.petVisualOffsetY,
    gifSafeMargin: incoming.gifSafeMargin ?? defaultConfig.gifSafeMargin,
    petPosition: incoming.petPosition && typeof incoming.petPosition === 'object' ? incoming.petPosition : defaultConfig.petPosition,
    petWindowLayoutVersion: incoming.petWindowLayoutVersion || 1,
    clickMenuEnabled: incoming.clickMenuEnabled,
    replies: Array.isArray(incoming.replies)
      ? incoming.replies
      : Array.isArray(incoming.messages)
        ? incoming.messages
        : defaultConfig.replies,
    idleMessagesEnabled: incoming.idleMessagesEnabled,
    idleMessages: Array.isArray(incoming.idleMessages) ? incoming.idleMessages : defaultConfig.idleMessages,
    minSize: incoming.minSize ?? defaultConfig.minSize,
    maxSize: incoming.maxSize ?? defaultConfig.maxSize,
    hoverGif: typeof incoming.hoverGif === 'string' ? incoming.hoverGif : defaultConfig.hoverGif,
    animations: Array.isArray(incoming.animations) ? incoming.animations : defaultConfig.animations,
    gifActions: Array.isArray(incoming.gifActions) ? incoming.gifActions : defaultConfig.gifActions,
    draftGifActions: Array.isArray(incoming.draftGifActions) ? incoming.draftGifActions : [],
    animationConfirmed: incoming.animationConfirmed,
    bubbleTextEnabled: incoming.bubbleTextEnabled,
    bubble: normalizeBubbleConfig(incoming.bubble || defaultConfig.bubble),
    assets: Array.isArray(incoming.assets)
      ? incoming.assets.map((asset) => rebaseAssetToDir(asset, paths.assetsDir))
      : defaultConfig.assets,
    actions: Array.isArray(incoming.actions) ? incoming.actions : defaultConfig.actions,
    schedules: Array.isArray(incoming.schedules) ? incoming.schedules : defaultConfig.schedules
  };

  next.version = 6;
  next.mode = next.mode === 'release' ? 'release' : 'author';
  next.minSize = clampNumber(next.minSize, 80, 400, PET_SIZE_MIN);
  next.maxSize = clampNumber(next.maxSize, Math.max(next.minSize, 160), 900, PET_SIZE_MAX);
  next.size = clampNumber(next.size, next.minSize, next.maxSize, defaultConfig.size);
  next.petVisualOffsetY = clampNumber(next.petVisualOffsetY, -35, 35, DEFAULT_PET_VISUAL_OFFSET_Y);
  next.gifSafeMargin = clampNumber(next.gifSafeMargin, 0, 60, DEFAULT_GIF_SAFE_MARGIN);
  next.petWindowLayoutVersion = clampNumber(next.petWindowLayoutVersion, 1, PET_WINDOW_LAYOUT_VERSION, 1);
  if (next.petPosition) {
    const x = Number(next.petPosition.x);
    const y = Number(next.petPosition.y);
    next.petPosition = Number.isFinite(x) && Number.isFinite(y) ? { x: Math.round(x), y: Math.round(y) } : null;
  }
  next.animations = next.animations.map((item) => String(item).trim()).filter(Boolean);
  if (!next.animations.length) next.animations = defaultConfig.animations;
  const normalizeGifAction = (item, index) => ({
    fileName: String(item.fileName),
    name: String(item.name || item.fileName),
    actionType: String(item.actionType || 'other'),
    trigger: String(item.trigger || item.actionType || 'other'),
    enabled: item.enabled !== false,
    order: clampNumber(item.order, 0, 9999, index)
  });
  next.gifActions = next.gifActions
    .filter((item) => item && item.fileName)
    .map(normalizeGifAction);
  next.draftGifActions = next.draftGifActions
    .filter((item) => item && item.fileName)
    .map(normalizeGifAction);
  next.animationConfirmed = next.animationConfirmed === true;
  next.bubbleTextEnabled = typeof next.bubbleTextEnabled === 'boolean' ? next.bubbleTextEnabled : true;
  next.bubble = normalizeBubbleConfig(next.bubble);
  next.clickMenuEnabled = typeof next.clickMenuEnabled === 'boolean' ? next.clickMenuEnabled : true;
  next.idleMessagesEnabled = typeof next.idleMessagesEnabled === 'boolean' ? next.idleMessagesEnabled : true;

  for (const builtInAsset of defaultConfig.assets) {
    if (!next.assets.some((asset) => asset.id === builtInAsset.id)) {
      next.assets.push(builtInAsset);
    }
  }

  const currentBuiltInIds = new Set(defaultConfig.assets.map((asset) => asset.id));
  next.assets = next.assets
    .filter((asset) => {
      if (!asset || !asset.id || !asset.filePath || !fs.existsSync(asset.filePath)) return false;
      if (asset.builtIn && !currentBuiltInIds.has(asset.id) && !asset.releaseBuiltIn) return false;
      return true;
    })
    .map((asset) => ({
      ...asset,
      name: asset.name || asset.fileName || '未命名素材',
      type: (asset.type || path.extname(asset.filePath).slice(1)).toLowerCase()
    }));

  if (!next.assets.length) {
    next.assets = defaultConfig.assets.filter((asset) => fs.existsSync(asset.filePath));
  }

  const animationOrder = new Map(next.animations.map((fileName, index) => [fileName, index]));
  next.assets.sort((a, b) => {
    const aOrder = animationOrder.has(a.fileName) ? animationOrder.get(a.fileName) : Number.MAX_SAFE_INTEGER;
    const bOrder = animationOrder.has(b.fileName) ? animationOrder.get(b.fileName) : Number.MAX_SAFE_INTEGER;
    if (aOrder !== bOrder) return aOrder - bOrder;
    return String(a.name || a.fileName).localeCompare(String(b.name || b.fileName), 'zh-CN');
  });

  const assetIds = new Set(next.assets.map((asset) => asset.id));
  if (!assetIds.has(next.defaultAssetId)) {
    next.defaultAssetId = assetIds.has('sunsun-sitting') ? 'sunsun-sitting' : next.assets[0]?.id;
  }

  if (next.hoverGif) {
    const hoverAsset = next.assets.find((asset) => asset.id === next.hoverGif || asset.fileName === next.hoverGif || asset.name === next.hoverGif);
    if (!hoverAsset || !fs.existsSync(hoverAsset.filePath)) next.hoverGif = '';
  }

  const gifActionByFile = new Map(next.gifActions.map((item) => [item.fileName, item]));
  const animationSet = new Set(next.animations);
  next.gifActions = next.assets
    .filter((asset) => ['gif', 'webp', 'png', 'webm', 'mp4', 'mov'].includes(asset.type))
    .map((asset, index) => {
      const saved = gifActionByFile.get(asset.fileName) || {};
      return {
        fileName: asset.fileName,
        name: saved.name || asset.name || asset.fileName,
        actionType: saved.actionType || inferActionType(asset),
        enabled: typeof saved.enabled === 'boolean' ? saved.enabled : animationSet.has(asset.fileName),
        order: typeof saved.order === 'number' ? saved.order : index
      };
    })
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'zh-CN'));
  next.animations = next.gifActions.filter((item) => item.enabled).map((item) => item.fileName);

  next.actions = next.actions
    .filter((action) => action && action.id)
    .map((action) => ({
      id: String(action.id),
      name: String(action.name || '动作').trim() || '动作',
      assetId: assetIds.has(action.assetId) ? action.assetId : next.defaultAssetId,
      durationSeconds: clampNumber(action.durationSeconds, 1, 30, 5)
    }));

  const seenActions = new Set();
  next.actions = next.actions.filter((action) => {
    if (seenActions.has(action.id)) return false;
    seenActions.add(action.id);
    return true;
  });

  const actionIds = new Set(next.actions.map((action) => action.id));
  next.schedules = next.schedules
    .filter((schedule) => schedule && schedule.id)
    .map((schedule) => {
      const type = schedule.type === 'interval' ? 'interval' : 'daily';
      return {
        id: String(schedule.id),
        enabled: schedule.enabled === true,
        type,
        time: typeof schedule.time === 'string' && /^\d{2}:\d{2}$/.test(schedule.time)
          ? schedule.time
          : '18:00',
        intervalMinutes: clampNumber(schedule.intervalMinutes, 5, 720, 60),
        actionId: actionIds.has(schedule.actionId) ? schedule.actionId : next.actions[0]?.id
      };
    })
    .filter((schedule) => schedule.actionId);

  return next;
}

function ensureStore() {
  const paths = appPaths();
  ensureDir(paths.assetsDir);
  const bundledReleaseConfig = readBundledReleaseConfig();

  for (const fileName of bundledAssetFileNames(bundledReleaseConfig)) {
    const source = path.join(paths.bundledAssetsDir, fileName);
    const destination = path.join(paths.assetsDir, fileName);
    // 不覆盖用户数据目录中已经存在的同名 GIF，避免作者替换后重启又被 .app 内置资源覆盖。
    if (fs.existsSync(source) && !fs.existsSync(destination)) {
      fs.copyFileSync(source, destination);
    }
  }

  const current = fs.existsSync(paths.configPath)
    ? readJson(paths.configPath, initialConfigSeed(paths.assetsDir))
    : initialConfigSeed(paths.assetsDir);
  const normalized = applyRuntimeGifBindings(normalizeConfig(current));
  writeJson(paths.configPath, normalized);
  logAnimationPaths(normalized, '启动');
  return normalized;
}

function getConfig() {
  const paths = appPaths();
  return normalizeConfig(readJson(paths.configPath, initialConfigSeed(paths.assetsDir)));
}

function assetVersion(asset) {
  try {
    const stat = fs.statSync(asset.filePath);
    return `${Math.round(stat.mtimeMs)}-${stat.size}`;
  } catch {
    return `${Date.now()}`;
  }
}

function assetUrl(asset) {
  const url = pathToFileURL(asset.filePath);
  url.searchParams.set('v', assetVersion(asset));
  return url.href;
}

function readAssetDimensions(asset) {
  try {
    const filePath = asset?.filePath;
    if (!filePath || !fs.existsSync(filePath)) return null;
    const ext = path.extname(filePath).toLowerCase();
    const buffer = fs.readFileSync(filePath);
    if (ext === '.gif' && buffer.length >= 10 && buffer.slice(0, 3).toString('ascii') === 'GIF') {
      return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
    }
    if (ext === '.png' && buffer.length >= 24 && buffer.slice(1, 4).toString('ascii') === 'PNG') {
      return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
    }
    if (ext === '.webp' && buffer.length >= 30 && buffer.slice(0, 4).toString('ascii') === 'RIFF' && buffer.slice(8, 12).toString('ascii') === 'WEBP') {
      const chunk = buffer.slice(12, 16).toString('ascii');
      if (chunk === 'VP8X' && buffer.length >= 30) {
        return {
          width: 1 + buffer.readUIntLE(24, 3),
          height: 1 + buffer.readUIntLE(27, 3)
        };
      }
      if (chunk === 'VP8 ' && buffer.length >= 30) {
        return {
          width: buffer.readUInt16LE(26) & 0x3fff,
          height: buffer.readUInt16LE(28) & 0x3fff
        };
      }
      if (chunk === 'VP8L' && buffer.length >= 25) {
        const bits = buffer.readUInt32LE(21);
        return {
          width: (bits & 0x3fff) + 1,
          height: ((bits >> 14) & 0x3fff) + 1
        };
      }
    }
  } catch {
    return null;
  }
  return null;
}

function assetRenderBodySize(config, asset) {
  const dimensions = readAssetDimensions(asset) || { width: 1, height: 1 };
  const naturalWidth = Math.max(1, Number(dimensions.width) || 1);
  const naturalHeight = Math.max(1, Number(dimensions.height) || 1);
  const maxSide = Math.max(1, Number(config?.size) || PET_SIZE_MIN);
  const safeMargin = Math.max(0, Number(config?.gifSafeMargin) || DEFAULT_GIF_SAFE_MARGIN);
  const scale = maxSide / Math.max(naturalWidth, naturalHeight);
  return {
    width: Math.ceil(naturalWidth * scale + safeMargin * 2),
    height: Math.ceil(naturalHeight * scale + safeMargin * 2)
  };
}

function defaultPetBodySize(config) {
  const asset = (config.assets || []).find((item) => item.id === config.defaultAssetId) || config.assets?.[0];
  return assetRenderBodySize(config, asset);
}

function logAnimationPaths(config, reason = '启动') {
  if (config?.mode === 'release' && process.env.LUNAR_PET_DEBUG !== '1') return;
  const lines = [];
  lines.push(`[Lunar Desktop Pet] ${new Date().toISOString()} ${reason}：当前 GIF 动作实际加载路径`);
  for (const action of config.gifActions || []) {
    const asset = (config.assets || []).find((item) => item.fileName === action.fileName);
    const dimensions = asset ? readAssetDimensions(asset) : null;
    lines.push(`[Lunar Desktop Pet] action=${action.name || action.fileName} trigger=${action.trigger || action.actionType} enabled=${action.enabled} order=${action.order} fileName=${action.fileName} size=${dimensions ? `${dimensions.width}x${dimensions.height}` : 'unknown'} path=${asset?.filePath || '未找到'} version=${asset ? assetVersion(asset) : 'n/a'}`);
  }
  lines.push(`[Lunar Desktop Pet] defaultAssetId=${config.defaultAssetId}, hoverGif=${config.hoverGif}`);
  for (const line of lines) console.log(line);
  try {
    const paths = appPaths();
    ensureDir(paths.baseDir);
    fs.appendFileSync(path.join(paths.baseDir, 'animation-debug.log'), `${lines.join('\n')}\n`);
  } catch {
    // 日志失败不影响桌宠启动。
  }
}

function appendDebugLog(name, payload) {
  try {
    const paths = appPaths();
    const savedMode = readJson(paths.configPath, {})?.mode;
    if (savedMode === 'release' && process.env.LUNAR_PET_DEBUG !== '1') return;
    ensureDir(paths.baseDir);
    fs.appendFileSync(
      path.join(paths.baseDir, 'floating-debug.log'),
      `${new Date().toISOString()} ${name} ${JSON.stringify(payload, null, 2)}\n`
    );
  } catch {
    // 调试日志失败不影响桌宠运行。
  }
}

function applyRuntimeGifBindings(config) {
  const assetsByFile = new Map((config.assets || []).map((asset) => [asset.fileName, asset]));
  const enabledActions = (config.gifActions || [])
    .filter((action) => action.enabled !== false)
    .sort((a, b) => (a.order || 0) - (b.order || 0));
  const idleAction = enabledActions.find((action) => (action.trigger || action.actionType) === 'idle');
  const hoverAction = enabledActions.find((action) => (action.trigger || action.actionType) === 'hover');
  const idleAsset = idleAction ? assetsByFile.get(idleAction.fileName) : null;
  const hoverAsset = hoverAction ? assetsByFile.get(hoverAction.fileName) : null;
  return {
    ...config,
    defaultAssetId: idleAsset?.id || config.defaultAssetId,
    hoverGif: hoverAsset?.fileName || hoverAsset?.id || config.hoverGif
  };
}

function isAuthorMode() {
  return getConfig().mode !== 'release';
}

function actionRowsForRelease(config) {
  const source = config.animationConfirmed === true
    ? (config.gifActions || [])
    : ((config.draftGifActions && config.draftGifActions.length) ? config.draftGifActions : (config.gifActions || []));
  return source
    .filter((item) => item && item.fileName)
    .map((item, index) => ({
      fileName: String(item.fileName),
      name: String(item.name || item.fileName),
      actionType: String(item.actionType || item.trigger || 'other'),
      trigger: String(item.trigger || item.actionType || 'other'),
      enabled: item.enabled !== false,
      order: index
    }));
}

function createReleaseConfigSnapshot(config) {
  const normalized = normalizeConfig(config);
  const gifActions = actionRowsForRelease(normalized);
  const animations = gifActions.filter((item) => item.enabled).map((item) => item.fileName);
  const releaseAssets = (normalized.assets || []).map((asset) => {
    const fileName = assetFileName(asset);
    return {
      id: String(asset.id),
      name: String(asset.name || fileName || '未命名素材'),
      type: String(asset.type || path.extname(fileName).slice(1) || 'gif').toLowerCase(),
      fileName,
      // release-config 只保存相对路径。首次安装到另一台电脑时，会自动重定位到该电脑的用户数据目录。
      filePath: fileName ? `assets/${fileName}` : '',
      builtIn: true,
      releaseBuiltIn: true
    };
  }).filter((asset) => asset.fileName);
  const assetsByFile = new Map(releaseAssets.map((asset) => [asset.fileName, asset]));
  const idleAction = gifActions.find((action) => action.enabled && (action.trigger || action.actionType) === 'idle');
  const hoverAction = gifActions.find((action) => action.enabled && (action.trigger || action.actionType) === 'hover');
  const idleAsset = idleAction ? assetsByFile.get(idleAction.fileName) : null;

  return {
    version: normalized.version,
    mode: 'release',
    defaultAssetId: idleAsset?.id || normalized.defaultAssetId,
    size: normalized.size,
    petVisualOffsetY: normalized.petVisualOffsetY,
    gifSafeMargin: normalized.gifSafeMargin,
    petPosition: normalized.petPosition,
    petWindowLayoutVersion: PET_WINDOW_LAYOUT_VERSION,
    minSize: normalized.minSize,
    maxSize: normalized.maxSize,
    hoverGif: hoverAction?.fileName || normalized.hoverGif,
    animations,
    gifActions,
    draftGifActions: gifActions,
    animationConfirmed: true,
    bubbleTextEnabled: normalized.bubbleTextEnabled,
    bubble: normalizeBubbleConfig(normalized.bubble),
    clickMenuEnabled: normalized.clickMenuEnabled,
    replies: normalized.replies,
    idleMessagesEnabled: normalized.idleMessagesEnabled,
    idleMessages: normalized.idleMessages,
    assets: releaseAssets,
    actions: normalized.actions,
    schedules: normalized.schedules,
    releaseMeta: {
      createdAt: new Date().toISOString(),
      note: '发布配置：首次安装时作为客户默认配置加载。'
    }
  };
}

function tryWriteJson(filePath, data) {
  try {
    ensureDir(path.dirname(filePath));
    writeJson(filePath, data);
    return true;
  } catch {
    return false;
  }
}

function copyReleaseAssets(sourceConfig, releaseAssets, destinationDir) {
  const copied = [];
  ensureDir(destinationDir);
  const sourceByFile = new Map((sourceConfig.assets || []).map((asset) => [assetFileName(asset), asset]));
  for (const asset of releaseAssets || []) {
    const fileName = assetFileName(asset);
    const source = sourceByFile.get(fileName)?.filePath || path.join(appPaths().bundledAssetsDir, fileName);
    const destination = path.join(destinationDir, fileName);
    if (!fileName || !source || !fs.existsSync(source)) continue;
    fs.copyFileSync(source, destination);
    copied.push(fileName);
  }
  return copied;
}

function confirmCurrentReleaseConfig() {
  const paths = appPaths();
  const sourceConfig = normalizeConfig(getConfig());
  const releaseConfig = createReleaseConfigSnapshot(sourceConfig);
  const copiedToAuthorAssets = copyReleaseAssets(sourceConfig, releaseConfig.assets, paths.authorReleaseAssetsDir);
  const authorConfigWritten = tryWriteJson(paths.authorReleaseConfigPath, releaseConfig);

  // 如果当前是未打包开发目录，也同步写入 app 内置目录，便于下一次打包直接内置。
  const canWriteBundled = !String(__dirname).includes('.asar');
  let bundledConfigWritten = false;
  let copiedToBundledAssets = [];
  if (canWriteBundled) {
    copiedToBundledAssets = copyReleaseAssets(sourceConfig, releaseConfig.assets, paths.bundledAssetsDir);
    bundledConfigWritten = tryWriteJson(paths.releaseConfigPath, releaseConfig);
  }

  appendDebugLog('release-config-confirmed', {
    mode: releaseConfig.mode,
    animations: releaseConfig.animations,
    authorReleaseConfigPath: paths.authorReleaseConfigPath,
    bundledReleaseConfigPath: paths.releaseConfigPath,
    authorConfigWritten,
    bundledConfigWritten,
    copiedToAuthorAssets,
    copiedToBundledAssets
  });

  return {
    ok: authorConfigWritten || bundledConfigWritten,
    mode: releaseConfig.mode,
    releaseConfig,
    authorReleaseConfigPath: paths.authorReleaseConfigPath,
    authorReleaseAssetsDir: paths.authorReleaseAssetsDir,
    bundledReleaseConfigPath: paths.releaseConfigPath,
    bundledAssetsDir: paths.bundledAssetsDir,
    authorConfigWritten,
    bundledConfigWritten,
    copiedToAuthorAssets,
    copiedToBundledAssets
  };
}

function saveConfig(config) {
  const paths = appPaths();
  const normalized = applyRuntimeGifBindings(normalizeConfig(config));
  writeJson(paths.configPath, normalized);
  resizePetWindow(normalized.size);
  broadcastConfig();
  return normalized;
}

function configForRenderer() {
  const config = applyRuntimeGifBindings(getConfig());
  return {
    ...config,
    assets: config.assets.map((asset) => ({
      ...asset,
      url: assetUrl(asset),
      version: assetVersion(asset),
      naturalWidth: readAssetDimensions(asset)?.width || null,
      naturalHeight: readAssetDimensions(asset)?.height || null
    }))
  };
}

function normalizePetBodySize(bodySize) {
  if (typeof bodySize === 'number') {
    return { width: bodySize, height: bodySize };
  }
  return {
    width: clampNumber(bodySize?.width, 1, 2000, PET_SIZE_MIN),
    height: clampNumber(bodySize?.height, 1, 2000, PET_SIZE_MIN)
  };
}

function petWindowSize(bodySize) {
  const size = normalizePetBodySize(bodySize);
  return {
    // 宠物主体仍固定在窗口左上角；窗口右侧/底部保留透明缓冲区。
    // 这样 macOS/Electron 会正确合成透明窗口，不再把宠物区域背板渲染成白色。
    width: Math.max(PET_TRANSPARENT_WINDOW_MIN_SIZE, size.width + PET_TRANSPARENT_WINDOW_PADDING),
    height: Math.max(PET_TRANSPARENT_WINDOW_MIN_SIZE, size.height + PET_TRANSPARENT_WINDOW_PADDING)
  };
}

function clampCoordinate(value, min, max) {
  if (max < min) return Math.round(min);
  return Math.round(Math.min(Math.max(value, min), max));
}

function stageOffsetForWindowBounds(position, windowBounds, bodySize) {
  const size = normalizePetBodySize(bodySize);
  return {
    x: clampCoordinate(position.x - windowBounds.x, 0, Math.max(0, windowBounds.width - size.width)),
    y: clampCoordinate(position.y - windowBounds.y, 0, Math.max(0, windowBounds.height - size.height))
  };
}

function layoutFromPetBodyPosition(position, bodySize) {
  const size = normalizePetBodySize(bodySize);
  const windowSize = petWindowSize(size);
  const petRect = petRectFromBodyPosition(position, size);
  const display = screen.getDisplayMatching(petRect);
  const area = display.bounds;
  const windowBounds = {
    x: clampCoordinate(position.x, area.x, area.x + area.width - windowSize.width),
    y: clampCoordinate(position.y, area.y, area.y + area.height - windowSize.height),
    width: windowSize.width,
    height: windowSize.height
  };
  return {
    windowBounds,
    stageOffset: stageOffsetForWindowBounds(position, windowBounds, size),
    display
  };
}

function legacyPetWindowSize(size) {
  return {
    width: Math.max(280, size + 120),
    height: Math.max(430, size + 290)
  };
}

function legacyStageOffset(size) {
  const legacy = legacyPetWindowSize(size);
  return {
    x: Math.round((legacy.width - size) / 2),
    y: Math.round(legacy.height - 22 - size)
  };
}

function migrateSavedPetBodyPosition(config) {
  if (!config.petPosition) return null;
  if (config.petWindowLayoutVersion >= 3) return config.petPosition;
  if (config.petWindowLayoutVersion === 2) {
    return {
      x: Math.round(config.petPosition.x + 180),
      y: Math.round(config.petPosition.y + 268)
    };
  }
  const oldOffset = legacyStageOffset(config.size);
  return {
    x: Math.round(config.petPosition.x + oldOffset.x),
    y: Math.round(config.petPosition.y + oldOffset.y)
  };
}

function intersects(rect, area) {
  return rect.x < area.x + area.width
    && rect.x + rect.width > area.x
    && rect.y < area.y + area.height
    && rect.y + rect.height > area.y;
}

function petRectFromBodyPosition(position, bodySize) {
  const size = normalizePetBodySize(bodySize);
  return { x: position.x, y: position.y, width: size.width, height: size.height };
}

function isPetBodyVisible(position, bodySize) {
  if (!position) return false;
  const rect = petRectFromBodyPosition(position, bodySize);
  return screen.getAllDisplays().some((display) => intersects(rect, display.bounds));
}

function clampPetBodyToVisibleArea(position, bodySize) {
  const size = normalizePetBodySize(bodySize);
  if (isPetBodyVisible(position, size)) return position;
  const display = screen.getPrimaryDisplay();
  const area = display.bounds;
  return {
    x: Math.round(area.x + Math.max(0, (area.width - size.width) / 2)),
    y: Math.round(area.y + Math.max(0, (area.height - size.height) / 2))
  };
}

function windowPositionFromPetBodyPosition(position) {
  return {
    x: Math.round(position.x - currentStageOffset.x),
    y: Math.round(position.y - currentStageOffset.y)
  };
}

function petBodyPositionFromWindowBounds(bounds) {
  return {
    x: Math.round(bounds.x + currentStageOffset.x),
    y: Math.round(bounds.y + currentStageOffset.y)
  };
}

function petLayoutContext() {
  const display = petWindow && !petWindow.isDestroyed()
    ? screen.getDisplayMatching(currentPetBodyBounds())
    : screen.getPrimaryDisplay();
  const windowBounds = petWindow && !petWindow.isDestroyed()
    ? petWindow.getBounds()
    : { x: 0, y: 0, width: 0, height: 0 };
  const config = getConfig();
  const petBodyPosition = petBodyPositionFromWindowBounds(windowBounds);
  const petBodyBounds = {
    x: petBodyPosition.x,
    y: petBodyPosition.y,
    width: currentPetBodySize.width,
    height: currentPetBodySize.height
  };
  return {
    windowBounds,
    petBodyBounds,
    workArea: display.workArea,
    displayBounds: display.bounds,
    stageOffset: currentStageOffset
  };
}

function sendPetLayout() {
  if (petWindow && !petWindow.isDestroyed()) {
    petWindow.webContents.send('pet:layout-changed', petLayoutContext());
  }
}

function setPetWindowToBodyPosition(position, bodySize, reason = 'set-position') {
  if (!petWindow || petWindow.isDestroyed() || !position) return null;
  const size = normalizePetBodySize(bodySize || currentPetBodySize);
  const beforeBounds = petWindow.getBounds();
  const beforeOffset = currentStageOffset;
  const layout = layoutFromPetBodyPosition(position, size);
  petWindow.setBounds(layout.windowBounds, false);
  const afterBounds = petWindow.getBounds();
  currentStageOffset = stageOffsetForWindowBounds(position, afterBounds, size);
  sendPetLayout();
  appendDebugLog('pet-layout-update', {
    reason,
    requestedPetBodyPosition: position,
    beforeWindowBounds: beforeBounds,
    afterWindowBounds: afterBounds,
    beforeStageOffset: beforeOffset,
    afterStageOffset: currentStageOffset,
    petBodySize: size,
    displayBounds: layout.display.bounds,
    workArea: layout.display.workArea
  });
  repositionFloating(reason);
  updateWindowsPetMouseEvents(reason);
  return { bounds: afterBounds, stageOffset: currentStageOffset };
}

function savePetWindowPosition(bounds = null) {
  if (!petWindow || petWindow.isDestroyed()) return;
  const paths = appPaths();
  const config = getConfig();
  const nextBounds = bounds || petWindow.getBounds();
  const petBodyPosition = petBodyPositionFromWindowBounds(nextBounds);
  const display = screen.getDisplayMatching({
    x: petBodyPosition.x,
    y: petBodyPosition.y,
    width: currentPetBodySize.width,
    height: currentPetBodySize.height
  });
  writeJson(paths.configPath, {
    ...config,
    petPosition: petBodyPosition,
    petWindowLayoutVersion: PET_WINDOW_LAYOUT_VERSION
  });
  appendDebugLog('pet-position-save', {
    windowBounds: nextBounds,
    savedPetBodyPosition: petBodyPosition,
    stageOffset: currentStageOffset,
    displayBounds: display.bounds,
    workArea: display.workArea
  });
}

function rectOverflow(rect, area) {
  return Math.max(area.x - rect.x, 0)
    + Math.max(rect.x + rect.width - (area.x + area.width), 0)
    + Math.max(area.y - rect.y, 0)
    + Math.max(rect.y + rect.height - (area.y + area.height), 0);
}

function rectVisibleArea(rect, area) {
  const left = Math.max(rect.x, area.x);
  const top = Math.max(rect.y, area.y);
  const right = Math.min(rect.x + rect.width, area.x + area.width);
  const bottom = Math.min(rect.y + rect.height, area.y + area.height);
  return Math.max(0, right - left) * Math.max(0, bottom - top);
}

function clampFloatingRect(rect, area) {
  return {
    x: Math.round(Math.min(Math.max(rect.x, area.x + FLOATING_EDGE_PADDING), area.x + area.width - rect.width - FLOATING_EDGE_PADDING)),
    y: Math.round(Math.min(Math.max(rect.y, area.y + FLOATING_EDGE_PADDING), area.y + area.height - rect.height - FLOATING_EDGE_PADDING)),
    width: rect.width,
    height: rect.height
  };
}

function floatingVisibleArea(display) {
  // 宠物拖动范围仍使用 display.bounds；浮层/弹窗为了不被菜单栏、Dock 或系统可见区域裁掉，使用 workArea 做“显示完整性”判断。
  return display.workArea || display.bounds;
}

function floatingSizeForPayload(payload) {
  if (payload.floatSize) {
    return {
      width: clampNumber(payload.floatSize.width, 1, 1200, 280),
      height: clampNumber(payload.floatSize.height, 1, 800, 106)
    };
  }
  if (payload.kind === 'actionMenu') {
    const rows = Math.max(1, Math.ceil((payload.actions || []).length / 2));
    return {
      width: 300,
      height: Math.max(76, rows * 40 + 36)
    };
  }
  return { width: 280, height: 106 };
}

function floatingCandidate(placement, petRect, floatSize) {
  const centerX = petRect.x + petRect.width / 2;
  const centerY = petRect.y + petRect.height / 2;
  if (placement === 'top') {
    return { x: centerX - floatSize.width / 2, y: petRect.y - floatSize.height - FLOATING_GAP, width: floatSize.width, height: floatSize.height };
  }
  if (placement === 'bottom') {
    return { x: centerX - floatSize.width / 2, y: petRect.y + petRect.height + FLOATING_GAP, width: floatSize.width, height: floatSize.height };
  }
  if (placement === 'left') {
    return { x: petRect.x - floatSize.width - FLOATING_GAP, y: centerY - floatSize.height / 2, width: floatSize.width, height: floatSize.height };
  }
  return { x: petRect.x + petRect.width + FLOATING_GAP, y: centerY - floatSize.height / 2, width: floatSize.width, height: floatSize.height };
}

function currentPetBodyBounds() {
  const bounds = petWindow && !petWindow.isDestroyed() ? petWindow.getBounds() : { x: 0, y: 0, width: currentPetBodySize.width, height: currentPetBodySize.height };
  const position = petBodyPositionFromWindowBounds(bounds);
  return { x: position.x, y: position.y, width: currentPetBodySize.width, height: currentPetBodySize.height };
}

function chooseFloatingBounds(payload) {
  const petRect = currentPetBodyBounds();
  const display = screen.getDisplayMatching(petRect);
  const area = floatingVisibleArea(display);
  const floatSize = floatingSizeForPayload(payload);
  const candidates = FLOATING_PLACEMENT_PRIORITY.map((placement, priority) => {
    const rect = floatingCandidate(placement, petRect, floatSize);
    return {
      placement,
      priority,
      rect,
      overflow: rectOverflow(rect, area),
      visibleArea: rectVisibleArea(rect, area)
    };
  }).sort((a, b) => a.overflow - b.overflow || b.visibleArea - a.visibleArea || a.priority - b.priority);
  const best = candidates[0];
  const finalRect = best.overflow === 0 ? best.rect : clampFloatingRect(best.rect, area);
  appendDebugLog('floating-main-position', {
    kind: payload.kind,
    petRect,
    displayBounds: display.bounds,
    workArea: display.workArea,
    floatingArea: area,
    floatSize,
    candidates: candidates.map((item) => ({
      placement: item.placement,
      rect: item.rect,
      overflow: item.overflow,
      visibleArea: item.visibleArea
    })),
    selected: { placement: best.placement, rect: finalRect, clamped: best.overflow !== 0 }
  });
  return { bounds: { ...finalRect, x: Math.round(finalRect.x), y: Math.round(finalRect.y) }, placement: best.placement };
}

function ensureFloatingWindow() {
  if (floatingWindow && !floatingWindow.isDestroyed()) return floatingReadyPromise || Promise.resolve();
  const floatingWindowOptions = {
    width: 280,
    height: 120,
    show: false,
    transparent: true,
    frame: false,
    focusable: true,
    resizable: false,
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    backgroundColor: '#00000000',
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  };
  logBrowserWindowConfig('floatingWindow', floatingWindowOptions);
  floatingWindow = new BrowserWindow(floatingWindowOptions);
  keepWindowAlwaysOnTop(floatingWindow);
  setVisibleOnAllWorkspacesSafe(floatingWindow);
  floatingWindow.on('closed', () => {
    floatingWindow = null;
    floatingReadyPromise = null;
    floatingState = { visible: false, kind: null, payload: null };
  });
  floatingReadyPromise = floatingWindow.loadFile(path.join(__dirname, 'floating.html'));
  return floatingReadyPromise;
}

function bubbleConfigForPayload(payload) {
  return normalizeBubbleConfig(payload?.bubble || getConfig().bubble);
}

async function measureFloatingPayload(payload) {
  if (!floatingWindow || floatingWindow.isDestroyed()) return payload;
  if (payload.kind !== 'bubble') return payload;
  const bubble = bubbleConfigForPayload(payload);
  const measuringBounds = {
    x: -20000,
    y: -20000,
    width: Math.max(bubble.maxWidth + 8, bubble.minWidth + 8),
    height: Math.max(bubble.maxHeight + 8, bubble.minHeight + 8)
  };
  floatingWindow.setBounds(measuringBounds, false);
  const script = `window.renderFloatingPayload(${JSON.stringify({ ...payload, bubble })})`;
  const measured = await floatingWindow.webContents.executeJavaScript(script).catch(() => null);
  const floatSize = measured && Number.isFinite(measured.width) && Number.isFinite(measured.height)
    ? { width: Math.ceil(measured.width), height: Math.ceil(measured.height) }
    : { width: bubble.minWidth, height: bubble.minHeight };
  appendDebugLog('floating-measure', {
    kind: payload.kind,
    textLength: String(payload.text || '').length,
    bubble,
    measured,
    floatSize
  });
  return { ...payload, bubble, floatSize };
}

async function showFloating(payload) {
  clearTimeout(floatingBubbleTimer);
  await ensureFloatingWindow();
  if (!floatingWindow || floatingWindow.isDestroyed()) return;
  const measuredPayload = await measureFloatingPayload(payload);
  const { bounds, placement } = chooseFloatingBounds(measuredPayload);
  floatingState = { visible: true, kind: measuredPayload.kind, payload: measuredPayload };
  floatingWindow.setBounds(bounds, false);
  floatingWindow.webContents.send('floating:render', { ...measuredPayload, placement });
  setMouseEventsThrough(floatingWindow, measuredPayload.kind === 'bubble', `floating-show:${measuredPayload.kind}`);
  floatingWindow.showInactive();
  appendDebugLog('floating-show', { kind: measuredPayload.kind, bounds, placement, size: measuredPayload.floatSize, hidden: false });
  if (measuredPayload.kind === 'bubble') {
    floatingBubbleTimer = setTimeout(() => hideFloating('bubble-timer'), Math.max(500, measuredPayload.duration || 2000));
  }
}

function hideFloating(reason = 'manual') {
  clearTimeout(floatingBubbleTimer);
  floatingState = { visible: false, kind: null, payload: null };
  if (floatingWindow && !floatingWindow.isDestroyed()) {
    floatingWindow.hide();
    setMouseEventsThrough(floatingWindow, true, `floating-hide:${reason}`);
  }
  appendDebugLog('floating-hidden', { reason, hidden: true });
}

function repositionFloating(reason = 'reposition') {
  if (!floatingState.visible || !floatingState.payload || !floatingWindow || floatingWindow.isDestroyed()) return;
  const { bounds, placement } = chooseFloatingBounds(floatingState.payload);
  floatingWindow.setBounds(bounds, false);
  floatingWindow.webContents.send('floating:placement', { placement });
  appendDebugLog('floating-reposition', { reason, kind: floatingState.kind, bounds, placement });
}

function resizePetWindow(size) {
  if (!petWindow || petWindow.isDestroyed()) return;
  const bounds = petWindow.getBounds();
  const petBodyPosition = petBodyPositionFromWindowBounds(bounds);
  setPetWindowToBodyPosition(petBodyPosition, currentPetBodySize, 'resizePetWindow');
  repositionFloating('resizePetWindow');
}

function broadcastConfig() {
  const payload = configForRenderer();
  for (const win of [petWindow, panelWindow, gifPreviewWindow]) {
    if (win && !win.isDestroyed()) {
      win.webContents.send('config:changed', payload);
    }
  }
}

function createPetWindow() {
  const config = ensureStore();
  currentPetBodySize = defaultPetBodySize(config);
  const migratedPetBodyPosition = migrateSavedPetBodyPosition(config);
  const visiblePetBodyPosition = clampPetBodyToVisibleArea(migratedPetBodyPosition, currentPetBodySize);
  const initialLayout = layoutFromPetBodyPosition(visiblePetBodyPosition, currentPetBodySize);
  currentStageOffset = initialLayout.stageOffset;

  const petWindowOptions = {
    x: initialLayout.windowBounds.x,
    y: initialLayout.windowBounds.y,
    width: initialLayout.windowBounds.width,
    height: initialLayout.windowBounds.height,
    transparent: true,
    frame: false,
    focusable: true,
    resizable: false,
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    backgroundColor: '#00000000',
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  };
  logBrowserWindowConfig('petWindow', petWindowOptions);
  petWindow = new BrowserWindow(petWindowOptions);

  keepWindowAlwaysOnTop(petWindow);
  setVisibleOnAllWorkspacesSafe(petWindow);
  petWindow.loadFile(path.join(__dirname, 'pet.html'));
  petWindow.webContents.on('did-finish-load', () => {
    setPetWindowToBodyPosition(visiblePetBodyPosition, currentPetBodySize, 'createPetWindow');
  });
  setMouseEventsThrough(petWindow, true, 'createPetWindow:init');
  startWindowsMouseInteractionMonitor();
  updateWindowsPetMouseEvents('createPetWindow');
}

function openPanelWindow() {
  if (panelWindow && !panelWindow.isDestroyed()) {
    panelWindow.show();
    panelWindow.focus();
    return;
  }

  panelWindow = new BrowserWindow({
    width: 720,
    height: 620,
    minWidth: 640,
    minHeight: 520,
    title: '桌宠设置',
    backgroundColor: '#f7f4ef',
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  });

  panelWindow.loadFile(path.join(__dirname, 'panel.html'));
  panelWindow.on('closed', () => {
    panelWindow = null;
  });
}

function openGifPreviewWindow() {
  if (!isAuthorMode()) {
    appendDebugLog('author-panel-blocked', { reason: 'release-mode', target: 'gif-preview' });
    return;
  }
  if (gifPreviewWindow && !gifPreviewWindow.isDestroyed()) {
    gifPreviewWindow.show();
    gifPreviewWindow.focus();
    return;
  }

  gifPreviewWindow = new BrowserWindow({
    width: 980,
    height: 720,
    minWidth: 760,
    minHeight: 520,
    title: 'GIF 动作预览 / 管理',
    backgroundColor: '#f7f4ef',
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  });

  gifPreviewWindow.loadFile(path.join(__dirname, 'gif-preview.html'));
  gifPreviewWindow.on('closed', () => {
    gifPreviewWindow = null;
  });
}

function safeAssetName(filePath) {
  const parsed = path.parse(filePath);
  const id = crypto.randomUUID();
  const safeBase = parsed.name.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'pet';
  return {
    id,
    fileName: `${safeBase}-${id.slice(0, 8)}${parsed.ext.toLowerCase()}`
  };
}

ipcMain.handle('config:get', () => configForRenderer());

ipcMain.handle('app:get-about-info', () => getAppMetadata());

ipcMain.handle('panel:open', () => {
  openPanelWindow();
});

ipcMain.handle('gif-preview:open', () => {
  if (!isAuthorMode()) return { ok: false, reason: 'release-mode' };
  openGifPreviewWindow();
  return { ok: true };
});

ipcMain.handle('app:quit', () => {
  quitApp();
});

ipcMain.handle('pet:get-window-position', () => {
  if (!petWindow || petWindow.isDestroyed()) return { x: 0, y: 0 };
  const position = petBodyPositionFromWindowBounds(petWindow.getBounds());
  return { x: position.x, y: position.y };
});

ipcMain.handle('pet:get-layout-context', () => {
  if (!petWindow || petWindow.isDestroyed()) {
    const display = screen.getPrimaryDisplay();
    return {
      windowBounds: { x: 0, y: 0, width: 0, height: 0 },
      workArea: display.workArea,
      displayBounds: display.bounds,
      stageOffset: currentStageOffset
    };
  }
  return petLayoutContext();
});

ipcMain.handle('pet:debug-log', (_event, name, payload) => {
  logInteractionDebug(`renderer:${name}`, payload || {});
  appendDebugLog(name, payload);
});

ipcMain.handle('pet:move-window', (_event, position) => {
  if (!petWindow || petWindow.isDestroyed()) return;
  const beforeBounds = petWindow.getBounds();
  const beforePetBody = petBodyPositionFromWindowBounds(beforeBounds);
  const requestedPetBody = {
    // 拖动过程以系统屏幕坐标中的“宠物主体位置”为准，不让透明窗口尺寸反向限制宠物主体。
    x: Math.round(position.x),
    y: Math.round(position.y)
  };
  setPetWindowToBodyPosition(requestedPetBody, currentPetBodySize, 'pet-drag-move');
  const afterBounds = petWindow.getBounds();
  const afterPetBody = petBodyPositionFromWindowBounds(afterBounds);
  const display = screen.getDisplayMatching({ x: afterPetBody.x, y: afterPetBody.y, width: currentPetBodySize.width, height: currentPetBodySize.height });
  appendDebugLog('pet-drag-move', {
    beforeWindowBounds: beforeBounds,
    afterWindowBounds: afterBounds,
    beforePetBody,
    afterPetBody,
    requestedPetBody,
    stageOffset: currentStageOffset,
    displayBounds: display.bounds,
    workArea: display.workArea
  });
  repositionFloating('pet-drag-move');
  return { x: afterBounds.x, y: afterBounds.y, petX: afterPetBody.x, petY: afterPetBody.y };
});

ipcMain.handle('pet:save-window-position', () => {
  savePetWindowPosition();
});

ipcMain.handle('pet:set-mouse-events', (_event, enabled, reason = 'renderer') => {
  if (!petWindow || petWindow.isDestroyed()) return;
  windowsRendererWantsInteraction = enabled === true;
  // UI 隐藏或鼠标离开桌宠时，窗口进入穿透状态，避免透明区域阻挡桌面点击。
  if (process.platform === 'win32') {
    updateWindowsPetMouseEvents(`renderer:${reason}`);
  } else {
    setMouseEventsThrough(petWindow, !enabled, `renderer:${reason}`);
  }
});

ipcMain.handle('pet:set-interaction-lock', (_event, locked, reason = 'renderer') => {
  windowsInteractionLocked = locked === true;
  logInteractionDebug('交互锁状态', { locked: windowsInteractionLocked, reason });
  updateWindowsPetMouseEvents(`interaction-lock:${reason}`);
});

ipcMain.handle('pet:preview-size', (_event, size) => {
  const config = getConfig();
  const nextSize = clampNumber(size, config.minSize, config.maxSize, config.size);
  resizePetWindow(nextSize);
  return nextSize;
});

ipcMain.handle('pet:update-render-bounds', (_event, payload) => {
  if (!petWindow || petWindow.isDestroyed()) return null;
  const nextBodySize = normalizePetBodySize({
    width: payload?.width,
    height: payload?.height
  });
  currentPetBodySize = nextBodySize;
  const petBodyPosition = petBodyPositionFromWindowBounds(petWindow.getBounds());
  setPetWindowToBodyPosition(petBodyPosition, currentPetBodySize, payload?.reason || 'render-bounds');
  appendDebugLog('pet-render-bounds', {
    assetId: payload?.assetId,
    assetName: payload?.assetName,
    naturalWidth: payload?.naturalWidth,
    naturalHeight: payload?.naturalHeight,
    contentWidth: payload?.contentWidth,
    contentHeight: payload?.contentHeight,
    safeMargin: payload?.safeMargin,
    bodySize: currentPetBodySize
  });
  return petLayoutContext();
});

ipcMain.handle('floating:show-bubble', (_event, payload) => {
  const config = getConfig();
  return showFloating({
    kind: 'bubble',
    text: String(payload?.text || ''),
    duration: Number(payload?.duration) || 2000,
    bubble: config.bubble
  });
});

ipcMain.handle('floating:toggle-action-menu', (_event, payload) => {
  if (floatingState.visible && floatingState.kind === 'actionMenu') {
    hideFloating('toggle-action-menu-close');
    return { open: false };
  }
  return showFloating({ kind: 'actionMenu', actions: Array.isArray(payload?.actions) ? payload.actions : [] }).then(() => ({ open: true }));
});

ipcMain.handle('floating:hide-action-menu', () => {
  if (floatingState.kind === 'actionMenu') hideFloating('hide-action-menu');
});

ipcMain.handle('floating:reposition', (_event, reason) => {
  repositionFloating(reason || 'renderer-request');
});

ipcMain.handle('floating:action-selected', (_event, actionId) => {
  if (petWindow && !petWindow.isDestroyed()) petWindow.webContents.send('action:play', actionId);
  hideFloating('action-selected');
});

ipcMain.handle('pet:show-context-menu', (event) => {
  const menu = Menu.buildFromTemplate([
    {
      label: `气泡文案：${getConfig().bubbleTextEnabled === false ? '关闭' : '开启'}`,
      type: 'checkbox',
      checked: getConfig().bubbleTextEnabled !== false,
      click: (menuItem) => {
        saveConfig({
          ...getConfig(),
          bubbleTextEnabled: menuItem.checked
        });
      }
    },
    { type: 'separator' },
    {
      label: '退出',
      click: () => quitApp()
    }
  ]);
  const ownerWindow = BrowserWindow.fromWebContents(event.sender);
  menu.popup({ window: ownerWindow });
});

ipcMain.handle('config:update', (_event, patch) => {
  const config = getConfig();
  saveConfig({
    ...config,
    ...patch,
    replies: Array.isArray(patch.replies) ? patch.replies : config.replies,
    idleMessages: Array.isArray(patch.idleMessages) ? patch.idleMessages : config.idleMessages,
    assets: Array.isArray(patch.assets) ? patch.assets : config.assets,
    actions: Array.isArray(patch.actions) ? patch.actions : config.actions,
    schedules: Array.isArray(patch.schedules) ? patch.schedules : config.schedules
  });
  return configForRenderer();
});

ipcMain.handle('release:confirm-current', () => {
  if (!isAuthorMode()) return { ok: false, reason: 'release-mode' };
  return confirmCurrentReleaseConfig();
});

ipcMain.handle('asset:refresh-animations', () => {
  if (!isAuthorMode()) return configForRenderer();
  const config = applyRuntimeGifBindings(getConfig());
  const paths = appPaths();
  writeJson(paths.configPath, config);
  logAnimationPaths(config, '手动刷新动画配置');
  broadcastConfig();
  return configForRenderer();
});

ipcMain.handle('asset:choose-and-add', async () => {
  const result = await dialog.showOpenDialog(panelWindow, {
    title: '选择宠物素材',
    properties: ['openFile', 'multiSelections'],
    filters: [
      {
        name: 'Pet assets',
        extensions: ['webp', 'webm', 'mp4', 'mov', 'gif', 'png']
      }
    ]
  });

  if (result.canceled || !result.filePaths.length) {
    return configForRenderer();
  }

  const paths = appPaths();
  const config = getConfig();
  const added = [];

  for (const filePath of result.filePaths) {
    const ext = path.extname(filePath).toLowerCase();
    if (!SUPPORTED_EXTENSIONS.has(ext)) continue;
    const { id, fileName } = safeAssetName(filePath);
    const destination = path.join(paths.assetsDir, fileName);
    fs.copyFileSync(filePath, destination);
    added.push({
      id,
      name: path.basename(filePath),
      type: ext.slice(1),
      fileName,
      filePath: destination,
      builtIn: false
    });
  }

  if (added.length) {
    saveConfig({
      ...config,
      assets: [...config.assets, ...added]
    });
  }

  return configForRenderer();
});

ipcMain.handle('gif-action:choose-and-add', async () => {
  if (!isAuthorMode()) return configForRenderer();
  const result = await dialog.showOpenDialog(gifPreviewWindow || panelWindow, {
    title: '选择 GIF 动图动作',
    properties: ['openFile'],
    filters: [
      { name: 'GIF 动图', extensions: ['gif'] },
      { name: '动画素材', extensions: ['gif', 'webp', 'webm', 'mp4', 'mov', 'png'] }
    ]
  });

  if (result.canceled || !result.filePaths.length) return configForRenderer();

  const paths = appPaths();
  const config = getConfig();
  const filePath = result.filePaths[0];
  const ext = path.extname(filePath).toLowerCase();
  if (!SUPPORTED_EXTENSIONS.has(ext)) return configForRenderer();

  const { id, fileName } = safeAssetName(filePath);
  const destination = path.join(paths.assetsDir, fileName);
  fs.copyFileSync(filePath, destination);
  const added = {
    id,
    name: path.basename(filePath),
    type: ext.slice(1),
    fileName,
    filePath: destination,
    builtIn: false
  };
  saveConfig({
    ...config,
    assets: [...config.assets, added],
    draftGifActions: [
      ...(config.draftGifActions && config.draftGifActions.length ? config.draftGifActions : config.gifActions),
      {
        fileName,
        name: path.basename(filePath),
        actionType: inferActionType(added),
        trigger: inferActionType(added),
        enabled: true,
        order: (config.draftGifActions?.length || config.gifActions?.length || 0)
      }
    ],
    animationConfirmed: false
  });
  return configForRenderer();
});

ipcMain.handle('asset:delete', (_event, assetId) => {
  const config = getConfig();
  const asset = config.assets.find((item) => item.id === assetId);
  if (!asset || asset.builtIn || asset.id === config.defaultAssetId) return configForRenderer();

  try {
    fs.rmSync(asset.filePath, { force: true });
  } catch {
    // A missing copied file should not block removing the stale record.
  }

  const assets = config.assets.filter((item) => item.id !== assetId);
  const actions = config.actions.map((action) => ({
    ...action,
    assetId: action.assetId === assetId ? config.defaultAssetId : action.assetId
  }));
  saveConfig({ ...config, assets, actions });
  return configForRenderer();
});

app.whenReady().then(() => {
  configureAppMetadata();
  createPetWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createPetWindow();
    }
  });
});

app.on('window-all-closed', (event) => {
  event.preventDefault();
});
