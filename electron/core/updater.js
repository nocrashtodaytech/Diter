'use strict';
/**
 * 检查更新 / 下载安装（仅主进程使用）。
 * 流程：GitHub Releases API 查最新版 → 比较版本 → 匹配当前平台资产 → 下载 → 安装。
 */
const { app, shell } = require('electron');
const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');

const REPO = 'nocrashtodaytech/Diter';
const RELEASES_API = `https://api.github.com/repos/${REPO}/releases/latest`;
const RELEASES_PAGE = `https://github.com/${REPO}/releases/latest`;

/* ----------------------------- 工具 ----------------------------- */

function parseVersion(tag) {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(String(tag || ''));
  if (!m) return null;
  return [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10)];
}

function versionStr(v) {
  return v ? v.join('.') : '';
}

/** a > b 返回正数，a < b 返回负数，相等返回 0 */
function compareVersions(a, b) {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

/** 简单 GET，返回 JSON 对象（自动跟随重定向，限时 15s） */
function apiGet(url) {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith('https') ? https : http;
    const req = mod.get(
      url,
      { headers: { 'User-Agent': 'Diter-Updater', Accept: 'application/vnd.github+json' } },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          resolve(apiGet(res.headers.location));
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`请求失败 HTTP ${res.statusCode}`));
          return;
        }
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => {
          try {
            resolve(JSON.parse(body));
          } catch (e) {
            reject(new Error('响应解析失败'));
          }
        });
      }
    );
    req.on('error', () => reject(new Error('网络请求失败')));
    req.setTimeout(15000, () => req.destroy(new Error('请求超时')));
  });
}

/** 匹配当前平台/架构的安装包资产 */
function pickAsset(assets, platform, arch) {
  if (!Array.isArray(assets) || !assets.length) return null;
  const names = assets.map((a) => a.name);

  if (platform === 'darwin') {
    const dmgs = assets.filter((a) => /\.dmg$/i.test(a.name));
    if (!dmgs.length) return null;
    if (arch === 'arm64') {
      // Apple Silicon：arm64 / aarch64，其次 universal
      return (
        dmgs.find((a) => /arm64|aarch64/i.test(a.name)) ||
        dmgs.find((a) => /universal/i.test(a.name)) ||
        null
      );
    }
    // Intel x64：优先带 x64/x86_64/amd64 后缀的，否则取「无 arm64 标识」的 dmg。
    // electron-builder 对 x64 dmg 默认不带架构后缀（如 Diter-2.0.5.dmg），
    // 而 arm64 版本带 -arm64 后缀，因此「不含 arm64/aarch64」即可正确命中 x64 包。
    return (
      dmgs.find((a) => /x64|x86_64|amd64/i.test(a.name) && !/arm64|aarch64/i.test(a.name)) ||
      dmgs.find((a) => !/arm64|aarch64/i.test(a.name)) ||
      null
    );
  }

  if (platform === 'win32') {
    const exe = assets.find((a) => /\.exe$/i.test(a.name) && !/\.blockmap$/i.test(a.name));
    if (exe) return exe;
    const zip = assets.find((a) => /\.zip$/i.test(a.name) && !/\.blockmap$/i.test(a.name));
    return zip || null;
  }

  // Linux：AppImage 优先，其次 deb
  return (
    assets.find((a) => /\.AppImage$/i.test(a.name)) ||
    assets.find((a) => /\.deb$/i.test(a.name)) ||
    null
  );
}

/* ----------------------------- 检查更新 ----------------------------- */

async function check() {
  const current = parseVersion(app.getVersion());
  const rel = await apiGet(RELEASES_API);
  const latest = parseVersion(rel.tag_name);
  const asset = pickAsset(rel.assets, process.platform, process.arch);
  const hasUpdate = !!current && !!latest && compareVersions(latest, current) > 0;

  return {
    ok: true,
    hasUpdate,
    current: versionStr(current),
    latest: versionStr(latest),
    tagName: rel.tag_name,
    notes: rel.body || '',
    htmlUrl: rel.html_url || RELEASES_PAGE,
    asset: asset ? { name: asset.name, url: asset.browser_download_url, size: asset.size } : null,
  };
}

/* ----------------------------- 下载 ----------------------------- */

/**
 * GitHub 的 release 直链（objects.githubusercontent.com）在国内经常极慢甚至超时，
 * 因此按顺序尝试多路下载源：先直连，失败/卡顿再切加速镜像。
 */
const DOWNLOAD_MIRRORS = [
  (u) => u, // 直链
  (u) => 'https://ghfast.top/' + u,
  (u) => 'https://gh-proxy.com/' + u,
];

/**
 * 单路下载（断点续传）：下载到 `${dest}.part`，支持 HTTP Range 续传。
 * - 若 .part 已存在，从已下载的 offset 继续（发 Range 请求）；
 * - 服务器返回 206 表示续传成功；返回 200 表示不支持 Range，自动截断 .part 重新下载；
 * - 空闲超时 / 连接超时只中断当前连接，.part 保留，供切源后继续续传。
 */
function downloadWithResume(url, dest, onProgress, idleTimeoutMs = 45000) {
  const partFile = dest + '.part';
  return new Promise((resolve, reject) => {
    let offset = 0;
    try {
      if (fs.existsSync(partFile)) offset = fs.statSync(partFile).size;
    } catch {}

    const doReq = (u, redirects) => {
      const headers = { 'User-Agent': 'Diter-Updater' };
      if (offset > 0) headers['Range'] = `bytes=${offset}-`;
      const mod = u.startsWith('https') ? https : http;
      const req = mod.get(u, { headers }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          if (redirects > 5) return reject(new Error('重定向次数过多'));
          return doReq(res.headers.location, redirects + 1);
        }
        const resumed = res.statusCode === 206;
        const full = res.statusCode === 200;
        if (!resumed && !full) {
          res.resume();
          return reject(new Error(`下载失败 HTTP ${res.statusCode}`));
        }
        // 服务器忽略 Range 返回 200：重置 offset，截断 .part 从头下
        if (full && offset > 0) {
          offset = 0;
          try {
            fs.truncateSync(partFile, 0);
          } catch {}
        }
        // 总大小：续传从 Content-Range 取，完整下载从 Content-Length 取
        let total = 0;
        if (resumed && res.headers['content-range']) {
          const m = /\/(\d+)/.exec(res.headers['content-range']);
          if (m) total = parseInt(m[1], 10);
        } else {
          total = parseInt(res.headers['content-length'] || '0', 10);
        }
        const out = fs.createWriteStream(partFile, { flags: resumed ? 'a' : 'w' });
        let idle = setTimeout(() => req.destroy(new Error('下载超时')), idleTimeoutMs);
        let received = 0;
        res.on('data', (chunk) => {
          received += chunk.length;
          clearTimeout(idle);
          idle = setTimeout(() => req.destroy(new Error('下载超时')), idleTimeoutMs);
          const soFar = offset + received;
          if (onProgress) onProgress({ received: soFar, total, pct: total > 0 ? soFar / total : 0, resumed: offset > 0 });
        });
        res.pipe(out);
        out.on('finish', () => {
          clearTimeout(idle);
          out.close(() => resolve({ resumed: offset > 0, bytes: offset + received }));
        });
        out.on('error', (e) => {
          clearTimeout(idle);
          req.destroy();
          reject(e);
        });
      });
      req.on('error', reject);
      // 连接超时 15s（DNS/TCP/TLS 阶段）
      req.setTimeout(15000, () => req.destroy(new Error('连接超时')));
    };
    doReq(url, 0);
  });
}

/** 多路下载：依次尝试直链与镜像，失败/卡死保留 .part 供下一路续传 */
async function download(url, dest, onProgress) {
  const partFile = dest + '.part';
  const urls = DOWNLOAD_MIRRORS.map((f) => f(url));
  let lastErr = null;
  for (let i = 0; i < urls.length; i++) {
    try {
      onProgress?.({ source: i, sources: urls.length });
      await downloadWithResume(urls[i], dest, onProgress);
      // 下载完成：.part → 正式文件
      try {
        fs.renameSync(partFile, dest);
      } catch {
        fs.copyFileSync(partFile, dest);
        try {
          fs.rmSync(partFile, { force: true });
        } catch {}
      }
      return dest;
    } catch (e) {
      lastErr = e;
      // 保留 .part 供下一路续传
    }
  }
  throw lastErr || new Error('下载失败');
}

/* ----------------------------- 安装 ----------------------------- */

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: opts.timeout || 120000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error((stderr || err.message || '').trim().slice(0, 300) || '命令执行失败'));
      else resolve({ stdout: (stdout || '').trim(), stderr: (stderr || '').trim() });
    });
  });
}

async function installMac(dmgPath) {
  // 1) 挂载 dmg
  const { stdout } = await run('hdiutil', ['attach', dmgPath, '-nobrowse', '-noautoopen', '-readonly']);
  // 输出形如：/dev/disk2  ...  /Volumes/Diter
  const mount = stdout
    .split('\n')
    .map((l) => /\/Volumes\/.+/.exec(l))
    .filter(Boolean)
    .map((m) => m[0].trim())
    .pop();
  if (!mount) throw new Error('挂载更新镜像失败');

  try {
    const appSrc = path.join(mount, 'Diter.app');
    if (!fs.existsSync(appSrc)) throw new Error('更新镜像中未找到 Diter.app');

    const target = '/Applications/Diter.app';
    const escapedSrc = appSrc.replace(/"/g, '\\"');

    // 2) 复制到 /Applications（覆盖旧版）；/Applications 需要管理员权限，用 osascript 提权
    await new Promise((resolve, reject) => {
      const script =
        `do shell script "rm -rf '/Applications/Diter.app' && /usr/bin/ditto '${escapedSrc}' '/Applications/Diter.app'" with administrator privileges`;
      execFile('osascript', ['-e', script], { timeout: 180000 }, (err, _so, se) => {
        if (err) reject(new Error((se || err.message || '').trim().slice(0, 300) || '安装被取消或失败'));
        else resolve();
      });
    });

    // 3) 卸载镜像
    try {
      await run('hdiutil', ['detach', mount, '-force']);
    } catch {}

    return { mode: 'restart', message: '已安装到 /Applications' };
  } catch (e) {
    try {
      await run('hdiutil', ['detach', mount, '-force']);
    } catch {}
    throw e;
  }
}

async function installWindows(filePath, assetName) {
  if (/\.exe$/i.test(assetName)) {
    // NSIS 安装器：直接运行
    const { spawn } = require('child_process');
    const child = spawn(filePath, [], { detached: true, stdio: 'ignore' });
    child.unref();
    return { mode: 'quit', message: '已启动安装程序' };
  }

  // 绿色版 zip：解压到 %LOCALAPPDATA%\Programs\Diter，再运行 Diter.exe
  const dest = path.join(os.homedir(), 'AppData', 'Local', 'Programs', 'Diter');
  fs.mkdirSync(dest, { recursive: true });
  await run('powershell', [
    '-NoProfile',
    '-Command',
    `Expand-Archive -Path '${filePath.replace(/'/g, "''")}' -DestinationPath '${dest.replace(/'/g, "''")}' -Force`,
  ]);
  const exe = path.join(dest, 'Diter.exe');
  if (!fs.existsSync(exe)) throw new Error('解压后未找到 Diter.exe');
  const { spawn } = require('child_process');
  const child = spawn(exe, [], { detached: true, stdio: 'ignore' });
  child.unref();
  return { mode: 'quit', message: '已更新并启动' };
}

async function install(filePath, assetName) {
  if (process.platform === 'darwin') return installMac(filePath);
  if (process.platform === 'win32') return installWindows(filePath, assetName);
  shell.showItemInFolder(filePath);
  return { mode: 'manual', message: '已下载，请手动安装' };
}

/* ----------------------------- 入口 ----------------------------- */

/** 下载到临时目录并安装。onProgress({phase,pct,received,total}) */
async function downloadAndInstall(asset, onProgress) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'diter-update-'));
  const dest = path.join(tmpDir, asset.name);
  try {
    onProgress({ phase: 'downloading', pct: 0, received: 0, total: asset.size || 0 });
    await download(asset.url, dest, (p) => {
      if (p.received !== undefined) {
        onProgress({ phase: 'downloading', pct: p.pct, received: p.received, total: p.total, source: p.source, sources: p.sources });
      } else {
        // 切换下载源时，保留当前进度但标记来源
        onProgress({ phase: 'downloading', pct: 0, received: 0, total: asset.size || 0, source: p.source, sources: p.sources });
      }
    });
    // 下载完成后校验大小，防止镜像下载不完整或被篡改
    if (asset.size > 0) {
      const actual = fs.statSync(dest).size;
      if (actual !== asset.size) {
        throw new Error(`下载文件大小不一致（期望 ${asset.size}，实际 ${actual}），已中止安装`);
      }
    }
    onProgress({ phase: 'installing', pct: 1, received: asset.size || 0, total: asset.size || 0 });
    const r = await install(dest, asset.name);
    return r;
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }
}

module.exports = { check, downloadAndInstall, pickAsset };
