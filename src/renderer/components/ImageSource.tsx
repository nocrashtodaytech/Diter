import React from 'react';
import { api } from '../api';
import { useI18n } from '../i18n';
import { Folder } from './Icons';

/** 官方镜像下载源：稳定官方下载页（非直链，避免链接失效） */
const SOURCES: { name: string; url: string; tag?: string }[] = [
  { name: 'Ubuntu', url: 'https://ubuntu.com/download/desktop', tag: 'LTS' },
  { name: 'Debian', url: 'https://www.debian.org/distrib/' },
  { name: 'Fedora', url: 'https://fedoraproject.org/workstation/download' },
  { name: 'Arch Linux', url: 'https://archlinux.org/download/' },
  { name: 'Linux Mint', url: 'https://linuxmint.com/download.php' },
  { name: 'openSUSE', url: 'https://get.opensuse.org/desktop/' },
  { name: 'Kali Linux', url: 'https://www.kali.org/get-kali/' },
  { name: 'Manjaro', url: 'https://manjaro.org/download/' },
  { name: 'Pop!_OS', url: 'https://pop.system76.com/' },
  { name: 'Windows 11', url: 'https://www.microsoft.com/software-download/windows11', tag: 'MS' },
];

export function ImageSource({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const open = (url: string) => {
    api().openExternal(url);
  };

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
        <h3>{t('imageSource')}</h3>
        <p className="history-meta" style={{ marginTop: 4, marginBottom: 14 }}>
          {t('imageSourceSub')}
        </p>

        <div className="src-list">
          {SOURCES.map((s) => (
            <button className="src-item" key={s.name} onClick={() => open(s.url)}>
              <span className="src-orb">
                <Folder size={16} />
              </span>
              <span className="src-name">{s.name}</span>
              {s.tag && <span className="src-tag">{s.tag}</span>}
              <span className="src-arrow">↗</span>
            </button>
          ))}
        </div>

        <div className="modal-actions">
          <button className="btn primary" onClick={onClose}>
            {t('close')}
          </button>
        </div>
      </div>
    </div>
  );
}
