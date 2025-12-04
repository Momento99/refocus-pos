"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
// electron/preload.ts
const electron_1 = require("electron");
electron_1.contextBridge.exposeInMainWorld('system', {
    shutdown: async () => {
        try {
            const res = await electron_1.ipcRenderer.invoke('system:shutdown');
            if (res && res.ok)
                return true;
            throw new Error(res?.error || 'shutdown failed');
        }
        catch (e) {
            // прокидываем ошибку рендереру, если нужно её показать
            throw e;
        }
    },
});
// можешь оставить на здоровье — вдруг где-то используешь
electron_1.contextBridge.exposeInMainWorld('refocus', {
    version: '1.0.0',
});
