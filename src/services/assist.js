// Dynamic difficulty assist (§3.3).
// After 3 consecutive losses to the same sector boss, lower boss HP by
// 10% on the next eligible attempt. Show it in run details and at entry
// to the boss fight. Disabled entirely on any Ascension above zero.
//
// State lives in localStorage so it survives reloads.

const KEY_LOSSES = 'mvm_assist_losses_sector';
const KEY_ACTIVE = 'mvm_assist_active';

// localStorage helpers — Safari Private mode + Capacitor edge cases
// can throw on read OR write. Default to "no assist active" on failure.
const _read = (key) => { try { return localStorage.getItem(key); } catch (_) { return null; } };
const _write = (key, val) => { try { localStorage.setItem(key, val); } catch (_) {} };
const _remove = (key) => { try { localStorage.removeItem(key); } catch (_) {} };

export const Assist = {
    eligible(game) {
        return !game.assistDisabled && !game._practiceSession && !game._firstLaunchSession
            && !game.challengeMode && !game.archiveMode && !game._endlessActive && !game.isDailyRun
            && !game.customRunModifiers?.size && game._getRunAscension() === 0;
    },

    recordLoss(sector) {
        const key = KEY_LOSSES + sector;
        const v = (parseInt(_read(key), 10) || 0) + 1;
        _write(key, String(v));
        if (v >= 3 && !this.isActive(sector, 0)) {
            _write(KEY_ACTIVE + sector, '1');
        }
        return v;
    },

    // Run details and boss entry both read the committed value. A blocked
    // localStorage write should never announce a benefit we cannot apply.
    activeFor(game, sector = game.sector) {
        return this.eligible(game) && this.isActive(sector, 0);
    },

    recordWin(sector) {
        _remove(KEY_LOSSES + sector);
        _remove(KEY_ACTIVE + sector);
    },

    // Returns the HP multiplier to apply to bosses for the given sector, or
    // 1.0 if no assist is active.
    hpMultiplier(sector, ascension) {
        return this.isActive(sector, ascension) ? 0.9 : 1.0;
    },

    isActive(sector, ascension) {
        if (ascension && ascension > 0) return false;
        return _read(KEY_ACTIVE + sector) === '1';
    }
};
