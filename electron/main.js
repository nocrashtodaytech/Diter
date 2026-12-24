'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const devices = require('./core/devices');
const safety = require('./core/safety');
const { probeImage } = require('./core/detect');
const writer = require('./core/writer');
const elevation = require('./core/elevation');
const helperServer = require('./core/helper-server');
const helper = require('./core/helper-client');
const updater = require('./core/updater');
const ventoy = require('./core/ventoy');
const { run, human } = require('./core/util');
const { setLang } = require('./core/i18n');
const pkg = require('../package.json');

let win = null;

/* ---------- 预挂载镜像（root 助手无 GUI 会话，hdiutil attach 会被拒） ---------- */
// jobId -> { devEntry, mountPoint, mountPoints }
const pendingMounts = new Map();
// jobId -> 临时镜像路径（硬链接/复制到 /tmp 供 root 助手读取，写完清理）
const preparedImages = new Map();

/** 是否需要为镜像文件预挂载（.app 安装器无需挂载） */
function needsMount(imagePath, imageInfo) {
  if (!imagePath || /\.app$/i.test(imagePath)) return false;
  const os = imageInfo?.target?.os;
  return os === 'windows' || os === 'macos';
}

/** 在主进程（用户 GUI 会话）挂载镜像，返回挂载信息 */
async function preMount(imagePath) {
  const darwin = require('./core/engines/darwin');
  const m = await darwin.mountImage(imagePath);
  if (!m || !m.mountPoints.length) {
    throw new Error('挂载镜像失败：系统未能提供挂载点，请确认镜像文件完整。');
  }
  return {
    mountPoint: m.mountPoints[m.mountPoints.length - 1],
    mountPoints: m.mountPoints,
    devEntry: m.devEntry,
  };
}

/** 任务结束后卸载预挂载的镜像 */
async function detachPreMounted(m) {
  if (!m) return;
  const target = m.devEntry || m.mountPoint;
  try {
    await run('hdiutil', ['detach', target, '-force'], { timeout: 60000 });
  } catch {
    // 静默失败：用户可手动推出
  }
}

/** root 助手读 Downloads/Desktop/Documents 下的镜像会被 macOS TCC 拦截（EPERM），
 *  即使 root 也会被拒 —— 这正是「无法写入」的根因。解法：把镜像硬链接（或复制）
 *  到 /tmp（root 助手已验证可读写），任务终结后再清理。返回临时路径；失败返回 null。 */
function prepareImageForHelper(imagePath) {
  if (!imagePath || process.platform !== 'darwin') return null;
  try {
    const ext = path.extname(imagePath) || '.img';
    const dst = path.join('/tmp', `diter-img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`);
    try {
      fs.linkSync(imagePath, dst); // 同卷硬链接：瞬间完成、零额外空间
    } catch {
      fs.copyFileSync(imagePath, dst); // 跨卷等失败则复制
    }
    return dst;
  } catch {
    return null;
  }
}

function createWindow() {
  const isMac = process.platform === 'darwin';
  currentWinSize = getWinSize();
  const sz = WIN_SIZES[currentWinSize] || WIN_SIZES.big;
  win = new BrowserWindow({
    width: sz.width,
    height: sz.height,
    minWidth: sz.minW,
    minHeight: sz.minH,
  // macOS 毛玻璃：vibrancy('under-window') 让窗口透出桌面模糊。
  // 注意：transparent:true 会禁用 vibrancy（Electron 已知行为），所以这里不设 transparent，
  // 只用全透明 backgroundColor 让 vibrancy 层透出来。
  transparent: false,
  backgroundColor: isMac ? '#00000000' : '#f4f4f6',
  vibrancy: isMac ? 'under-window' : undefined,
  visualEffectState: 'active',
    show: false,
    title: 'Diter',
    titleBarStyle: isMac ? 'hiddenInset' : 'default',
    trafficLightPosition: isMac ? { x: 16, y: 15 } : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  });

  win.loadFile(path.join(__dirname, '..', 'dist', 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => {
    win = null;
  });

  // 禁止在应用内导航到外部页面，外链走系统浏览器
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  // 阻止拖放文件触发页面导航（否则拖入镜像会导致 renderer 跳转到 file:// 并丢失状态）
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

/** 把事件广播给当前窗口（本地写入或助手回传的统一出口） */
function broadcast(e) {
  if (win && !win.isDestroyed()) {
    win.webContents.send('diter:event', e);
  }
}

/* ----------------------------- 菜单 / 语言 ----------------------------- */

const configPath = () => path.join(app.getPath('userData'), 'config.json');

const LANGS = ['zh', 'zh-TW', 'en', 'ko', 'ru', 'ar'];
const APPEARANCES = ['light', 'dark', 'system'];

function loadConfig() {
  try {
    const c = JSON.parse(fs.readFileSync(configPath(), 'utf8'));
    return c && typeof c === 'object' ? c : {};
  } catch {}
  return {};
}

function saveConfig(patch) {
  const c = loadConfig();
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) delete c[k];
    else c[k] = v;
  }
  try {
    fs.mkdirSync(path.dirname(configPath()), { recursive: true });
    fs.writeFileSync(configPath(), JSON.stringify(c, null, 2));
  } catch {}
}

function loadLanguage() {
  const c = loadConfig();
  return LANGS.includes(c.language) ? c.language : 'en';
}

function loadAppearance() {
  const c = loadConfig();
  return APPEARANCES.includes(c.appearance) ? c.appearance : 'system';
}

function sendToWin(channel) {
  if (win && !win.isDestroyed()) win.webContents.send(channel);
}

/* ----------------------------- 菜单标签多语言 ----------------------------- */
const MENU = {
  aboutDiter: { zh: '关于 Diter', 'zh-TW': '關於 Diter', en: 'About Diter', ko: 'Diter 정보', ru: 'О Diter', ar: 'حول Diter' },
  checkUpdate: { zh: '检查更新…', 'zh-TW': '檢查更新…', en: 'Check for Updates…', ko: '업데이트 확인…', ru: 'Проверить обновления…', ar: 'التحقق من التحديثات…' },
  settings: { zh: '设置…', 'zh-TW': '設定…', en: 'Settings…', ko: '설정…', ru: 'Настройки…', ar: 'الإعدادات…' },
  hideDiter: { zh: '隐藏 Diter', 'zh-TW': '隱藏 Diter', en: 'Hide Diter', ko: 'Diter 숨기기', ru: 'Скрыть Diter', ar: 'إخفاء Diter' },
  hideOthers: { zh: '隐藏其他', 'zh-TW': '隱藏其他', en: 'Hide Others', ko: '기타 숨기기', ru: 'Скрыть остальные', ar: 'إخفاء الآخرين' },
  showAll: { zh: '全部显示', 'zh-TW': '全部顯示', en: 'Show All', ko: '모두 보기', ru: 'Показать все', ar: 'إظهار الكل' },
  quitDiter: { zh: '退出 Diter', 'zh-TW': '退出 Diter', en: 'Quit Diter', ko: 'Diter 종료', ru: 'Выйти из Diter', ar: 'الخروج من Diter' },
  file: { zh: '文件', 'zh-TW': '檔案', en: 'File', ko: '파일', ru: 'Файл', ar: 'ملف' },
  quit: { zh: '退出', 'zh-TW': '退出', en: 'Exit', ko: '종료', ru: 'Выход', ar: 'خروج' },
  help: { zh: '帮助', 'zh-TW': '說明', en: 'Help', ko: '도움말', ru: 'Справка', ar: 'تعليمات' },
  history: { zh: '历史记录…', 'zh-TW': '歷史記錄…', en: 'History…', ko: '기록…', ru: 'История…', ar: 'السجل…' },
  edit: { zh: '编辑', 'zh-TW': '編輯', en: 'Edit', ko: '편집', ru: 'Правка', ar: 'تحرير' },
  undo: { zh: '撤销', 'zh-TW': '復原', en: 'Undo', ko: '실행 취소', ru: 'Отменить', ar: 'تراجع' },
  redo: { zh: '重做', 'zh-TW': '重做', en: 'Redo', ko: '다시 실행', ru: 'Повторить', ar: 'إعادة' },
  cut: { zh: '剪切', 'zh-TW': '剪下', en: 'Cut', ko: '잘라내기', ru: 'Вырезать', ar: 'قص' },
  copy: { zh: '复制', 'zh-TW': '複製', en: 'Copy', ko: '복사', ru: 'Копировать', ar: 'نسخ' },
  paste: { zh: '粘贴', 'zh-TW': '貼上', en: 'Paste', ko: '붙여넣기', ru: 'Вставить', ar: 'لصق' },
  selectAll: { zh: '全选', 'zh-TW': '全選', en: 'Select All', ko: '모두 선택', ru: 'Выбрать всё', ar: 'تحديد الكل' },
  window: { zh: '窗口', 'zh-TW': '視窗', en: 'Window', ko: '창', ru: 'Окно', ar: 'نافذة' },
  sizeBig: { zh: '大窗口', 'zh-TW': '大視窗', en: 'Big Size', ko: '큰 창', ru: 'Большое окно', ar: 'نافذة كبيرة' },
  sizeMid: { zh: '中等大小', 'zh-TW': '中等大小', en: 'Mid Size', ko: '중간 창', ru: 'Среднее окно', ar: 'نافذة متوسطة' },
  sizeMini: { zh: '小窗口', 'zh-TW': '小視窗', en: 'Mini Size', ko: '작은 창', ru: 'Маленькое окно', ar: 'نافذة صغيرة' },
  feedback: { zh: '反馈', 'zh-TW': '回饋', en: 'Feedback', ko: '피드백', ru: 'Обратная связь', ar: 'ملاحظات' },
  reportIssue: { zh: '报告问题', 'zh-TW': '回報問題', en: 'Report an Issue', ko: '문제 보고', ru: 'Сообщить о проблеме', ar: 'الإبلاغ عن مشكلة' },
};

const M = (key, lang) => (MENU[key] && (MENU[key][lang] || MENU[key].en)) || key;

/* ----------------------------- 窗口三档大小 ----------------------------- */
// Big = 完整界面（默认），Mid = Etcher 式三步，Mini = Win32DiskImager 式长条
const WIN_SIZES = {
  big: { width: 1040, height: 700, minW: 860, minH: 600 },
  mid: { width: 760, height: 540, minW: 640, minH: 460 },
  mini: { width: 620, height: 220, minW: 520, minH: 180 },
};

let currentWinSize = 'big';

function getWinSize() {
  const c = loadConfig();
  return WIN_SIZES[c.winSize] ? c.winSize : 'big';
}

function applyWinSize(s) {
  if (!WIN_SIZES[s]) return;
  currentWinSize = s;
  saveConfig({ winSize: s });
  const sz = WIN_SIZES[s];
  if (win && !win.isDestroyed()) {
    win.setMinimumSize(sz.minW, sz.minH);
    win.setSize(sz.width, sz.height, true);
    win.center();
    win.webContents.send('diter:win-size', s);
  }
  buildMenu(loadLanguage());
}

/** 应用菜单：macOS 在系统菜单栏，Windows/Linux 在窗口顶部菜单栏 */
function buildMenu(lang) {
  const isMac = process.platform === 'darwin';
  const openSettings = () => sendToWin('diter:open-settings');
  const openAbout = () => sendToWin('diter:open-about');
  const openUpdate = () => sendToWin('diter:open-update');
  const openHistory = () => sendToWin('diter:open-history');
  const openFeedback = () => shell.openExternal('https://github.com/nocrashtodaytech/Diter/issues/new');

  const template = [
    ...(isMac
      ? [
          {
            label: 'Diter',
            submenu: [
              { label: M('aboutDiter', lang), click: openAbout },
              { label: M('checkUpdate', lang), click: openUpdate },
              { type: 'separator' },
              { label: M('settings', lang), accelerator: 'CmdOrCtrl+,', click: openSettings },
              { label: M('history', lang), click: openHistory },
              { type: 'separator' },
              { role: 'hide', label: M('hideDiter', lang) },
              { role: 'hideOthers', label: M('hideOthers', lang) },
              { role: 'unhide', label: M('showAll', lang) },
              { type: 'separator' },
              { role: 'quit', label: M('quitDiter', lang) },
            ],
          },
        ]
      : [
          {
            label: M('file', lang),
            submenu: [
              { label: M('settings', lang), accelerator: 'CmdOrCtrl+,', click: openSettings },
              { label: M('history', lang), click: openHistory },
              { label: M('aboutDiter', lang), click: openAbout },
              { label: M('checkUpdate', lang), click: openUpdate },
              { type: 'separator' },
              { role: 'quit', label: M('quit', lang) },
            ],
          },
        ]),
    // 编辑菜单：撤销 / 剪切 / 复制 / 粘贴 / 全选
    {
      label: M('edit', lang),
      submenu: [
        { role: 'undo', label: M('undo', lang) },
        { role: 'redo', label: M('redo', lang) },
        { type: 'separator' },
        { role: 'cut', label: M('cut', lang) },
        { role: 'copy', label: M('copy', lang) },
        { role: 'paste', label: M('paste', lang) },
        { role: 'selectAll', label: M('selectAll', lang) },
      ],
    },
    // 窗口菜单：三档大小
    {
      label: M('window', lang),
      submenu: [
        { label: M('sizeBig', lang), type: 'radio', checked: currentWinSize === 'big', click: () => applyWinSize('big') },
        { label: M('sizeMid', lang), type: 'radio', checked: currentWinSize === 'mid', click: () => applyWinSize('mid') },
        { label: M('sizeMini', lang), type: 'radio', checked: currentWinSize === 'mini', click: () => applyWinSize('mini') },
      ],
    },
    // 反馈菜单：跳 GitHub issue
    {
      label: M('feedback', lang),
      submenu: [{ label: M('reportIssue', lang), click: openFeedback }],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// 本地（主进程内）执行的写入任务 id —— cancel 时要区分走 writer 还是 helper
const localJobs = new Set();

/* ----------------------------- 任务历史 / 日志 ----------------------------- */

const jobLogs = new Map(); // jobId -> { lines: string[] }
const HISTORY_FILE = () => path.join(app.getPath('userData'), 'history.json');
const LOGS_DIR = () => path.join(app.getPath('userData'), 'logs');

function logLine(e) {
  const ts = new Date().toISOString().replace('T', ' ').slice(0, 19);
  switch (e.kind) {
    case 'phase':
      return `${ts} [${e.phase || '阶段'}] ${e.message || ''}`;
    case 'progress':
      return `${ts} [${e.phase || '进度'}] ${Math.round((e.pct || 0) * 100)}% ${e.message || ''}`;
    case 'log':
      return `${ts} [信息] ${e.message || ''}`;
    case 'error':
      return `${ts} [错误] ${e.error?.code || 'UNKNOWN'} ${e.error?.message || ''}`;
    case 'done':
      return `${ts} [完成]`;
    case 'cancelled':
      return `${ts} [已取消]`;
    default:
      return '';
  }
}

/** 生成诊断日志头：时间、应用/系统版本、CPU/内存、镜像、设备、引擎、选项，
 *  让用户在写入失败时能据此判断「是镜像的问题还是 U 盘的问题」，也可直接发给开发者定位。 */
function buildLogHeader(meta) {
  const L = [];
  L.push('========== Diter 诊断日志 ==========');
  L.push(`时间: ${new Date().toString()}`);
  L.push(`应用版本: ${pkg.version} (Electron ${process.versions.electron})`);
  L.push(`系统: ${os.type()} ${os.release()} · ${process.platform}/${process.arch}${os.version ? ' · ' + os.version() : ''}`);
  try {
    const cpus = os.cpus();
    if (cpus.length) L.push(`CPU: ${cpus.length} 核${cpus[0] && cpus[0].model ? ' · ' + cpus[0].model.trim() : ''}`);
    L.push(`内存: ${Math.round(os.totalmem() / 1024 / 1024 / 1024)} GB`);
  } catch {}
  if (meta?.imagePath || meta?.imageInfo) {
    const img = meta.imageInfo || {};
    const name = img.fileName || (meta.imagePath ? path.basename(meta.imagePath) : '');
    const osLabel = img.target?.osLabel ? `${img.target.osLabel}${img.target.version ? ' ' + img.target.version : ''}` : '';
    L.push(`镜像: ${name}${osLabel ? ' (' + osLabel + ')' : ''}`);
    if (meta.imagePath) L.push(`  路径: ${meta.imagePath}`);
    if (img.size) L.push(`  大小: ${human(img.size)}`);
    if (img.kind) L.push(`  类型: ${img.kind}`);
    if (img.target?.archLabel) L.push(`  架构: ${img.target.archLabel}`);
  }
  if (meta?.device) {
    const d = meta.device;
    L.push(`目标设备: ${d.name || ''} (${d.id || ''})`);
    L.push(`  节点: ${d.node || ''} · 容量: ${d.size ? human(d.size) : '?'} · 总线: ${d.bus || '?'} · 可移动: ${d.removable ? '是' : '否'}`);
    if (d.partitionScheme) L.push(`  分区表: ${d.partitionScheme}`);
    if (d.serial) L.push(`  序列号: ${d.serial}`);
  }
  if (meta?.targetPath) L.push(`输出文件: ${meta.targetPath}`);
  if (meta?.engine) L.push(`引擎: ${meta.engine}`);
  if (meta?.options) {
    const o = meta.options;
    L.push(`选项: 校验=${o.verify ? '是' : '否'} 持久化=${o.persistence ? '是' : '否'} 线程=${o.threads ?? 'auto'}${o.allowUnknownBus ? ' 允许未知总线' : ''}${o.method ? ' 方式=' + o.method : ''}`);
  }
  L.push('====================================');
  return L;
}

function typeFromResult(e) {
  const m = e?.result?.mode;
  if (m === 'erase') return 'erase';
  if (m === 'backup') return 'backup';
  return 'write';
}

/** 任务终结时把完整日志落盘，并写入历史记录（最多保留 50 条） */
function saveHistory(e, rec) {
  try {
    fs.mkdirSync(LOGS_DIR(), { recursive: true });
    const logFile = path.join(LOGS_DIR(), `${Date.now()}-${(e.jobId || 'x').slice(0, 8)}.log`);
    fs.writeFileSync(logFile, rec.lines.join('\n') + '\n');

    let hist = [];
    try {
      hist = JSON.parse(fs.readFileSync(HISTORY_FILE(), 'utf8'));
      if (!Array.isArray(hist)) hist = [];
    } catch {}
    hist.unshift({
      id: e.jobId,
      time: Date.now(),
      type: typeFromResult(e),
      result: e.kind === 'done' ? 'success' : e.kind === 'cancelled' ? 'cancelled' : 'error',
      error: e.kind === 'error' ? e.error?.message || e.error?.code || '' : '',
      logFile,
    });
    fs.writeFileSync(HISTORY_FILE(), JSON.stringify(hist.slice(0, 50), null, 2));
  } catch {}
}

/** 统一事件出口：收集日志、任务终结时清理本地任务记录并卸载预挂载的镜像 */
function onAnyEvent(e) {
  if (e?.jobId) {
    let rec = jobLogs.get(e.jobId);
    if (!rec) {
      rec = { lines: [] };
      jobLogs.set(e.jobId, rec);
    }
    if (e.kind === 'meta') {
      // 诊断日志头：unshift 保证始终位于日志最前
      rec.lines.unshift(...buildLogHeader(e.meta));
    } else {
      const line = logLine(e);
      if (line) rec.lines.push(line);
    }
    if (e.kind === 'done' || e.kind === 'error' || e.kind === 'cancelled') {
      saveHistory(e, rec);
      jobLogs.delete(e.jobId);
    }
  }
  if (e?.jobId && (e.kind === 'done' || e.kind === 'error' || e.kind === 'cancelled')) {
    localJobs.delete(e.jobId);
    const m = pendingMounts.get(e.jobId);
    if (m) {
      pendingMounts.delete(e.jobId);
      detachPreMounted(m);
    }
    const tmp = preparedImages.get(e.jobId);
    if (tmp) {
      preparedImages.delete(e.jobId);
      try { fs.unlinkSync(tmp); } catch {}
    }
  }
  broadcast(e);
}

app.setName('Diter');

if (elevation.isHelper()) {
  /* ---------- 提权助手：headless，无窗口，只跑 socket server ---------- */
  app.whenReady().then(() => {
    if (app.dock) app.dock.hide();
    helperServer.startServer();
  });
  app.on('window-all-closed', () => {});
} else {
  /* ---------- 主窗口：普通用户态 UI ---------- */
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
  } else {
    app.on('second-instance', () => {
      if (win) {
        if (win.isMinimized()) win.restore();
        win.focus();
      }
    });

    app.whenReady().then(() => {
      nativeTheme.themeSource = loadAppearance();
      setLang(loadLanguage());
      buildMenu(loadLanguage());
      createWindow();
      helper.setEventHandler(onAnyEvent);

      // 启动后延迟自动检查更新：有新版本则通知前端弹出更新面板
      setTimeout(() => {
        updater
          .check()
          .then((info) => {
            if (info && info.hasUpdate && win && !win.isDestroyed()) {
              win.webContents.send('diter:update-available', info);
            }
          })
          .catch(() => {});
      }, 8000);

      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
      });
    });

    app.on('window-all-closed', () => {
      if (process.platform !== 'darwin') app.quit();
    });

    app.on('before-quit', () => {
      // 退出前清掉预挂载的镜像
      for (const m of pendingMounts.values()) detachPreMounted(m);
      pendingMounts.clear();
      helper.shutdown();
    });
  }
}

/* ----------------------------- IPC ----------------------------- */

// 爱发电捐助链接
const DONATE_URL = 'https://afdian.com/order/create?user_id=8a2e6fc6768411f1ac655254001e7c00&remark=&affiliate_code=';

ipcMain.handle('diter:boot', async () => ({
  version: pkg.version,
  platform: process.platform,
  arch: process.arch,
  elevated: (await elevation.isElevated()) || (await helper.ping()),
  elevatedByArg: elevation.isHelper(),
  electron: process.versions.electron,
  language: loadLanguage(),
  appearance: loadAppearance(),
  showDonate: loadConfig().donatePromptedVersion !== pkg.version,
  winSize: currentWinSize || getWinSize(),
}));

// 记录「当前版本已提示过捐助」——每个新版本只在首次启动时弹一次
ipcMain.handle('diter:donate-prompted', () => {
  saveConfig({ donatePromptedVersion: pkg.version });
});

// 打开爱发电捐助链接
ipcMain.handle('diter:open-donate', () => {
  shell.openExternal(DONATE_URL);
});

ipcMain.handle('diter:get-language', () => loadLanguage());

ipcMain.handle('diter:set-language', (_e, lang, opts) => {
  const l = LANGS.includes(lang) ? lang : 'en';
  // 选择语言即持久化，下次启动（含更新后）沿用用户选择
  saveConfig({ language: l });
  setLang(l);
  buildMenu(l);
  return l;
});

ipcMain.handle('diter:get-appearance', () => loadAppearance());

ipcMain.handle('diter:set-appearance', (_e, a) => {
  const v = APPEARANCES.includes(a) ? a : 'system';
  nativeTheme.themeSource = v;
  saveConfig({ appearance: v });
  return v;
});

ipcMain.handle('diter:get-settings', () => {
  const c = loadConfig();
  return {
    appearance: loadAppearance(),
    defaultLanguage: typeof c.language === 'string' && LANGS.includes(c.language),
  };
});

// 用户手动解锁的设备集合（输入系统密码后解锁，会话级，重启后失效）
const unlockedDevices = new Set();

ipcMain.handle('diter:devices', async (_e, opts = {}) => {
  return devices.list({
    imageSize: opts.imageSize || 0,
    allowUnknownBus: !!opts.allowUnknownBus,
    unlockedIds: [...unlockedDevices],
  });
});

ipcMain.handle('diter:unlock-device', async (_e, deviceId) => {
  if (!deviceId) throw new Error('缺少设备标识');
  // 解锁需要管理员授权：先确保提权助手可用（弹出系统密码框）
  let hasHelper = await helper.ping();
  if (!hasHelper) {
    hasHelper = await ensureHelper();
    if (!hasHelper) throw new Error('需要管理员授权才能解锁磁盘，请先输入系统密码');
  }
  unlockedDevices.add(deviceId);
  return { ok: true };
});

ipcMain.handle('diter:pick-image', async () => {
  const res = await dialog.showOpenDialog(win, {
    title: '选择系统镜像',
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: '系统镜像', extensions: ['iso', 'img', 'dmg', 'cdr', 'app', 'raw', 'bin'] },
      { name: '全部文件', extensions: ['*'] },
    ],
  });
  if (res.canceled || !res.filePaths.length) return [];
  return res.filePaths;
});

ipcMain.handle('diter:probe', async (_e, imagePath) => {
  try {
    const st = fs.statSync(imagePath);
    if (!st.isFile()) {
      // .app 安装器
      return {
        ok: true,
        path: imagePath,
        fileName: path.basename(imagePath),
        size: dirSize(imagePath),
        label: path.basename(imagePath).replace(/\.app$/, ''),
        kind: 'app',
        structures: {},
        target: { os: 'macos', osLabel: 'macOS', version: 'macOS 安装器', arch: 'universal', archLabel: '通用', confidence: 0.98, evidence: ['Install macOS.app'] },
        hasUefiBoot: true,
        hasBiosBoot: false,
        recommended: { scheme: 'gpt', filesystem: 'hfs+', bootMode: 'mac', note: '调用安装器自带 createinstallmedia' },
      };
    }
    return probeImage(imagePath);
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('diter:start', async (_e, payload) => {
  const isWindowsImage = payload?.imageInfo?.target?.os === 'windows';
  // 注入解锁标志：已解锁的设备在 helper 重新校验时同样放行
  payload.options = { ...(payload.options || {}), unlocked: unlockedDevices.has(payload?.device?.id) };
  // 写盘必须 root 助手：不可用时自动重新授权（弹一次密码框），失败则明确报错
  let hasHelper = await helper.ping();
  if (!hasHelper) {
    hasHelper = await ensureHelper();
    if (!hasHelper) throw new Error('需要管理员授权才能写入磁盘，请先点击右上角「需要授权」');
  }

  // 预挂载：root 助手无 GUI 会话，无法 hdiutil attach；需要挂载的镜像在主进程先挂好
  let pre = null;
  if (hasHelper && needsMount(payload.imagePath, payload.imageInfo)) {
    try {
      pre = await preMount(payload.imagePath);
    } catch (err) {
      throw new Error('无法读取镜像：' + err.message);
    }
  }

  /* Windows 镜像 → 混合执行：
   * macOS 对可移动宗卷有 TCC 隐私保护，root 后台进程无法弹授权框、文件级写入会被
   * 静默拒绝（EPERM）。因此：分区/格式化（磁盘管理操作）委托 root 助手，
   * 文件拷贝（读 ISO + 写 U 盘挂载点）留在主进程用户会话 —— TCC 需要时能正常弹框。 */
  if (hasHelper && isWindowsImage) {
    let started;
    try {
      started = await writer.start({
        ...payload,
        preMounted: pre,
        rootOps: { format: (args) => helper.format(args) },
        emit: onAnyEvent,
      });
    } catch (e) {
      if (pre) detachPreMounted(pre);
      throw e;
    }
    if (started?.jobId) {
      localJobs.add(started.jobId);
      if (pre) pendingMounts.set(started.jobId, pre);
    }
    return started;
  }

  // 其余镜像：整段委托给 root 助手执行。
  // root 助手读 Downloads/Desktop/Documents 下的镜像会被 macOS TCC 拦（EPERM），
  // 故先把镜像硬链接/复制到 /tmp（助手可访问），任务终结后再清理。
  if (hasHelper) {
    let started;
    let tempImage = null;
    try {
      tempImage = prepareImageForHelper(payload.imagePath);
      const helperPayload = { ...payload, lang: loadLanguage() };
      if (tempImage) helperPayload.imagePath = tempImage;
      started = await helper.start(pre ? { ...helperPayload, preMounted: pre } : helperPayload);
    } catch (e) {
      if (tempImage) { try { fs.unlinkSync(tempImage); } catch {} }
      if (pre) detachPreMounted(pre);
      throw e;
    }
    if (pre && started?.jobId) pendingMounts.set(started.jobId, pre);
    if (tempImage && started?.jobId) preparedImages.set(started.jobId, tempImage);
    return started;
  }

  // 无助手（未提权）：本地执行（无权限的操作会失败并给出明确提示）
  return writer.start({ ...payload, emit: onAnyEvent });
});

ipcMain.handle('diter:cancel', async (_e, jobId) => {
  // 本地（混合模式）任务在主进程的 writer 里，不走助手
  if (localJobs.has(jobId)) {
    return writer.cancel(jobId);
  }
  if (await helper.ping()) {
    return helper.cancel(jobId);
  }
  return writer.cancel(jobId);
});

ipcMain.handle('diter:eject', async (_e, deviceId) => {
  if (await helper.ping()) {
    return helper.eject(deviceId);
  }
  return writer.eject(deviceId);
});

/* ----------------------------- 磁盘工具：擦除 / 备份 ----------------------------- */

ipcMain.handle('diter:pick-save', async (_e, { defaultName } = {}) => {
  const res = await dialog.showSaveDialog(win, {
    title: '保存磁盘镜像',
    defaultPath: defaultName || 'disk-backup.img',
    filters: [
      { name: '磁盘镜像', extensions: ['img', 'raw', 'bin'] },
      { name: '全部文件', extensions: ['*'] },
    ],
  });
  if (res.canceled || !res.filePath) return null;
  return res.filePath;
});

ipcMain.handle('diter:erase', async (_e, payload) => {
  let hasHelper = await helper.ping();
  if (!hasHelper) {
    hasHelper = await ensureHelper();
    if (!hasHelper) throw new Error('需要管理员授权才能擦除磁盘，请先点击右上角「需要授权」');
  }
  return helper.erase({ ...payload, lang: loadLanguage() });
});

ipcMain.handle('diter:backup', async (_e, payload) => {
  let hasHelper = await helper.ping();
  if (!hasHelper) {
    hasHelper = await ensureHelper();
    if (!hasHelper) throw new Error('需要管理员授权才能备份磁盘，请先点击右上角「需要授权」');
  }
  return helper.backup({ ...payload, lang: loadLanguage() });
});

ipcMain.handle('diter:elevate', async () => {
  // 若助手已在运行（例如上次授权残留），直接返回成功
  if (await helper.ping()) return { ok: true };

  // 发起提权（fire-and-forget），随后轮询确认助手就绪
  elevation.relaunchElevated();

  for (let i = 0; i < 120; i++) {
    if (await helper.ping()) return { ok: true };
    // osascript 已退出且报错（用户取消 / 启动失败）→ 立即回传原因
    const err = elevation.lastElevationError();
    if (err) return { ok: false, message: humanizeElevationError(err) };
    await new Promise((r) => setTimeout(r, 500));
  }
  // 超时：读取助手日志辅助排查
  const log = readHelperLog();
  return { ok: false, message: '授权超时，请重试' + (log ? `（${log}）` : '') };
});

ipcMain.handle('diter:assert-writable', async (_e, { device, imageSize, allowUnknownBus }) => {
  try {
    safety.assertWritable(device, imageSize, { allowUnknownBus });
    return { ok: true };
  } catch (e) {
    return { ok: false, message: e.message, verdict: e.verdict };
  }
});
// 查看/导出诊断日志需要管理员授权（日志含设备序列号、镜像路径、系统信息等隐私）
let logAccessGranted = false;
ipcMain.handle('diter:authorize-log-access', async () => {
  const ok = process.platform === 'win32' ? await ensureHelper() : await elevation.authenticate();
  if (ok) logAccessGranted = true;
  return { ok, message: ok ? '' : (process.platform === 'win32' ? '需要管理员授权才能查看日志' : '需要系统密码授权才能查看日志') };
});

ipcMain.handle('diter:reveal', async (_e, p) => {
  if (!logAccessGranted) return { needAuth: true };
  shell.showItemInFolder(p);
  return { needAuth: false };
});
ipcMain.handle('diter:read-log', async (_e, p) => {
  if (!logAccessGranted) return { ok: false, needAuth: true };
  try {
    const content = fs.readFileSync(p, 'utf8');
    return { ok: true, content: content.slice(-20000) };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

/* ----------------------------- Ventoy 多镜像启动盘 ----------------------------- */

ipcMain.handle('diter:detect-ventoy', async (_e, deviceId) => {
  try {
    const res = await devices.list({ imageSize: 0 });
    const dev = (res.devices || []).find((d) => d.id === deviceId);
    if (!dev) return { isVentoy: false, error: '未找到设备' };
    return ventoy.detect(dev);
  } catch (e) {
    return { isVentoy: false, error: e.message };
  }
});

ipcMain.handle('diter:copy-to-ventoy', async (_e, { deviceId, imagePaths }) => {
  const res = await devices.list({ imageSize: 0 });
  const dev = (res.devices || []).find((d) => d.id === deviceId);
  if (!dev) throw new Error('未找到设备');
  return ventoy.copyImages(dev, imagePaths || [], () => {});
});

ipcMain.handle('diter:get-history', () => {
  try {
    const hist = JSON.parse(fs.readFileSync(HISTORY_FILE(), 'utf8'));
    return Array.isArray(hist) ? hist : [];
  } catch {
    return [];
  }
});
ipcMain.handle('diter:open-external', async (_e, url) => {
  if (typeof url === 'string' && /^https?:\/\//i.test(url)) shell.openExternal(url);
});

// 打开 macOS「完全磁盘访问权限」设置页（写盘被 TCC 拦截时引导用户授权）
ipcMain.handle('diter:open-tcc-settings', () => {
  if (process.platform === 'darwin') {
    shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles');
  }
});

/* ----------------------------- 检查更新 ----------------------------- */

// 更新全局状态（主进程单例维护）：前端面板关闭/重开都能恢复进度，避免重复下载
const updateState = {
  status: 'idle', // idle | checking | available | no-update | downloading | installing | done | error
  info: null, // UpdateInfo
  progress: null, // { phase, pct, received, total, source?, sources? }
  error: null,
  result: null, // { mode, message }
};

function sendUpdateProgress(p) {
  updateState.progress = p;
  if (win && !win.isDestroyed()) win.webContents.send('diter:update-progress', p);
}

ipcMain.handle('diter:get-update-state', () => ({
  status: updateState.status,
  info: updateState.info,
  progress: updateState.progress,
  error: updateState.error,
  result: updateState.result,
}));

ipcMain.handle('diter:check-update', async () => {
  // 正在下载/安装/已完成：直接返回当前状态，不重新检查（避免「再点检查更新就重新下载」）
  if (['downloading', 'installing', 'done'].includes(updateState.status)) {
    return {
      ok: true,
      hasUpdate: true,
      inProgress: true,
      state: {
        status: updateState.status,
        progress: updateState.progress,
        info: updateState.info,
        result: updateState.result,
        error: updateState.error,
      },
    };
  }
  updateState.status = 'checking';
  try {
    const info = await updater.check();
    updateState.info = info;
    updateState.status = info.hasUpdate ? 'available' : 'no-update';
    return info;
  } catch (e) {
    updateState.status = 'idle';
    return { ok: false, hasUpdate: false, error: e.message };
  }
});

// 下载完成后的安装/重启确认：由主进程弹窗，前端面板即使关闭也能触发安装
async function promptInstall(r) {
  if (r.mode === 'restart') {
    const parent = win && !win.isDestroyed() ? win : undefined;
    const res = await dialog.showMessageBox(parent, {
      type: 'info',
      title: '更新已就绪',
      message: '新版本已安装完成，重启 Diter 后生效。',
      detail: '你可以立即重启，或继续使用当前版本，下次启动即为新版本。',
      buttons: ['立即重启', '稍后'],
      defaultId: 0,
      cancelId: 1,
    });
    if (res.response === 0) {
      app.relaunch();
      app.quit();
    }
  } else if (r.mode === 'quit') {
    app.quit();
  }
  // manual / 其他：Linux 等平台，前端展示「已下载，请手动安装」，这里不弹窗
}

ipcMain.handle('diter:download-update', async (_e, asset) => {
  if (updateState.status === 'downloading' || updateState.status === 'installing') {
    return { ok: true, alreadyInProgress: true };
  }
  if (!asset || !asset.url) return { ok: false, error: '未找到可下载的安装包' };
  updateState.status = 'downloading';
  updateState.error = null;
  updateState.result = null;
  sendUpdateProgress({ phase: 'downloading', pct: 0, received: 0, total: asset.size || 0 });
  // 后台静默下载 + 安装：不阻塞前端，用户可隐藏更新面板继续工作
  (async () => {
    try {
      const r = await updater.downloadAndInstall(asset, (p) => sendUpdateProgress(p));
      updateState.status = 'done';
      updateState.result = r;
      if (win && !win.isDestroyed()) win.webContents.send('diter:update-done', r);
      await promptInstall(r);
    } catch (e) {
      updateState.status = 'error';
      updateState.error = e.message || '更新失败';
      if (win && !win.isDestroyed()) win.webContents.send('diter:update-error', { message: updateState.error });
    }
  })();
  return { ok: true, started: true };
});

ipcMain.handle('diter:finish-update', (_e, mode) => {
  setTimeout(() => {
    if (mode === 'restart') app.relaunch();
    app.quit();
  }, 900);
});

function dirSize(dir) {
  let total = 0;
  try {
    for (const n of fs.readdirSync(dir)) {
      const full = path.join(dir, n);
      const st = fs.statSync(full);
      total += st.isDirectory() ? dirSize(full) : st.size;
    }
  } catch {}
  return total;
}

/** 把 osascript 的报错翻译成可读中文 */
function humanizeElevationError(raw) {
  const s = String(raw || '');
  if (/-128\b|user cancel|canceled|cancelled/i.test(s)) return '已取消授权';
  if (/not authorized|denied|permission/i.test(s)) return '未获得管理员授权，请确认输入了正确的管理员密码';
  if (/execution error|error -/i.test(s)) return s.replace(/\s+/g, ' ').slice(0, 160);
  return s.slice(0, 160) || '授权失败，请重试';
}

/** 读取助手启动日志（诊断用） */
function readHelperLog() {
  try {
    const s = fs.readFileSync('/tmp/diter-helper.log', 'utf8').trim();
    return s.split('\n').pop() || '';
  } catch {
    return '';
  }
}

/** 确保 root 助手可用：ping 成功直接返回；否则发起授权并轮询（弹一次密码框）。
 *  写盘任务必须 root，若助手已死（如被 osascript 超时回收），这里自动重新拉起，
 *  避免任务回落到非 root 主进程、打开 /dev/rdisk 时静默 EPERM。 */
async function ensureHelper() {
  if (await helper.ping()) return true;
  elevation.relaunchElevated();
  for (let i = 0; i < 120; i++) {
    if (await helper.ping()) return true;
    if (elevation.lastElevationError()) return false; // 用户取消 / 启动失败
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}
