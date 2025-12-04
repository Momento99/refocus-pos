// electron/preload.ts
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('system', {
  shutdown: async () => {
    try {
      const res = await ipcRenderer.invoke('system:shutdown');
      if (res && res.ok) return true;
      throw new Error(res?.error || 'shutdown failed');
    } catch (e) {
      // прокидываем ошибку рендереру, если нужно её показать
      throw e;
    }
  },
});

// можешь оставить на здоровье — вдруг где-то используешь
contextBridge.exposeInMainWorld('refocus', {
  version: '1.0.0',
});
