// Run simctl in the foreground from Node. A Bash background job can inherit
// ignored SIGINT and never finalise its QuickTime file when the test ends.
import { spawn } from 'node:child_process';
import { openSync, closeSync, fstatSync, readSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { createInterface } from 'node:readline';

const [seconds, command, ...args] = process.argv.slice(2);
if (!(Number(seconds) > 0) || !command) throw new Error('Missing time limit or command');
function start(program, options, capture = false) {
    const child = spawn(program, options, { stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit', detached: true });
    child.done = new Promise(resolve => {
        child.once('error', error => { console.error(error.message); resolve(127); });
        child.once('exit', code => resolve(code ?? 1));
    });
    return child;
}
function running(child) {
    return child?.pid && child.exitCode === null && child.signalCode === null;
}
function signal(child, value) {
    if (!running(child)) return;
    try { process.kill(-child.pid, value); }
    catch (error) { if (error.code !== 'ESRCH') throw error; }
}
async function stop(child, interrupt = false) {
    if (interrupt) {
        signal(child, 'SIGINT');
        await Promise.race([child.done, sleep(12_000, null, { ref: false })]);
    }
    if (!running(child)) return;
    signal(child, 'SIGTERM');
    await Promise.race([child.done, sleep(3_000, null, { ref: false })]);
    signal(child, 'SIGKILL');
}

// Only upload a playable, finalised QuickTime recording. Check the top-level
// media and index atoms without reading hundreds of MB into the runner.
function finalised(path) {
    let file;
    try {
        file = openSync(path, 'r');
        const size = fstatSync(file).size, header = Buffer.alloc(16);
        const atoms = new Set();
        for (let offset = 0; offset + 8 <= size;) {
            if (readSync(file, header, 0, 16, offset) < 8) return false;
            let length = header.readUInt32BE();
            if (length === 1) length = Number(header.readBigUInt64BE(8));
            if (!length) length = size - offset;
            if (length < 8 || offset + length > size) return false;
            if (length > 16) atoms.add(header.toString('ascii', 4, 8));
            offset += length;
        }
        return atoms.has('moov') && atoms.has('mdat');
    } catch { return false; }
    finally { if (file !== undefined) closeSync(file); }
}

const { MVM_MOVIE: output, MVM_PHONE: udid, MVM_REWARD: reward } = process.env;
const stopRequests = [];
const stopByHost = reward && udid && process.env.IOS_RUNTIME === '27.2';
let video, finishing, cap, screenshot;
function finishCapture() {
    if (!video || finishing) return;
    clearTimeout(cap);
    console.log('Finalising cold launch recording');
    finishing = stop(video, true);
}
const task = start(command, args, Boolean(output || reward));
if (output || reward) {
    const lines = createInterface({ input: task.stdout });
    lines.on('line', line => {
        console.log(line);
        if (stopByHost && running(task) && line.trim() === 'MVM_SIMULATOR_STOP_REQUEST') {
            // Only close the test application on this job's disposable
            // simulator. XCTest independently waits for .notRunning.
            const close = start('xcrun', ['simctl', 'terminate', udid, 'uk.co.tayyibshah.magicvmachine']);
            const limit = setTimeout(() => void stop(close), 120_000);
            stopRequests.push(close.done.finally(() => clearTimeout(limit)));
        }
        // Video capture and UI automation compete for limited simulator
        // resources. Only record the uninstrumented release boot.
        if (output && !video && running(task) && line === 'MVM_RECORD_LAUNCH') {
            video = start('xcrun', ['simctl', 'io', udid, 'recordVideo', '--codec=h264', output]);
            cap = setTimeout(finishCapture, 80_000);
        }
        // A secondary capture if the result bundle cannot be exported. The
        // test itself also attaches the screenshot before terminating.
        if (reward && !stopByHost && !screenshot && running(task) && line.includes('MVM_CAPTURE_REWARD')) {
            screenshot = start('xcrun', ['simctl', 'io', udid, 'screenshot', reward]);
            const timeLimit = setTimeout(() => void stop(screenshot), 60_000);
            screenshot.done.then(() => clearTimeout(timeLimit));
        }
    });
}
const deadline = setTimeout(() => {
    console.error('::error::' + command + ' exceeded ' + seconds + ' seconds');
    process.exitCode = 124;
    void stop(task);
}, Number(seconds) * 1000);
for (const name of ['SIGTERM', 'SIGINT']) process.once(name, () => {
    process.exitCode = 1;
    void stop(task);
});
const status = await task.done;
clearTimeout(deadline);
if (screenshot) await screenshot.done;
process.exitCode ||= status;
if (stopByHost && (!stopRequests.length || (await Promise.all(stopRequests)).some(code => code !== 0))) {
    console.error('::error::Missing or failed simulator termination');
    process.exitCode ||= 1;
}
if (output && !video) {
    console.error('::error::Release did not signal start of recording');
    process.exitCode ||= 1;
}
if (video) {
    finishCapture();
    await finishing;
    if (!finalised(output)) {
        console.error('::error::Simulator recording did not close cleanly');
        process.exitCode ||= 1;
    }
}
