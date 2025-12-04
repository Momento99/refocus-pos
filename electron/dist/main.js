"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
// electron/main.ts
const electron_1 = require("electron");
const electron_updater_1 = require("electron-updater");
const node_path_1 = __importDefault(require("node:path"));
const node_fs_1 = __importDefault(require("node:fs"));
const node_http_1 = __importDefault(require("node:http"));
const node_child_process_1 = require("node:child_process");
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOSTNAME || '127.0.0.1';
// жёсткий полноэкран как F11
const KIOSK_ALWAYS = true;
let winCashier = null;
let winCustomer = null;
let nextProc = null;
const PRELOAD_PATH = node_path_1.default.join(__dirname, 'preload.js');
const log = (...a) => console.log(`[${new Date().toISOString()}]`, ...a);
const delay = (ms) => new Promise((res) => setTimeout(res, ms));
async function waitHttpOk(url, tries = 80, pauseMs = 250) {
    for (let i = 0; i < tries; i++) {
        const ok = await new Promise((resolve) => {
            const req = node_http_1.default.get(url, (res) => {
                res.resume();
                const code = res.statusCode ?? 0;
                resolve(code >= 200 && code < 500);
            });
            req.on('error', () => resolve(false));
            req.setTimeout(1500, () => {
                req.destroy();
                resolve(false);
            });
        });
        if (ok)
            return true;
        await delay(pauseMs);
    }
    return false;
}
/**
 * Ищем standalone server.js в нескольких местах.
 */
function paths() {
    const isPackaged = electron_1.app.isPackaged;
    const roots = [
        electron_1.app.getAppPath(),
        process.resourcesPath,
        node_path_1.default.join(process.resourcesPath, 'app'),
        process.cwd()
    ];
    let serverJs;
    let chosenRoot;
    for (const root of roots) {
        const candidate = node_path_1.default.join(root, '.next', 'standalone', 'server.js');
        if (node_fs_1.default.existsSync(candidate)) {
            serverJs = candidate;
            chosenRoot = root;
            break;
        }
    }
    if (!serverJs) {
        const fallbackRoot = isPackaged ? node_path_1.default.join(process.resourcesPath, 'app') : process.cwd();
        const fallbackServer = node_path_1.default.join(fallbackRoot, '.next', 'standalone', 'server.js');
        if (node_fs_1.default.existsSync(fallbackServer)) {
            serverJs = fallbackServer;
            chosenRoot = fallbackRoot;
        }
    }
    const appRoot = chosenRoot ?? (isPackaged ? node_path_1.default.join(process.resourcesPath, 'app') : process.cwd());
    const standaloneDir = serverJs ? node_path_1.default.dirname(serverJs) : node_path_1.default.join(appRoot, '.next', 'standalone');
    const staticDir = node_path_1.default.join(standaloneDir, '.next', 'static');
    const publicDir = node_path_1.default.join(appRoot, 'public');
    const nodeExe = node_path_1.default.join(process.resourcesPath, 'runtime', 'node-win-x64', 'node.exe');
    return { isPackaged, resourcesPath: process.resourcesPath, appRoot, serverJs: serverJs ?? '', standaloneDir, staticDir, publicDir, nodeExe };
}
async function startNext() {
    const p = paths();
    log('App root      =', p.appRoot);
    log('.next static  =', p.staticDir);
    log('server.js     =', p.serverJs || '(not found)');
    if (!p.serverJs || !node_fs_1.default.existsSync(p.serverJs)) {
        throw new Error(`server.js not found at ${p.serverJs || '(unknown)'}`);
    }
    const env = {
        ...process.env,
        PORT: String(PORT),
        HOSTNAME: HOST,
        NODE_ENV: 'production',
        NEXT_PUBLIC_DIR: p.publicDir,
        NEXT_STATIC_DIR: p.staticDir
    };
    const useNode = p.isPackaged && node_fs_1.default.existsSync(p.nodeExe) ? p.nodeExe : process.execPath;
    log(p.isPackaged ? 'Using packaged node =' : 'Using current node  =', useNode);
    nextProc = (0, node_child_process_1.spawn)(useNode, [p.serverJs], {
        cwd: p.standaloneDir,
        env,
        stdio: 'pipe',
        windowsHide: true
    });
    nextProc.stdout.on('data', (b) => log('[next]', String(b).trim()));
    nextProc.stderr.on('data', (b) => log('[next]', String(b).trim()));
    nextProc.on('exit', (code) => log('[next] exited with code', code));
    const base = `http://${HOST}:${PORT}`;
    const ok = await waitHttpOk(base);
    if (!ok)
        throw new Error(`Next not reachable at ${base}`);
    log('Next is ready at', base);
}
function boundsForDisplay(d) {
    const { x, y, width, height } = d.bounds;
    return { x, y, width, height };
}
function createBrowser(url, display) {
    // отключим http cache, чтобы не залипал старый css/js
    electron_1.app.commandLine.appendSwitch('disable-http-cache');
    const kiosk = KIOSK_ALWAYS;
    const win = new electron_1.BrowserWindow({
        ...boundsForDisplay(display),
        show: false,
        kiosk,
        fullscreen: kiosk,
        frame: !kiosk ? true : false,
        autoHideMenuBar: true,
        backgroundColor: '#000000',
        webPreferences: {
            preload: PRELOAD_PATH, // ← ВАЖНО: подключаем preload
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true
        }
    });
    // никаких новых окон из приложения
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e, targetUrl) => {
        const base = `http://${HOST}:${PORT}`;
        if (!targetUrl.startsWith(base))
            e.preventDefault();
    });
    win.on('ready-to-show', () => win.show());
    win.on('closed', () => { });
    win.loadURL(url, { httpReferrer: `http://${HOST}:${PORT}/` }).catch((e) => {
        log('Load failed', e?.message || e);
    });
    return win;
}
async function createWindows() {
    try {
        await electron_1.session.defaultSession.clearCache();
    }
    catch { }
    const displays = electron_1.screen.getAllDisplays();
    if (!displays.length)
        throw new Error('No displays found');
    const primary = electron_1.screen.getPrimaryDisplay();
    const secondary = displays.find((d) => d.id !== primary.id) || primary;
    const cashierUrl = `http://${HOST}:${PORT}/pos/login`;
    const customerUrl = `http://${HOST}:${PORT}/customer-screen`;
    log('Opening cashier on display:', primary.id, primary.bounds);
    winCashier = createBrowser(cashierUrl, primary);
    log('Opening customer on display:', secondary.id, secondary.bounds);
    winCustomer = createBrowser(customerUrl, secondary);
    // лёгкий приоритет кассира
    winCashier.on('focus', () => winCashier?.setAlwaysOnTop(false));
    winCustomer.on('focus', () => winCustomer?.setAlwaysOnTop(true, 'screen-saver'));
}
/* ─────────────────────────────
   IPC: системное выключение ОС
   ───────────────────────────── */
function run(cmd, args) {
    return new Promise((resolve, reject) => {
        try {
            const p = (0, node_child_process_1.spawn)(cmd, args, { stdio: 'ignore', windowsHide: true });
            p.on('error', reject);
            // нам не надо ждать gracefull — если команда ушла, ОС погасит всё
            // но для порядка дождёмся быстрого exit
            p.on('exit', (code) => (code === 0 || code === null) ? resolve() : reject(new Error(`exit ${code}`)));
            // небольшой таймаут: считаем, что команда ушла
            setTimeout(() => resolve(), 300);
        }
        catch (e) {
            reject(e);
        }
    });
}
async function shutdownOS() {
    log('[shutdown] requested');
    if (process.platform === 'win32') {
        const sys32 = process.env['WINDIR'] ? node_path_1.default.join(process.env['WINDIR'], 'System32') : 'C:\\Windows\\System32';
        const exe = node_path_1.default.join(sys32, 'shutdown.exe');
        const cmd = node_fs_1.default.existsSync(exe) ? exe : 'shutdown';
        await run(cmd, ['/s', '/t', '0', '/f']).catch(() => { /* попробуем без /f */ return run(cmd, ['/s', '/t', '0']); });
        return;
    }
    if (process.platform === 'linux') {
        // порядок попыток: systemd → classic
        try {
            await run('systemctl', ['poweroff', '-i']);
            return;
        }
        catch { }
        try {
            await run('shutdown', ['-h', 'now']);
            return;
        }
        catch { }
        await run('poweroff', []);
        return;
    }
    if (process.platform === 'darwin') {
        // на маке через AppleScript
        await run('osascript', ['-e', 'tell application "System Events" to shut down']);
        return;
    }
    throw new Error(`Unsupported platform: ${process.platform}`);
}
electron_1.ipcMain.handle('system:shutdown', async () => {
    try {
        await shutdownOS();
        // на всякий случай останавливаем свои процессы
        try {
            winCashier?.destroy();
        }
        catch { }
        try {
            winCustomer?.destroy();
        }
        catch { }
        if (nextProc) {
            try {
                nextProc.kill();
            }
            catch { }
        }
        return { ok: true };
    }
    catch (e) {
        log('[shutdown] failed:', e?.message || e);
        return { ok: false, error: String(e?.message || e) };
    }
});
function initAutoUpdater() {
    if (!electron_1.app.isPackaged) {
        log('[update] auto-update disabled in dev mode');
        return;
    }
    try {
        electron_updater_1.autoUpdater.autoDownload = true;
        electron_updater_1.autoUpdater.on('checking-for-update', () => {
            log('[update] checking for update...');
        });
        electron_updater_1.autoUpdater.on('update-available', (info) => {
            log('[update] update available:', info.version);
        });
        electron_updater_1.autoUpdater.on('update-not-available', () => {
            log('[update] no updates available');
        });
        electron_updater_1.autoUpdater.on('error', (err) => {
            log('[update] error:', err?.message || err);
        });
        electron_updater_1.autoUpdater.on('download-progress', (progress) => {
            const percent = Math.round(progress.percent || 0);
            log('[update] download progress:', `${percent}%`);
        });
        electron_updater_1.autoUpdater.on('update-downloaded', async () => {
            log('[update] update downloaded');
            const targetWin = winCashier || winCustomer;
            // если окна по какой-то причине нет — просто ставим молча
            if (!targetWin) {
                log('[update] no window, installing silently');
                electron_updater_1.autoUpdater.quitAndInstall();
                return;
            }
            try {
                const result = await electron_1.dialog.showMessageBox(targetWin, {
                    type: 'info',
                    buttons: ['Обновить и перезапустить', 'Позже'],
                    defaultId: 0,
                    cancelId: 1,
                    title: 'Обновление Refocus POS',
                    message: 'Доступна новая версия Refocus POS. Обновить сейчас?'
                });
                if (result.response === 0) {
                    log('[update] user accepted, quitting & installing');
                    setImmediate(() => {
                        electron_updater_1.autoUpdater.quitAndInstall();
                    });
                }
                else {
                    log('[update] user postponed update');
                }
            }
            catch (e) {
                log('[update] dialog failed:', e);
            }
        });
        log('[update] init, calling checkForUpdatesAndNotify');
        electron_updater_1.autoUpdater.checkForUpdatesAndNotify().catch((err) => {
            log('[update] checkForUpdates failed:', err?.message || err);
        });
    }
    catch (e) {
        log('[update] init failed:', e);
    }
}
/* ───────────────────────────── */
const gotLock = electron_1.app.requestSingleInstanceLock();
if (!gotLock) {
    electron_1.app.quit();
}
else {
    electron_1.app.on('second-instance', () => {
        if (winCashier) {
            if (winCashier.isMinimized())
                winCashier.restore();
            winCashier.focus();
        }
    });
    electron_1.app.on('before-quit', () => {
        try {
            winCashier?.destroy();
        }
        catch { }
        try {
            winCustomer?.destroy();
        }
        catch { }
        if (nextProc) {
            try {
                nextProc.kill();
            }
            catch { }
        }
    });
    electron_1.app.on('window-all-closed', () => {
        if (process.platform !== 'darwin')
            electron_1.app.quit();
    });
    electron_1.app.whenReady().then(async () => {
        try {
            // автозапуск после входа в Windows
            if (electron_1.app.isPackaged) {
                try {
                    electron_1.app.setLoginItemSettings({ openAtLogin: true, path: process.execPath, args: [] });
                }
                catch { }
            }
            log('Using preload =', PRELOAD_PATH);
            await startNext();
            await createWindows();
            // запускаем автообновление (в dev само выключится)
            initAutoUpdater();
        }
        catch (e) {
            log('Startup failed:', e?.message || String(e));
            electron_1.dialog.showErrorBox('Startup failed', String(e?.message || e));
            electron_1.app.quit();
        }
    });
}
