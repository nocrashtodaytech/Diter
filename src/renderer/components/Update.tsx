import React, { useEffect, useState } from 'react';
import { api } from '../api';
import type { UpdateInfo, UpdateProgress } from '../types';
import { useI18n } from '../i18n';
import { Drive } from './Icons';

type Phase = 'checking' | 'no-update' | 'available' | 'downloading' | 'installing' | 'done' | 'error';

function fmtBytes(n: number) {
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n >= 1073741824) return (n / 1073741824).toFixed(2) + ' GB';
  if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
  if (n >= 1024) return (n / 1024).toFixed(0) + ' KB';
  return n + ' B';
}

/** 把 release 的 markdown 简单转成可读纯文本（保留换行与要点） */
function plainNotes(md: string) {
  return String(md || '')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\[(.+?)\]\(.+?\)/g, '$1')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .trim();
}

export function Update({ onClose, onHide }: { onClose: () => void; onHide: () => void }) {
  const { t } = useI18n();
  const [phase, setPhase] = useState<Phase>('checking');
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState<UpdateProgress | null>(null);
  const [busy, setBusy] = useState(false);
  const [doneMode, setDoneMode] = useState<string | null>(null);

  const check = async () => {
    setPhase('checking');
    setError('');
    try {
      const r = await api().checkUpdate();
      if ((r as any).inProgress) {
        restoreState((r as any).state);
        return;
      }
      if (!r.ok) {
        setError(r.error || t('updateFailed'));
        setPhase('error');
        return;
      }
      setInfo(r);
      if (r.hasUpdate) {
        if (r.asset) setPhase('available');
        else {
          setError(t('noInstallPackage'));
          setPhase('error');
        }
      } else {
        setPhase('no-update');
      }
    } catch (e: any) {
      setError(e?.message || t('updateFailed'));
      setPhase('error');
    }
  };

  /** 从主进程的全局状态恢复（下载中/安装中/已完成/出错） */
  const restoreState = (s: any) => {
    if (!s) return;
    if (s.info) setInfo(s.info);
    if (s.progress) setProgress(s.progress);
    switch (s.status) {
      case 'downloading':
        setPhase('downloading');
        setBusy(true);
        break;
      case 'installing':
        setPhase('installing');
        setBusy(true);
        break;
      case 'done':
        setPhase('done');
        setDoneMode(s.result?.mode || null);
        setBusy(false);
        break;
      case 'error':
        setError(s.error || t('updateFailed'));
        setPhase('error');
        setBusy(false);
        break;
      default:
        break;
    }
  };

  useEffect(() => {
    // 打开面板：先查询主进程状态（可能正在后台下载），有则恢复，无则检查
    api()
      .getUpdateState()
      .then((s) => {
        if (s && ['downloading', 'installing', 'done', 'error'].includes(s.status)) {
          restoreState(s);
        } else {
          check();
        }
      })
      .catch(() => check());

    const offP = api().onUpdateProgress((p) => {
      setProgress(p);
      if (p.phase === 'downloading') {
        setPhase('downloading');
        setBusy(true);
      } else if (p.phase === 'installing') {
        setPhase('installing');
        setBusy(true);
      }
    });
    const offD = api().onUpdateDone((r) => {
      setPhase('done');
      setDoneMode(r?.mode || null);
      setBusy(false);
    });
    const offE = api().onUpdateError((err) => {
      setError(err?.message || t('updateFailed'));
      setPhase('error');
      setBusy(false);
    });
    return () => {
      offP();
      offD();
      offE();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const doDownload = async () => {
    if (!info?.asset || busy) return;
    setBusy(true);
    setProgress({ phase: 'downloading', pct: 0, received: 0, total: info.asset.size });
    setPhase('downloading');
    try {
      const r = await api().downloadUpdate(info.asset);
      if ((r as any)?.alreadyInProgress) {
        // 已在后台下载：查询状态并恢复进度
        const s = await api().getUpdateState();
        restoreState(s);
      }
    } catch (e: any) {
      setError(e?.message || t('updateFailed'));
      setPhase('error');
      setBusy(false);
    }
  };

  const isBusyPhase = phase === 'downloading' || phase === 'installing';
  const pct = progress ? Math.max(0, Math.min(100, Math.round(progress.pct * 100))) : 0;

  return (
    <div className="overlay" onClick={isBusyPhase ? onHide : onClose}>
      <div className="modal about-modal" onClick={(e) => e.stopPropagation()}>
        <div className="about-hero">
          <div className="brand-mark" style={{ width: 52, height: 52, borderRadius: 14 }}>
            <Drive size={28} />
          </div>
          <div>
            <div className="about-name">{t('checkUpdate')}</div>
            <div className="about-ver">
              {t('version')} {info?.current || '—'}
            </div>
          </div>
        </div>

        <div className="update-body">
          {phase === 'checking' && (
            <div className="update-line">
              <span className="spin" style={{ width: 14, height: 14, border: '2px solid var(--accent)', borderTopColor: 'transparent', borderRadius: '50%', display: 'inline-block' }} />
              {t('checkingUpdate')}
            </div>
          )}

          {phase === 'no-update' && <div className="update-line ok">{t('alreadyLatest')} · v{info?.current}</div>}

          {phase === 'available' && info && (
            <>
              <div className="update-found">
                {t('newVersionFound')} <b>v{info.latest}</b>
                <span className="update-arrow">（v{info.current} → v{info.latest}）</span>
              </div>
              {info.notes && (
                <div className="update-notes">
                  <div className="update-notes-title">{t('updateNotes')}</div>
                  <div className="update-notes-body">{plainNotes(info.notes).slice(0, 1200)}</div>
                </div>
              )}
              <div className="update-asset">
                {t('willDownload')}：{info.asset?.name}（{fmtBytes(info.asset?.size || 0)}）
              </div>
            </>
          )}

          {(phase === 'downloading' || phase === 'installing') && (
            <div className="update-progress">
              <div className="update-progress-track">
                <div className="update-progress-fill" style={{ width: `${pct}%` }} />
              </div>
              <div className="update-progress-meta">
                <span>{phase === 'downloading' ? t('downloadingUpdate') : t('installingUpdate')}</span>
                <span>
                  {progress ? `${fmtBytes(progress.received)} / ${fmtBytes(progress.total)} · ${pct}%` : ''}
                </span>
              </div>
              <div className="setting-hint">{t('updateBackground')}</div>
            </div>
          )}

          {phase === 'done' && (
            <div className="update-line ok">
              {doneMode === 'manual' ? t('updateDoneManual') : t('updateDone')}
            </div>
          )}

          {phase === 'error' && <div className="update-line err">{error || t('updateFailed')}</div>}
        </div>

        <div className="modal-actions">
          {phase === 'available' && (
            <>
              <button className="btn ghost" onClick={onClose}>
                {t('later')}
              </button>
              <button className="btn primary" onClick={doDownload} disabled={busy}>
                {t('downloadInstall')}
              </button>
            </>
          )}
          {(phase === 'downloading' || phase === 'installing') && (
            <button className="btn primary" onClick={onHide}>
              {t('hideToBackground')}
            </button>
          )}
          {phase === 'error' && (
            <>
              <button className="btn ghost" onClick={onClose}>
                {t('close')}
              </button>
              <button className="btn primary" onClick={check}>
                {t('retryUpdate')}
              </button>
            </>
          )}
          {(phase === 'no-update' || phase === 'done') && (
            <button className="btn primary" onClick={onClose}>
              {t('close')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
