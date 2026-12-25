'use strict';
/**
 * 权限提升
 *
 * 写盘必须 root/Administrator。策略：以 root 启动一个「无窗口助手进程」，
 * 主窗口保持不动，写盘任务通过本地 socket 委托给助手执行。
 *
 * macOS 关键点（踩过很多坑）：
 * 1) 助手必须是纯 Node 模式（ELECTRON_RUN_AS_NODE=1），否则 root 进程访问不到
 *    WindowServer（GUI 会话），Electron 在初始化阶段就崩溃，socket 起不来。
 * 2) 提权必须走 `sudo -A`（askpass），而不是 `osascript ... with administrator
 *    privileges`：后者会让 macOS TCC 把提权进程的「责任进程」归因到系统脚本解释器
 *    osascript，导致用户给 Diter 授「完全磁盘访问权限」无效、写 /dev/rdisk 仍 EPERM。
 *    而 sudo 是 setuid 提权，责任链保持连续（Diter → sudo → helper），归因到 Diter，
 *    给 Diter 授 FDA 即可通过「可移动宗卷」检查。
 * 3) askpass 密码框脚本动态写入 /tmp（sudo 以 root 读取），用 osascript display dialog
 *    弹系统密码框；sudo 由主进程 spawn 且不 await，密码框弹出后主窗口事件循环继续跑。
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const { run } = require('./util');

let cached = null;
let lastError = ''; // 最近一次提权（sudo / pkexec / UAC）的 stderr / 退出信息

/** 是否为提权助手进程（以 --elevated 启动的 headless 实例，Windows/Linux 用） */
function isHelper() {
  return process.argv.includes('--elevated');
}

async function isElevated() {
  if (cached !== null) return cached;
  if (process.platform === 'win32') {
    const r = await run('powershell.exe', [
      '-NoProfile',
      '-Command',
      '([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)',
    ]);
    cached = /true/i.test(r.stdout);
  } else {
    cached = typeof process.getuid === 'function' && process.getuid() === 0;
  }
  return cached;
}

/** 返回上次提权的错误信息（供主进程在轮询失败时回传给前端） */
function lastElevationError() {
  return lastError;
}

/** 发起提权（fire-and-forget）。真实就绪状态由 main.js 轮询 helper.ping() 确认。 */
function relaunchElevated() {
  const execPath = process.execPath;
  const appPath = require('electron').app.getAppPath();

  if (process.platform === 'darwin') {
    const helperEntry = path.join(appPath, 'electron', 'core', 'helper-entry.js');
    // 前台运行助手（不加 nohup / &）：sudo 会一直等待 helper（常驻 socket server 不退出），
    // 从而 keep-alive；后台化会被系统回收。
    const askpassScript = writeAskpass();
    lastError = '';
    try {
      // sudo -A 走 askpass 密码框；env 显式注入 ELECTRON_RUN_AS_NODE=1（sudo 默认 env_reset）。
      // 用 sudo 而非 osascript 提权，是为了让 TCC 责任进程归因到 Diter（见文件顶部注释）。
      const child = spawn(
        'sudo',
        ['-A', 'env', 'ELECTRON_RUN_AS_NODE=1', execPath, helperEntry],
        {
          env: { ...process.env, SUDO_ASKPASS: askpassScript },
          stdio: ['ignore', 'ignore', 'pipe'],
        }
      );
      let errBuf = '';
      child.stderr.on('data', (d) => {
        errBuf += d.toString();
      });
      child.on('error', (e) => {
        lastError = e.message;
      });
      child.on('exit', (code) => {
        // 正常情况（助手长期存活）不会触发 exit；只有用户取消 / 助手退出才会走到这里
        if (code !== 0) {
          lastError = (errBuf || '').trim() || `sudo 退出码 ${code}`;
        }
      });
    } catch (e) {
      lastError = e.message;
    }
    return;
  }

  if (process.platform === 'win32') {
    const args = `--elevated`;
    run('powershell.exe', [
      '-NoProfile',
      '-Command',
      `Start-Process -FilePath '${execPath}' -ArgumentList '${args}' -Verb RunAs`,
    ], { timeout: 120000 }).then((r) => {
      if (!r.ok) lastError = (r.stderr || r.stdout || '提权失败').trim();
    });
    return;
  }

  if (process.platform === 'linux') {
    const helperEntry = path.join(appPath, 'electron', 'core', 'helper-entry.js');
    // 同 macOS：用 ELECTRON_RUN_AS_NODE=1 以纯 Node 模式启动助手，而非启动完整 Electron。
    // 原因：1) root 下 Electron 的 Chromium 沙箱会直接崩溃（需 --no-sandbox）；
    //       2) pkexec 默认清空环境变量，root 进程访问不到当前用户的 X11/Wayland 会话，GUI 起不来。
    // pkexec 会忽略父进程 env，故用 `env` 显式注入 ELECTRON_RUN_AS_NODE=1。
    run('pkexec', ['env', 'ELECTRON_RUN_AS_NODE=1', execPath, helperEntry], { timeout: 120000 }).then((r) => {
      if (!r.ok) lastError = (r.stderr || r.stdout || '提权失败').trim();
    });
    return;
  }
}

/** 动态生成 sudo 的 askpass 密码框脚本到 /tmp（root 可读），返回其绝对路径。
 *  脚本内容用 osascript display dialog 弹系统密码框，密码经 stdout 回传给 sudo。 */
function writeAskpass() {
  const p = path.join(os.tmpdir(), 'diter-askpass.sh');
  const body =
    '#!/bin/sh\n' +
    '# Diter 提权助手的密码框（由 sudo -A 调用，密码经 stdout 回传给 sudo）\n' +
    "osascript -e 'display dialog \"Diter 需要管理员权限以写入 U 盘，请输入登录密码：\" default answer \"\" with hidden answer' -e 'text returned of result'\n";
  try {
    fs.writeFileSync(p, body, { mode: 0o755 });
  } catch {
    // 写入失败时静默；sudo 会因 askpass 不可用而报错，主进程据此提示
  }
  return p;
}

/** 一次性密码验证：仅验证当前用户能否提权（用于查看/导出诊断日志等敏感操作前的授权），
 *  不启动常驻助手。macOS 用 osascript 一次性提权、Linux 用 pkexec，成功后立即退出。 */
async function authenticate() {
  if (process.platform === 'darwin') {
    return new Promise((resolve) => {
      const child = spawn('osascript', ['-e', 'do shell script "echo diter-authorized" with administrator privileges'], { stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      child.stdout.on('data', (d) => (out += d.toString()));
      child.on('error', () => resolve(false));
      child.on('exit', (code) => resolve(code === 0 && /diter-authorized/.test(out)));
    });
  }
  if (process.platform === 'linux') {
    const r = await run('pkexec', ['sh', '-c', 'echo diter-authorized']);
    return r.ok && /diter-authorized/.test(r.stdout);
  }
  return false; // Windows：由 main.js 复用 UAC 提权助手验证
}

module.exports = { isElevated, relaunchElevated, isHelper, lastElevationError, authenticate };
