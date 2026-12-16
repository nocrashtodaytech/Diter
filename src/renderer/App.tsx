import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, isMock } from './api';
import type { BootInfo, Device, ImageInfo, JobEvent } from './types';
import { ImagePanel, Preflight, fmtGB } from './components/ImagePanel';
import { DeviceList } from './components/DeviceList';
import { ConfirmDialog } from './components/ConfirmDialog';
import { ToolConfirmDialog } from './components/ToolConfirmDialog';
import { DoneView, ErrorView, WritingView, type Progress } from './components/Session';
import { Alert, Drive, Folder, Shield, X } from './components/Icons';
import { useI18n, setLang as applyLang } from './i18n';
import { About } from './components/About';
import { Settings } from './components/Settings';
import { Update } from './components/Update';
import { History } from './components/History';
import { DonateDialog } from './components/DonateDialog';
import { ImageSource } from './components/ImageSource';
import { VentoyPanel } from './components/VentoyPanel';

type View = 'select' | 'writing' | 'done' | 'error';

const EMPTY_PROGRESS: Progress = {
  pct: 0,
  phase: '',
  message: '',
  speed: 0,
  eta: 0,
  bytesWritten: 0,
  totalBytes: 0,
  samples: [],
  logs: [],
};

const PLATFORM_LABEL: Record<string, string> = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' };

export default function App() {
  const { t, lang } = useI18n();
  const [boot, setBoot] = useState<BootInfo | null>(null);
  const [image, setImage] = useState<ImageInfo | null>(null);
  const [imageQueue, setImageQueue] = useState<ImageInfo[]>([]);
  const [probing, setProbing] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [devices, setDevices] = useState<Device[]>([]);
  const [scanning, setScanning] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<View>('select');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [updateOpen, setUpdateOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [donateOpen, setDonateOpen] = useState(false);
  const [imageSourceOpen, setImageSourceOpen] = useState(false);
  const [ventoyOpen, setVentoyOpen] = useState(false);
  const [autoEjected, setAutoEjected] = useState(false);
  const [winSize, setWinSizeState] = useState<'big' | 'mid' | 'mini'>('big');
  const [verify, setVerify] = useState(true);
  const [persistence, setPersistence] = useState(false);
  const [allowUnknown, setAllowUnknown] = useState(false);
  const [threads, setThreads] = useState<number | 'auto'>('auto');
  const [mode, setMode] = useState<'write' | 'erase' | 'backup'>('write');
  const [toolConfirm, setToolConfirm] = useState<null | { type: 'erase' | 'backup'; device: Device; meta?: string }>(null);
  const [toolDevice, setToolDevice] = useState<Device | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [progress, setProgress] = useState<Progress>(EMPTY_PROGRESS);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<any>(null);
  const [elapsed, setElapsed] = useState(0);
  const [dragActive, setDragActive] = useState(false);
  const [elevating, setElevating] = useState(false);
  const [elevateError, setElevateError] = useState<string | null>(null);
  const dragDepth = useRef(0);
  const startedAt = useRef(0);

  /* ---------------------------- 启动 ---------------------------- */
  useEffect(() => {
    api()
      .boot()
      .then((b) => {
        setBoot(b);
        if (b.language) applyLang(b.language);
        if (b.platform === 'darwin') document.body.classList.add('is-mac');
        if (b.showDonate) setDonateOpen(true);
        if (b.winSize) setWinSizeState(b.winSize);
      })
      .catch(() => {});
  }, []);

  /* ---------------------------- 语言方向（阿拉伯文 RTL） ---------------------------- */
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  /* ---------------------------- 菜单触发面板 ---------------------------- */
  useEffect(() => {
    const offS = api().onOpenSettings(() => setSettingsOpen(true));
    const offA = api().onOpenAbout(() => setAboutOpen(true));
    const offU = api().onOpenUpdate(() => setUpdateOpen(true));
    const offH = api().onOpenHistory(() => setHistoryOpen(true));
    const offUA = api().onUpdateAvailable(() => setUpdateOpen(true));
    const offW = api().onWinSize((s) => setWinSizeState(s));
    return () => {
      offS();
      offA();
      offU();
      offH();
      offUA();
      offW();
    };
  }, []);

  /* ---------------------------- 写入事件 ---------------------------- */
  useEffect(() => {
    const off = api().onEvent((ev: JobEvent) => {
      if (ev.kind === 'progress' || ev.kind === 'phase') {
        setProgress((p) => {
          const next: Progress = {
            ...p,
            pct: typeof ev.pct === 'number' ? ev.pct : p.pct,
            phase: ev.phase || p.phase,
            message: ev.message || p.message,
            speed: ev.speed ?? p.speed,
            eta: ev.eta ?? p.eta,
            bytesWritten: ev.bytesWritten ?? p.bytesWritten,
            totalBytes: ev.totalBytes ?? p.totalBytes,
            threads: ev.threads ?? p.threads,
          };
          if (typeof ev.speed === 'number' && ev.speed > 0) {
            next.samples = [...p.samples, ev.speed].slice(-120);
          }
          if (ev.message && ev.message !== p.logs[p.logs.length - 1]) {
            next.logs = [...p.logs, ev.message].slice(-40);
          }
          return next;
        });
        if (ev.kind === 'phase') setView((v) => (v === 'select' ? 'writing' : v));
      } else if (ev.kind === 'done') {
        setResult(ev.result);
        setElapsed(ev.result?.elapsedSec || (Date.now() - startedAt.current) / 1000);
        setView('done');
      } else if (ev.kind === 'error') {
        setError(ev.error || { code: 'UNKNOWN', message: t('unknownError') });
        setView('error');
      } else if (ev.kind === 'cancelled') {
        setView('select');
        setJobId(null);
      }
    });
    return off;
  }, []);

  /* ---------------------------- 设备轮询 ---------------------------- */
  const imageSize = image?.size || 0;
  useEffect(() => {
    if (view !== 'select') return;
    let alive = true;
    const tick = async () => {
      setScanning(true);
      try {
        const r = await api().listDevices({ imageSize, allowUnknownBus: allowUnknown });
        if (!alive) return;
        const list = r.devices || [];
        setDevices(list);
        setSelectedId((prev) => {
          const selectable = list.filter((d) => d.selectable);
          if (prev && selectable.some((d) => d.id === prev)) return prev;
          return selectable.length === 1 ? selectable[0].id : null;
        });
      } finally {
        if (alive) setScanning(false);
      }
    };
    tick();
    const id = window.setInterval(tick, 3000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [view, imageSize, allowUnknown]);

  /* ---------------------------- 镜像选择 ---------------------------- */
  const addToQueue = useCallback((info: ImageInfo) => {
    setImageQueue((q) => (q.some((x) => x.path === info.path) ? q : [...q, info]));
    setImage(info);
  }, []);

  const removeImage = useCallback((info: ImageInfo) => {
    setImageQueue((q) => q.filter((x) => x.path !== info.path));
    setImage((cur) => (cur && cur.path === info.path ? null : cur));
  }, []);

  const probe = useCallback(
    async (path: string) => {
      if (!path) return;
      setProbing(true);
      setProbeError(null);
      try {
        const info = await api().probeImage(path);
        if (!info || info.ok === false) {
          setProbeError((info as any)?.error || t('parseFailed'));
        } else {
          addToQueue(info);
        }
      } catch (e: any) {
        setProbeError(e?.message || t('parseFailed'));
      } finally {
        setProbing(false);
      }
    },
    [addToQueue],
  );

  const pick = useCallback(async () => {
    const paths = await api().pickImage();
    if (paths && paths.length) {
      for (const p of paths) await probe(p);
    }
  }, [probe]);

  /* ---------------------------- 拖放 ---------------------------- */
  useEffect(() => {
    const onDragEnter = (e: DragEvent) => {
      e.preventDefault();
      dragDepth.current++;
      if (e.dataTransfer?.types?.includes('Files')) setDragActive(true);
    };
    const onDragOver = (e: DragEvent) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const onDragLeave = (e: DragEvent) => {
      e.preventDefault();
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragActive(false);
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      dragDepth.current = 0;
      setDragActive(false);
      const files = e.dataTransfer?.files;
      if (!files || !files.length) return;
      for (const file of Array.from(files)) {
        const p = api().pathForFile(file);
        const legacy = (file as any).path;
        if (p) {
          probe(p);
        } else if (legacy) {
          probe(legacy);
        } else {
          setProbeError(t('dropPathFailed', { name: file.name }));
        }
      }
    };
    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [probe]);

  const selected = useMemo(() => devices.find((d) => d.id === selectedId) || null, [devices, selectedId]);
  const canStart = !!image && !!selected && selected.selectable && !probing;

  /* ---------------------------- 写盘完成后自动弹出 ---------------------------- */
  useEffect(() => {
    if (view !== 'done') return;
    if (mode === 'backup') return; // 备份是读操作，不弹出
    const devId = mode === 'write' ? selected?.id : toolDevice?.id;
    if (!devId) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      api()
        .eject(devId)
        .then(() => {
          if (!cancelled) setAutoEjected(true);
        })
        .catch(() => {});
    }, 900);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [view, mode, selected, toolDevice]);

  /* ---------------------------- 动作 ---------------------------- */
  const handleStart = () => {
    if (!canStart) return;
    setConfirmOpen(true);
  };

  const doStart = async () => {
    if (!image || !selected) return;
    setConfirmOpen(false);
    setMode('write');
    setToolDevice(null);
    setProgress({ ...EMPTY_PROGRESS, totalBytes: image.size, logs: [t('startWrite')] });
    startedAt.current = Date.now();
    setView('writing');
    try {
      const { jobId: id } = await api().start({
        imagePath: image.path,
        imageInfo: image,
        device: selected,
        options: { verify, persistence, allowUnknownBus: allowUnknown, threads },
      });
      setJobId(id);
    } catch (e: any) {
      setError({ code: 'START_FAILED', message: e?.message || t('startFailed') });
      setView('error');
    }
  };

  /* ---------------------------- 磁盘工具：擦除 / 备份 ---------------------------- */

  const handleErase = (device: Device) => {
    setToolConfirm({ type: 'erase', device });
  };

  const handleBackup = async (device: Device) => {
    const path = await api().pickSave({ defaultName: `${device.name || 'disk'}-backup.img` });
    if (!path) return;
    setToolConfirm({ type: 'backup', device, meta: path });
  };

  const doTool = async () => {
    if (!toolConfirm) return;
    const { type, device, meta } = toolConfirm;
    setToolConfirm(null);
    setToolDevice(device);
    setMode(type);
    setProgress({ ...EMPTY_PROGRESS, totalBytes: device.size });
    startedAt.current = Date.now();
    setView('writing');
    try {
      if (type === 'erase') {
        const { jobId: id } = await api().erase({ device, options: { method: 'zero', threads } });
        setJobId(id);
      } else {
        const { jobId: id } = await api().backup({ device, targetPath: meta || '', options: { threads } });
        setJobId(id);
      }
    } catch (e: any) {
      setError({ code: 'START_FAILED', message: e?.message || t('startFailed') });
      setView('error');
    }
  };

  const cancel = async () => {
    if (jobId) await api().cancel(jobId);
    else setView('select');
  };

  const eject = async () => {
    if (selected) await api().eject(selected.id);
    setView('select');
    setResult(null);
  };

  const reset = () => {
    setView('select');
    setResult(null);
    setError(null);
    setProgress(EMPTY_PROGRESS);
    setMode('write');
    setToolDevice(null);
    setAutoEjected(false);
  };

  const requestElevation = async () => {
    if (elevating) return;
    setElevating(true);
    setElevateError(null);
    try {
      const r = await api().requestElevation();
      if (r && r.ok) {
        // 助手已就绪，重新拉取授权状态（原窗口保持不变）
        const b = await api().boot();
        setBoot(b);
      } else {
        setElevateError((r && r.message) || t('elevateFailed'));
      }
    } catch (e: any) {
      setElevateError(e?.message || t('elevateFailed'));
    } finally {
      setElevating(false);
    }
  };

  const handleUnlock = async (device: Device) => {
    if (elevating) return;
    setElevating(true);
    setElevateError(null);
    try {
      const r = await api().unlockDevice(device.id);
      if (r && r.ok) {
        // 解锁成功：刷新授权状态并重新拉取设备列表（轮询也会自动刷新）
        const b = await api().boot();
        setBoot(b);
      } else {
        setElevateError((r && r.message) || t('elevateFailed'));
      }
    } catch (e: any) {
      setElevateError(e?.message || t('elevateFailed'));
    } finally {
      setElevating(false);
    }
  };

  /* ---------------------------- 渲染 ---------------------------- */
  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">
            <Drive size={18} />
          </div>
          <div className="brand-text">
            <div className="brand-name">DITER</div>
            <div className="brand-sub">{t('brandSub')}</div>
          </div>
        </div>

        {winSize === 'big' && (
          <button className="btn ghost sm topbar-ventoy" onClick={() => setVentoyOpen(true)} title={t('ventoy')}>
            {t('ventoy')}
          </button>
        )}

        <div className="topbar-spacer" />

        {isMock() && (
          <span className="pill" style={{ color: 'var(--info)', borderColor: 'rgba(90,169,255,.28)' }}>
            {t('previewMode')}
          </span>
        )}
        <span className="pill mono">
          {PLATFORM_LABEL[boot?.platform || ''] || '—'} {boot?.arch || ''}
        </span>
        {boot?.elevated ? (
          <span className="pill ok">
            <span className="dot" /> {t('admin')}
          </span>
        ) : (
          <span className="pill warn" onClick={requestElevation} title={t('needAuth')}>
            {elevating ? (
              <>
                <span className="spin" style={{ width: 11, height: 11, border: '1.5px solid currentColor', borderTopColor: 'transparent', borderRadius: '50%', display: 'inline-block' }} />
                {t('authorizing')}
              </>
            ) : (
              <>
                <Alert size={11} /> {t('needAuth')}
              </>
            )}
          </span>
        )}
      </header>

      {view === 'select' && winSize === 'mini' && (
        <div className="mini-select">
          <div className="mini-bar">
            <button className="mini-field" onClick={pick} title={image?.fileName || ''}>
              <Folder size={14} />
              <span className="mini-field-text">{image ? image.fileName : t('selectImage')}</span>
            </button>
            <select
              className="mini-field mini-device"
              value={selectedId || ''}
              onChange={(e) => setSelectedId(e.target.value || null)}
            >
              <option value="">{devices.length ? t('selectDevice') : t('noDisk')}</option>
              {devices.filter((d) => d.selectable).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} · {fmtGB(d.size)}
                </option>
              ))}
            </select>
            <button className="btn primary" disabled={!canStart} onClick={handleStart}>
              {t('writeOp')}
            </button>
          </div>
          {probeError && <div className="mini-error">{probeError}</div>}
        </div>
      )}

      {view === 'select' && winSize === 'mid' && (
        <div className="mid-select">
          <button className="mid-card" onClick={pick}>
            <span className="mid-step">1</span>
            <div className="mid-card-body">
              <div className="mid-card-title">{t('sectionImage')}</div>
              <div className="mid-card-value">{image ? image.fileName : t('selectImage')}</div>
            </div>
          </button>
          <div className="mid-card">
            <span className="mid-step">2</span>
            <div className="mid-card-body">
              <div className="mid-card-title">{t('sectionDevice')}</div>
              <select
                className="mid-card-select"
                value={selectedId || ''}
                onChange={(e) => setSelectedId(e.target.value || null)}
              >
                <option value="">{devices.length ? t('selectDevice') : t('noDisk')}</option>
                {devices.filter((d) => d.selectable).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} · {fmtGB(d.size)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <button className="mid-card mid-go" disabled={!canStart} onClick={handleStart}>
            <span className="mid-step">3</span>
            <div className="mid-card-body">
              <div className="mid-card-title">{t('writeOp')}</div>
            </div>
          </button>
          {probeError && <div className="mini-error">{probeError}</div>}
        </div>
      )}

      {view === 'select' && winSize === 'big' && (
        <>
          <div className="content">
            <div className="col">
              <div className="section-head">
                <span className="section-title">{t('sectionImage')}</span>
                <span className="spacer" />
                {image && (
                  <button
                    className="btn ghost sm"
                    onClick={() => {
                      removeImage(image);
                      setProbeError(null);
                    }}
                  >
                    {t('clear')}
                  </button>
                )}
              </div>
              <ImagePanel
                image={image}
                onPick={pick}
                onClear={() => image && removeImage(image)}
                dragActive={dragActive}
                loading={probing}
                onGetImage={() => setImageSourceOpen(true)}
              />
              {imageQueue.length > 1 && (
                <div className="queue">
                  <div className="queue-label">
                    {t('queue')} · {imageQueue.length}
                  </div>
                  <div className="queue-items">
                    {imageQueue.map((q) => (
                      <div
                        key={q.path}
                        className={`queue-item ${image?.path === q.path ? 'on' : ''}`}
                        onClick={() => setImage(q)}
                        title={q.fileName}
                      >
                        <span className="queue-name">{q.fileName}</span>
                        <button
                          className="queue-x"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeImage(q);
                          }}
                        >
                          <X size={11} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {image && <Preflight image={image} device={selected} />}
              {probeError && (
                <div className="panel" style={{ padding: '10px 14px', display: 'flex', gap: 9, alignItems: 'center' }}>
                  <X size={14} style={{ color: 'var(--danger)', flex: '0 0 14px' }} />
                  <span style={{ fontSize: 12, color: 'var(--danger)' }}>{probeError}</span>
                </div>
              )}
            </div>

            <div className="col" style={{ minHeight: 0 }}>
              <div className="section-head">
                <span className="section-title">{t('sectionDevice')}</span>
                <span className="section-meta">
                  {t('writableCount', { a: devices.filter((d) => d.selectable).length, b: devices.filter((d) => !d.selectable).length })}
                </span>
                <span className="spacer" />
                {scanning && <span className="section-meta">{t('scanning')}</span>}
              </div>
              <DeviceList
                devices={devices}
                selectedId={selectedId}
                onSelect={(d) => setSelectedId(d.id)}
                scanning={scanning}
                onErase={handleErase}
                onBackup={handleBackup}
                imageSize={imageSize}
                onUnlock={handleUnlock}
              />
            </div>
          </div>

          <footer className="footer">
            <div className="footer-note">
              <Shield size={14} style={{ color: 'var(--faint)' }} />
              <span>
                {t('footerWarn')}
              </span>
            </div>
            <div className="footer-spacer" />

            {image?.supportsPersistence && (
              <div className={`switch ${persistence ? 'on' : ''}`} onClick={() => setPersistence(!persistence)}>
                <span className="switch-track" />
                <span>{t('persistence')}</span>
              </div>
            )}

            <div className={`switch ${verify ? 'on' : ''}`} onClick={() => setVerify(!verify)}>
              <span className="switch-track" />
              <span>{t('verify')}</span>
            </div>

            <div className="thread-pick">
              <span className="thread-label">{t('threads')}</span>
              <div className="lang-seg thread-seg">
                {(['auto', 1, 2, 4, 8] as const).map((v) => (
                  <button
                    key={String(v)}
                    className={`lang-opt thread-opt ${threads === v ? 'on' : ''}`}
                    onClick={() => setThreads(v)}
                    title={v === 'auto' ? t('threadsAutoHint') : undefined}
                  >
                    {v === 'auto' ? t('threadsAuto') : v}
                  </button>
                ))}
              </div>
            </div>

            <button className="btn primary" disabled={!canStart} onClick={handleStart}>
              {image ? (selected ? t('startWrite') : t('selectDevice')) : t('selectImage')}
            </button>
          </footer>
        </>
      )}

      {view === 'writing' && (mode === 'write' ? image && selected : toolDevice) && (
        <WritingView
          progress={progress}
          image={mode === 'write' ? image : null}
          device={mode === 'write' ? selected : toolDevice!}
          onCancel={cancel}
          label={mode === 'erase' ? t('erase') : mode === 'backup' ? t('backup') : undefined}
        />
      )}

      {view === 'done' && (mode === 'write' ? selected : toolDevice) && (
        <DoneView
          result={result}
          device={mode === 'write' ? selected : toolDevice!}
          elapsedSec={elapsed}
          onEject={eject}
          onAgain={reset}
          label={mode === 'erase' ? t('eraseDone') : mode === 'backup' ? t('backupDone') : undefined}
          autoEjected={autoEjected}
          showBootGuide={mode === 'write'}
        />
      )}

      {view === 'error' && (
        <ErrorView
          error={error}
          device={mode === 'write' ? selected : toolDevice}
          onBack={reset}
          label={mode === 'write' ? undefined : t('opFailed')}
        />
      )}

      {confirmOpen && image && selected && (
        <ConfirmDialog
          device={selected}
          image={image}
          elevated={!!boot?.elevated}
          elevating={elevating}
          elevateError={elevateError}
          onCancel={() => setConfirmOpen(false)}
          onConfirm={doStart}
          onRequestElevation={requestElevation}
        />
      )}

      {toolConfirm && (
        <ToolConfirmDialog
          title={toolConfirm.type === 'erase' ? t('eraseTitle') : t('backupTitle')}
          desc={toolConfirm.type === 'erase' ? t('eraseDesc') : t('backupDesc')}
          device={toolConfirm.device}
          meta={toolConfirm.meta}
          checkLabel={t('confirmCheck')}
          danger={toolConfirm.type === 'erase'}
          onCancel={() => setToolConfirm(null)}
          onConfirm={doTool}
        />
      )}

      {dragActive && (
        <div className="drag-veil">
          <span>{t('dropVeil')}</span>
        </div>
      )}

      {settingsOpen && <Settings onClose={() => setSettingsOpen(false)} />}
      {aboutOpen && <About version={boot?.version || '1.0.0'} onClose={() => setAboutOpen(false)} />}
      {updateOpen && <Update onClose={() => setUpdateOpen(false)} onHide={() => setUpdateOpen(false)} />}
      {historyOpen && <History onClose={() => setHistoryOpen(false)} />}
      {imageSourceOpen && <ImageSource onClose={() => setImageSourceOpen(false)} />}
      {ventoyOpen && <VentoyPanel onClose={() => setVentoyOpen(false)} />}
      {donateOpen && (
        <DonateDialog
          onDonate={() => {
            api().markDonatePrompted();
            api().openDonate();
            setDonateOpen(false);
          }}
          onClose={() => {
            api().markDonatePrompted();
            setDonateOpen(false);
          }}
        />
      )}
    </div>
  );
}
