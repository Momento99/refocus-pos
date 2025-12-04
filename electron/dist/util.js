"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.findTerminalCode = findTerminalCode;
exports.shutdownMachine = shutdownMachine;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const node_os_1 = __importDefault(require("node:os"));
const node_child_process_1 = require("node:child_process");
function findTerminalCode() {
    // 1) env
    if (process.env.REF_TERM_CODE)
        return process.env.REF_TERM_CODE;
    // 2) системные места
    const candidates = process.platform === 'win32'
        ? [
            'C:\\ProgramData\\refocus\\terminal.json',
            node_path_1.default.join(process.cwd(), 'terminal.json')
        ]
        : process.platform === 'darwin'
            ? [
                '/Library/Application Support/refocus/terminal.json',
                node_path_1.default.join(process.cwd(), 'terminal.json')
            ]
            : [
                '/etc/refocus/terminal.json',
                node_path_1.default.join(process.cwd(), 'terminal.json')
            ];
    for (const file of candidates) {
        try {
            if (node_fs_1.default.existsSync(file)) {
                const j = JSON.parse(node_fs_1.default.readFileSync(file, 'utf-8'));
                if (j?.terminal_code)
                    return String(j.terminal_code);
            }
        }
        catch { }
    }
    // 3) fallback: SK-<hostname>
    const host = node_os_1.default.hostname().replace(/[^a-z0-9]/gi, '').slice(0, 6).toUpperCase();
    return `SK-${host || 'XX'}`;
}
function shutdownMachine() {
    return new Promise((resolve, reject) => {
        let cmd;
        if (process.platform === 'win32') {
            cmd = 'shutdown /s /t 0';
        }
        else if (process.platform === 'darwin') {
            cmd = 'osascript -e \'tell app "System Events" to shut down\'';
        }
        else {
            // требуется право без пароля: polkit/sudoers для systemctl poweroff
            cmd = 'systemctl poweroff || poweroff';
        }
        (0, node_child_process_1.exec)(cmd, (err) => (err ? reject(err) : resolve()));
    });
}
