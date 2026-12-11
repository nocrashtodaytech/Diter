import React, { useEffect, useState } from 'react';
import type { Device } from '../types';
import { api } from '../api';
import { useI18n } from '../i18n';
import { Drive, Folder, X } from './Icons';

const gb = (n: number) => {
  if (!Number.isFinite(n) || n <= 0) return '—';
  const v = n / 1024 ** 3;
  return v >= 10 ? `${v.toFixed(1)} GB` : `${v.toFixed(2)} GB`;
};

const VENTOY_SITE = 'https://www.ventoy.net/';

/** 多镜像启动盘（Ventoy）：检测 Ventoy 盘，把多个镜像复制进数据分区 */
export function VentoyPanel({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const [devices, setDevices] = useState<Device[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [isVentoy, setIsVentoy] = useState(false);
  const [images, setImages] = useState<string[]>([]);
  const [copying, setCopying] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api()
      .listDevices({ imageSize: 0, allowUnknownBus: false })
      .then((r) => {
        const list = (r.devices || []).filter((d) => d.selectable);
        setDevices(list);
        if (list.length === 1) select(list[0].id);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const select = (id: string) => {
    setSelectedId(id);
    setIsVentoy(false);
    setDone(false);
    setError('');
    setDetecting(true);
    api()
      .detectVentoy(id)
      .then((r) => {
        setIsVentoy(!!r.isVentoy);
        setDetecting(false);
      })
      .catch(() => setDetecting(false));
  };

  const pick = async () => {
    const paths = await api().pickImage();
    if (paths && paths.length) {
      setImages((cur) => [...new Set([...cur, ...paths])]);
      setDone(false);
      setError('');
    }
  };

  const removeImage = (p: string) => setImages((cur) => cur.filter((x) => x !== p));

  const copy = async () => {
    if (!selectedId || !images.length) return;
    setCopying(true);
    setError('');
    try {
      await api().copyToVentoy({ deviceId: selectedId, imagePaths: images });
      setDone(true);
    } catch (e: any) {
      setError(e?.message || t('unknownError'));
    } finally {
      setCopying(false);
    }
  };

  const selected = devices.find((d) => d.id === selectedId) || null;

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 500 }}>
        <h3>{t('ventoy')}</h3>
        <p className="history-meta" style={{ marginTop: 4, marginBottom: 14 }}>
          {t('ventoySub')}
        </p>

        {/* 设备选择 */}
        <div className="history-meta" style={{ marginBottom: 6 }}>
          {t('sectionDevice')}
        </div>
        {devices.length === 0 ? (
          <p style={{ fontSize: 13 }}>{t('noDisk')}</p>
        ) : (
          <div className="ventoy-devices">
            {devices.map((d) => (
              <button
                key={d.id}
                className={`ventoy-device ${selectedId === d.id ? 'on' : ''}`}
                onClick={() => select(d.id)}
              >
                <Drive size={15} />
                <span className="ventoy-device-name">{d.name}</span>
                <span className="ventoy-device-size">{gb(d.size)}</span>
              </button>
            ))}
          </div>
        )}

        {/* Ventoy 检测结果 */}
        {selected && detecting && <p style={{ fontSize: 13 }}>{t('checkingUpdate')}</p>}
        {selected && !detecting && isVentoy && (
          <div className="ventoy-ok">{t('ventoyDetected')}</div>
        )}
        {selected && !detecting && !isVentoy && (
          <div className="ventoy-warn">
            <div>{t('ventoyNotDetected')}</div>
            <div className="history-meta" style={{ marginTop: 4 }}>
              {t('ventoyInstallGuide')}
            </div>
            <button className="btn ghost sm" style={{ marginTop: 8 }} onClick={() => api().openExternal(VENTOY_SITE)}>
              {t('ventoyOpenSite')}
            </button>
          </div>
        )}

        {/* 镜像选择 */}
        {isVentoy && (
          <>
            <div className="history-meta" style={{ margin: '12px 0 6px' }}>
              {t('queue')} · {images.length}
            </div>
            {images.length > 0 && (
              <div className="ventoy-images">
                {images.map((p) => (
                  <div className="ventoy-image" key={p}>
                    <span className="ventoy-image-name">{p.split('/').pop()}</span>
                    <button className="queue-x" onClick={() => removeImage(p)}>
                      <X size={11} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <button className="btn ghost" onClick={pick} disabled={copying}>
              <Folder size={14} style={{ marginRight: 6 }} />
              {t('selectVentoyImages')}
            </button>
          </>
        )}

        {done && <div className="ventoy-ok">{t('ventoyCopied')}</div>}
        {error && <div className="history-error" style={{ marginTop: 10 }}>{error}</div>}

        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose} disabled={copying}>
            {t('close')}
          </button>
          {isVentoy && (
            <button className="btn primary" onClick={copy} disabled={copying || !images.length}>
              {copying ? t('ventoyCopying') : t('copyToVentoy')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
