export type Lang = 'zh' | 'zh-TW' | 'en' | 'ko' | 'ru' | 'ar';
export type Appearance = 'light' | 'dark' | 'system';

export type OsKind = 'windows' | 'macos' | 'linux' | 'unknown';

export interface Verdict {
  level: 'ok' | 'warn' | 'blocked';
  code: string | null;
  title: string;
  reason: string;
  advice: string;
}

export interface Volume {
  name: string;
  mount: string;
  fs: string;
}

export interface Device {
  id: string;
  node: string;
  rawNode: string;
  name: string;
  size: number;
  bus: string;
  busKind: 'usb' | 'sd' | 'internal' | 'virtual' | 'unknown';
  removable: boolean;
  internal: boolean;
  virtual: boolean;
  isSystemDisk: boolean;
  mountPoints: string[];
  volumes: Volume[];
  partitionScheme: string;
  writable: boolean;
  detail: string;
  platform: string;
  serial?: string;
  verdict: Verdict;
  selectable: boolean;
  selectableReason: string;
}

export interface DeviceListResult {
  ok: boolean;
  error?: string;
  platform: string;
  devices: Device[];
  safeCount: number;
  lockedCount: number;
}

export interface ImageTarget {
  os: OsKind;
  osLabel: string;
  version: string;
  arch: string;
  archLabel: string;
  confidence: number;
  evidence: string[];
}

export interface ImageInfo {
  ok: boolean;
  error?: string;
  path: string;
  fileName: string;
  size: number;
  label: string;
  kind: string;
  structures: {
    mbr?: boolean;
    gpt?: boolean;
    apm?: boolean;
    hfs?: boolean;
    apfs?: boolean;
    isRaw?: boolean;
    hfsVariant?: string | null;
  };
  target: ImageTarget;
  hasUefiBoot?: boolean;
  hasBiosBoot?: boolean;
  needsFat32Split?: boolean;
  supportsPersistence?: boolean;
  wimSize?: number;
  recommended: {
    scheme: string;
    filesystem: string;
    bootMode: string;
    note: string;
  };
}

export interface BootInfo {
  version: string;
  platform: NodeJS.Platform | string;
  arch: string;
  elevated: boolean;
  elevatedByArg: boolean;
  electron: string;
  language?: Lang;
  appearance?: Appearance;
  showDonate?: boolean;
  winSize?: 'big' | 'mid' | 'mini';
}

export interface UpdateAsset {
  name: string;
  url: string;
  size: number;
}

export interface UpdateInfo {
  ok: boolean;
  hasUpdate: boolean;
  current: string;
  latest: string;
  tagName?: string;
  notes?: string;
  htmlUrl?: string;
  asset?: UpdateAsset | null;
  error?: string;
}

export interface UpdateProgress {
  phase: 'downloading' | 'installing';
  pct: number;
  received: number;
  total: number;
  source?: number;
  sources?: number;
}

export interface UpdateState {
  status: 'idle' | 'checking' | 'available' | 'no-update' | 'downloading' | 'installing' | 'done' | 'error';
  info?: UpdateInfo | null;
  progress?: UpdateProgress | null;
  error?: string | null;
  result?: { mode: string; message?: string } | null;
}

export interface StartPayload {
  imagePath: string;
  imageInfo: ImageInfo;
  device: Device;
  options: { verify: boolean; persistence: boolean; allowUnknownBus: boolean; threads?: number | 'auto' };
}

export interface JobEvent {
  jobId?: string;
  kind: 'phase' | 'progress' | 'log' | 'done' | 'error' | 'cancelled';
  phase?: string;
  message?: string;
  pct?: number;
  speed?: number;
  eta?: number;
  bytesWritten?: number;
  totalBytes?: number;
  threads?: number;
  result?: any;
  error?: { code: string; message: string; detail?: string };
}

export interface HistoryEntry {
  id: string;
  time: number;
  type: 'write' | 'erase' | 'backup';
  result: 'success' | 'error' | 'cancelled';
  error?: string;
  logFile: string;
}

export interface DiterApi {
  boot(): Promise<BootInfo>;
  listDevices(opts: { imageSize: number; allowUnknownBus: boolean }): Promise<DeviceListResult>;
  pickImage(): Promise<string[]>;
  probeImage(path: string): Promise<ImageInfo>;
  start(payload: StartPayload): Promise<{ jobId: string }>;
  cancel(jobId: string): Promise<boolean>;
  eject(deviceId: string): Promise<{ ok: boolean; stderr?: string }>;
  erase(payload: { device: Device; options: { method?: 'zero' | 'random'; threads?: number | 'auto' } }): Promise<{ jobId: string }>;
  backup(payload: { device: Device; targetPath: string; options: { threads?: number | 'auto' } }): Promise<{ jobId: string }>;
  pickSave(opts: { defaultName?: string }): Promise<string | null>;
  getHistory(): Promise<HistoryEntry[]>;
  requestElevation(): Promise<{ ok: boolean; message?: string }>;
  unlockDevice(deviceId: string): Promise<{ ok: boolean; message?: string }>;
  assertWritable(p: { device: Device; imageSize: number; allowUnknownBus: boolean }): Promise<any>;
  reveal(path: string): Promise<{ needAuth?: boolean } | void>;
  readLog(path: string): Promise<{ ok: boolean; content?: string; error?: string; needAuth?: boolean }>;
  authorizeLogAccess(): Promise<{ ok: boolean; message?: string }>;
  detectVentoy(deviceId: string): Promise<{ isVentoy: boolean; dataDir?: string | null; error?: string }>;
  copyToVentoy(payload: { deviceId: string; imagePaths: string[] }): Promise<{ copied: { name: string; bytes: number }[]; dataDir: string }>;
  openExternal(url: string): Promise<void>;
  openTccSettings(): Promise<void>;
  markDonatePrompted(): Promise<void>;
  openDonate(): Promise<void>;
  getLanguage(): Promise<Lang>;
  setLanguage(lang: Lang, opts?: { default?: boolean }): Promise<Lang>;
  getAppearance(): Promise<Appearance>;
  setAppearance(a: Appearance): Promise<Appearance>;
  getSettings(): Promise<{ appearance: Appearance; defaultLanguage: boolean }>;
  checkUpdate(): Promise<UpdateInfo>;
  getUpdateState(): Promise<UpdateState>;
  downloadUpdate(asset: UpdateAsset): Promise<{ ok: boolean; mode?: string; message?: string; error?: string; alreadyInProgress?: boolean }>;
  finishUpdate(mode: string): Promise<void>;
  pathForFile(file: File): string;
  onEvent(cb: (e: JobEvent) => void): () => void;
  onOpenSettings(cb: () => void): () => void;
  onOpenAbout(cb: () => void): () => void;
  onOpenUpdate(cb: () => void): () => void;
  onOpenHistory(cb: () => void): () => void;
  onWinSize(cb: (s: 'big' | 'mid' | 'mini') => void): () => void;
  onUpdateProgress(cb: (p: UpdateProgress) => void): () => void;
  onUpdateAvailable(cb: (info: UpdateInfo) => void): () => void;
  onUpdateDone(cb: (r: { mode: string; message?: string }) => void): () => void;
  onUpdateError(cb: (err: { message: string }) => void): () => void;
  isDesktop: boolean;
}
