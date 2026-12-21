import React, { useEffect, useState } from 'react';
import type { HistoryEntry } from '../types';
import { api } from '../api';
import { useI18n } from '../i18n';
import { Alert } from './Icons';

/** 任务历史面板：时间线列出写入 / 擦除 / 备份记录，可点开查看错误详情与完整日志 */
export function History({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const [items, setItems] = useState<HistoryEntry[]>([]);
  const [viewing, setViewing] = useState<HistoryEntry | null>(null);
  const [log, setLog] = useState<{ content: string; error?: string } | null>(null);
  const [loadingLog, setLoadingLog] = useState(false);
  const [authorizing, setAuthorizing] = useState(false);

  useEffect(() => {
    api()
      .getHistory()
      .then(setItems)
      .catch(() => {});
  }, []);

  const openLog = async (h: HistoryEntry) => {
    setViewing(h);
    setLog(null);
    setLoadingLog(true);
    try {
      let r = await api().readLog(h.logFile);
      if (r.needAuth) {
        // 日志含设备 / 系统信息等隐私，查看前需系统密码授权
        setAuthorizing(true);
        const a = await api().authorizeLogAccess();
        if (a?.ok) {
          r = await api().readLog(h.logFile);
        } else {
          setLog({ content: '', error: a?.message || t('elevateFailed') });
          return;
        }
      }
      setLog(r.ok ? { content: r.content || '' } : { content: '', error: r.error || t('unknownError') });
    } catch (e: any) {
      setLog({ content: '', error: e?.message || t('unknownError') });
    } finally {
      setLoadingLog(false);
      setAuthorizing(false);
    }
  };

  const revealLogFile = async (h: HistoryEntry) => {
    const r = await api().reveal(h.logFile);
    if (r?.needAuth) {
      const a = await api().authorizeLogAccess();
      if (a?.ok) await api().reveal(h.logFile);
    }
  };

  const typeLabel = (type: string) =>
    type === 'erase' ? t('erase') : type === 'backup' ? t('backup') : t('writeOp');

  const resultLabel = (r: string) =>
    r === 'success' ? t('success') : r === 'error' ? t('failed') : t('cancelled');

  const timeStr = (ts: number) => {
    const d = new Date(ts);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
  };

  /* ---------------- 日志详情视图 ---------------- */
  if (viewing) {
    return (
      <div className="overlay" onClick={onClose}>
        <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 560 }}>
          <div className="history-detail-head">
            <div>
              <div className="history-title">
                {typeLabel(viewing.type)}
                <span className={`history-result ${viewing.result}`}>{resultLabel(viewing.result)}</span>
              </div>
              <div className="history-meta">{timeStr(viewing.time)}</div>
            </div>
            <button className="btn ghost sm" onClick={() => setViewing(null)}>
              {t('close')}
            </button>
          </div>

          {viewing.error && (
            <div className="history-error">
              <div className="history-error-label">
                <Alert size={12} style={{ color: 'var(--danger)' }} />
                {t('errorDetail')}
              </div>
              <div className="history-error-body">{viewing.error}</div>
            </div>
          )}

          <div className="history-log-title">{t('logContent')}</div>
          {loadingLog ? (
            <div className="history-log-loading">{authorizing ? t('waitingAuth') : t('checkingUpdate')}</div>
          ) : log?.error ? (
            <div className="history-error">{log.error}</div>
          ) : (
            <pre className="history-log">{log?.content || t('historyEmpty')}</pre>
          )}

          <div className="modal-actions">
            <button className="btn primary" onClick={() => setViewing(null)}>
              {t('close')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  /* ---------------- 列表视图 ---------------- */
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 500 }}>
        <h3>{t('history')}</h3>
        {items.length === 0 ? (
          <p style={{ marginTop: 12 }}>{t('historyEmpty')}</p>
        ) : (
          <div className="history-list">
            {items.map((h) => (
              <div className="history-item" key={h.id}>
                <div className="history-info">
                  <div className="history-title">
                    {typeLabel(h.type)}
                    <span className={`history-result ${h.result}`}>{resultLabel(h.result)}</span>
                  </div>
                  <div className="history-meta">
                    {timeStr(h.time)}
                    {h.error ? ` · ${h.error}` : ''}
                  </div>
                </div>
                <div className="history-actions">
                  <button className="btn ghost sm" onClick={() => openLog(h)}>
                    {t('viewLog')}
                  </button>
                  <button className="btn ghost sm" onClick={() => revealLogFile(h)}>
                    {t('revealLog')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="modal-actions">
          <button className="btn primary" onClick={onClose}>
            {t('close')}
          </button>
        </div>
      </div>
    </div>
  );
}
