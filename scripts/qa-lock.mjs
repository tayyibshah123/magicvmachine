import { closeSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The unit fixtures, profiler and campaigns compete for the same machine even
// across worktrees. Only workers spawned by the owning check may share its lock.
export function acquireCheckLock() {
    const path = join(tmpdir(), 'magic-v-machine-check.lock');
    for (;;) {
        let fd;
        try {
            fd = openSync(path, 'wx');
        } catch (error) {
            if (error.code !== 'EEXIST') throw error;
            const owner = Number(readFileSync(path, 'utf8'));
            if (!Number.isSafeInteger(owner) || owner <= 0) throw Error('Check lock is being acquired. Try again.');
            if (owner === process.ppid && process.env.MVM_CHECK_PARENT === String(owner)) return;
            try { process.kill(owner, 0); }
            catch (e) {
                if (e.code !== 'ESRCH') throw e;
                unlinkSync(path);
                continue;
            }
            throw Error('Another game check is running (process ' + owner + '). Wait for its report before starting a new check.');
        }
        try { writeFileSync(fd, String(process.pid)); } finally { closeSync(fd); }
        process.once('exit', () => {
            try { if (readFileSync(path, 'utf8') === String(process.pid)) unlinkSync(path); }
            catch (e) { if (e.code !== 'ENOENT') console.error(e); }
        });
        return;
    }
}
