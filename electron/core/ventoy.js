'use strict';
/**
 * Ventoy 启动盘支持（多镜像启动盘）。
 *
 * Ventoy 盘的典型结构：一个 FAT 引导分区（VTOYEFI）+ 一个 exFAT 数据分区（默认卷标 "Ventoy"，
 * 根目录含 ventoy/ 目录）。Diter 不做 Ventoy 的「安装」（交给 Ventoy 官方工具，涉及引导加载器
 * 与版权/平台差异），只负责两件真正增值的事：
 *   1. 识别设备是不是 Ventoy 盘，找到数据分区挂载点；
 *   2. 把多个镜像批量复制进数据分区（exFAT 无权限位，普通用户可写，无需提权）。
 */
const fs = require('fs');
const path = require('path');

/** 检测设备是否为 Ventoy 启动盘，返回 { isVentoy, dataDir } */
function detect(device) {
  // 1) 卷名检测：Ventoy 数据分区默认卷标 "Ventoy"
  const vol = (device.volumes || []).find((v) => /^ventoy$/i.test((v.name || '').trim()));
  if (vol && vol.mount) {
    return { isVentoy: true, dataDir: vol.mount };
  }
  // 2) 挂载点根目录检测：Ventoy 数据分区根目录含 ventoy/ 目录（含 ventoy.json）
  for (const mp of device.mountPoints || []) {
    if (!mp) continue;
    try {
      if (fs.existsSync(path.join(mp, 'ventoy'))) {
        return { isVentoy: true, dataDir: mp };
      }
    } catch {}
  }
  return { isVentoy: false, dataDir: null };
}

/** 复制单个文件（流式，避免大文件占满内存） */
function copyFileStream(src, dest, onProgress) {
  return new Promise((resolve, reject) => {
    let total = 0;
    try {
      total = fs.statSync(src).size;
    } catch (e) {
      return reject(e);
    }
    const rd = fs.createReadStream(src);
    const wr = fs.createWriteStream(dest);
    let received = 0;
    rd.on('data', (chunk) => {
      received += chunk.length;
      if (onProgress) onProgress({ received, total, pct: total > 0 ? received / total : 0 });
    });
    rd.on('error', reject);
    wr.on('error', reject);
    wr.on('finish', () => wr.close(() => resolve(received)));
    rd.pipe(wr);
  });
}

/**
 * 批量复制镜像到 Ventoy 数据分区。
 * @param {object} device 设备对象（含 volumes / mountPoints）
 * @param {string[]} imagePaths 镜像文件路径
 * @param {(p:{received:number,total:number,pct:number,current:string,index:number,count:number})=>void} onProgress
 */
async function copyImages(device, imagePaths, onProgress) {
  const det = detect(device);
  if (!det.isVentoy) {
    throw new Error('目标设备不是 Ventoy 启动盘，请先用 Ventoy 官方工具安装');
  }
  if (!Array.isArray(imagePaths) || !imagePaths.length) {
    throw new Error('请先选择要复制的镜像');
  }
  const copied = [];
  for (let i = 0; i < imagePaths.length; i++) {
    const src = imagePaths[i];
    const name = path.basename(src);
    const dest = path.join(det.dataDir, name);
    const bytes = await copyFileStream(src, dest, (p) =>
      onProgress ? onProgress({ ...p, current: name, index: i, count: imagePaths.length }) : null
    );
    copied.push({ name, bytes });
  }
  return { copied, dataDir: det.dataDir };
}

module.exports = { detect, copyImages };
