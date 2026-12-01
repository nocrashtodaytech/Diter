'use strict';
/**
 * 提权助手服务端（在 --elevated 的 headless 进程内运行）。
 *
 * 主窗口（非 root）把写盘任务通过本地 Unix socket 委托给本进程执行，
 * 本进程以 root 运行，复用 writer.js 的完整写入逻辑，并把进度事件回传。
 * 这样授权后「原窗口保持不变」，无需重启、无需重新选择镜像/设备。
 */
const net = require('net');
const fs = require('fs');
const writer = require('./writer');
const { setLang } = require('./i18n');

const SOCK = process.platform === 'win32' ? '\\\\.\\pipe\\diter-helper' : '/tmp/diter-helper.sock';

function handle(msg, socket) {
  const reply = (o) => {
    try {
      socket.write(JSON.stringify(o) + '\n');
    } catch {}
  };

  switch (msg.t) {
    case 'ping':
      reply({
        t: 'pong',
        id: msg.id,
        // 返回实际 uid，供主窗口确认助手是否真的以 root 运行（Unix）
        uid: typeof process.getuid === 'function' ? process.getuid() : null,
      });
      break;
    case 'start':
      setLang(msg.payload?.lang);
      try {
        writer
          .start({
            ...msg.payload,
            emit: (e) => reply({ t: 'event', event: e }),
          })
          .then(({ jobId }) => reply({ t: 'started', id: msg.id, jobId }))
          .catch((e) => reply({ t: 'error', id: msg.id, message: e.message }));
      } catch (e) {
        reply({ t: 'error', id: msg.id, message: e.message });
      }
      break;
    case 'cancel':
      writer.cancel(msg.jobId);
      break;
    case 'erase':
      setLang(msg.payload?.lang);
      writer
        .erase({
          ...msg.payload,
          emit: (e) => reply({ t: 'event', event: e }),
        })
        .then(({ jobId }) => reply({ t: 'started', id: msg.id, jobId }))
        .catch((e) => reply({ t: 'error', id: msg.id, message: e.message }));
      break;
    case 'backup':
      setLang(msg.payload?.lang);
      writer
        .backup({
          ...msg.payload,
          emit: (e) => reply({ t: 'event', event: e }),
        })
        .then(({ jobId }) => reply({ t: 'started', id: msg.id, jobId }))
        .catch((e) => reply({ t: 'error', id: msg.id, message: e.message }));
      break;
    case 'format':
      // 只做分区 + 格式化（磁盘管理操作），文件级拷贝由主进程（用户会话）执行
      require('./engines/windows-media')
        .partition({ id: msg.deviceId }, () => {})
        .then((mountPoint) => reply({ t: 'result', id: msg.id, mountPoint }))
        .catch((e) => reply({ t: 'error', id: msg.id, message: e.message }));
      break;
    case 'eject':
      writer
        .eject(msg.deviceId)
        .then((r) => reply({ t: 'result', id: msg.id, r }))
        .catch((e) => reply({ t: 'error', id: msg.id, message: e.message }));
      break;
    case 'shutdown':
      reply({ t: 'bye', id: msg.id });
      setTimeout(() => process.exit(0), 100);
      break;
  }
}

function startServer() {
  const log = (msg) => {
    try {
      fs.appendFileSync('/tmp/diter-helper.log', `${msg}\n`);
    } catch {}
  };

  const server = net.createServer((socket) => {
    socket.setEncoding('utf8');
    let buf = '';
    socket.on('data', (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        let m;
        try {
          m = JSON.parse(line);
        } catch {
          continue;
        }
        handle(m, socket);
      }
    });
    socket.on('error', () => {});
  });

  server.on('error', (e) => {
    log(`server error: ${e.code || ''} ${e.message}`);
    // EADDRINUSE：已有助手在跑，本实例退出即可
    if (e.code === 'EADDRINUSE') process.exit(0);
  });

  const listen = () =>
    server.listen(SOCK, () => {
      if (process.platform !== 'win32') {
        try {
          fs.chmodSync(SOCK, 0o666);
        } catch {}
      }
      log(`listening on ${SOCK} uid=${typeof process.getuid === 'function' ? process.getuid() : 'n/a'}`);
    });

  // 若已有助手在运行：先询问其 uid。是 root（Windows 上有响应即可）则本实例退出；
  // 否则（Unix 上非 root）说明旧助手是残留的低权限进程，占着 socket 会让新的 root 助手
  // 起不来、写盘时打开设备报 EACCES —— 此时接管 socket，强制用本实例（root）重新监听。
  const takeOver = () => {
    if (process.platform !== 'win32') {
      try {
        fs.unlinkSync(SOCK);
      } catch {}
    }
    listen();
  };

  const probe = net.connect(SOCK);
  let probeBuf = '';
  probe.on('connect', () => {
    probe.write(JSON.stringify({ t: 'ping', id: 0 }) + '\n');
  });
  probe.on('data', (d) => {
    probeBuf += d.toString();
    if (!probeBuf.includes('\n')) return;
    let isRootHelper = false;
    try {
      const m = JSON.parse(probeBuf.split('\n')[0]);
      if (m.t === 'pong') {
        // Windows 无 getuid，能响应 ping 即视为可用；Unix 要求 uid === 0
        isRootHelper = process.platform === 'win32' ? true : m.uid === 0;
      }
    } catch {}
    probe.destroy();
    if (isRootHelper) process.exit(0);
    else takeOver();
  });
  probe.on('error', () => {
    probe.destroy();
    takeOver();
  });
  probe.setTimeout(1500, () => {
    probe.destroy();
    takeOver();
  });
}

module.exports = { startServer, SOCK };
