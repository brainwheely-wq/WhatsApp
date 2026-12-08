import type { DesktopSettings } from '../shared/types';

export interface DesktopBridgeApi {
  isElectron: boolean;
  platform: string;
  applyDesktopSettings: (settings: DesktopSettings) => Promise<void>;
  notify: (title: string, body: string) => void;
  getSystemMetrics: () => Promise<{ rssMb: number; platform: string }>;
  minimizeToTray: () => void;
}

declare global {
  interface Window {
    nexoElectron?: {
      platform: string;
      applySettings: (settings: DesktopSettings) => Promise<void>;
      showNotification: (title: string, body: string) => void;
      getMetrics: () => Promise<{ rssMb: number; platform: string }>;
      minimizeToTray: () => void;
    };
  }
}

export const desktopBridge: DesktopBridgeApi = {
  isElectron: typeof window !== 'undefined' && Boolean(window.nexoElectron),
  platform: typeof window !== 'undefined' && window.nexoElectron ? window.nexoElectron.platform : 'Web / Windows PWA',
  async applyDesktopSettings(settings: DesktopSettings) {
    if (window.nexoElectron) {
      await window.nexoElectron.applySettings(settings);
    }
  },
  notify(title: string, body: string) {
    if (window.nexoElectron) {
      window.nexoElectron.showNotification(title, body);
      return;
    }
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification(title, { body });
    }
  },
  async getSystemMetrics() {
    if (window.nexoElectron) {
      return window.nexoElectron.getMetrics();
    }
    const res = await fetch('/api/health');
    const data = (await res.json()) as { rssMb?: number };
    return { rssMb: data.rssMb || 0, platform: navigator.platform || 'Web' };
  },
  minimizeToTray() {
    if (window.nexoElectron) {
      window.nexoElectron.minimizeToTray();
    }
  },
};
