import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { chromium, webkit } from '@playwright/test';

export function findBrowser(brand, executable) {
    assert(['brave','chrome'].includes(brand));
    if (executable) {
        const file = resolve(executable);
        assert(existsSync(file), 'Cannot find browser ' + file);
        return file;
    }
    const brave = brand === 'brave';
    const windows = brave
        ? 'BraveSoftware/Brave-Browser/Application/brave.exe'
        : 'Google/Chrome/Application/chrome.exe';
    const mac = brave ? 'Brave Browser' : 'Google Chrome';
    const paths = [
        ...[process.env.ProgramFiles, process.env.LOCALAPPDATA, process.env['ProgramFiles(x86)']]
            .filter(Boolean)
            .map((dir) => join(dir, windows)),
        '/Applications/' + mac + '.app/Contents/MacOS/' + mac,
        brave ? '/usr/bin/brave-browser' : '/usr/bin/google-chrome'
    ];
    const path = paths.find(existsSync);
    assert(path, 'Provide --executable with the installed ' + brand + ' binary');
    return path;
}

export async function browserIdentity(engine, executablePath, channel) {
    assert(!(channel && executablePath), 'Choose a single browser channel or executable');
    const options = engine === 'webkit' ? {} : { executablePath, channel, args: ['--enable-gpu'] };
    const browser = await (engine === 'webkit' ? webkit : chromium).launch(options);
    try {
        return { engine, version: browser.version(), executablePath: executablePath || null, channel: channel || null };
    } finally { await browser.close(); }
}
