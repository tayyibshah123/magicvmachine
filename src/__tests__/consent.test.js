import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Analytics } from '../services/analytics.js';
import { createLocalDiagnosticsPreference } from '../services/consent.js';

const key = 'mvm_analytics_consent';

beforeEach(() => {
    localStorage.clear();
    vi.spyOn(Analytics, 'setEnabled').mockImplementation(() => {});
    vi.spyOn(Analytics, 'init').mockImplementation(() => {});
});

afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
});

describe('local diagnostics preference', () => {
    it('enables diagnostics silently when there is no explicit choice', () => {
        expect(createLocalDiagnosticsPreference().read()).toBe(true);
        expect(localStorage.getItem(key)).toBeNull();
        expect(Analytics.setEnabled).toHaveBeenCalledWith(true);
        expect(Analytics.init).toHaveBeenCalledTimes(1);
    });

    it.each([['granted', true], ['denied', false]])('honours the stored %s choice', (choice, enabled) => {
        localStorage.setItem(key, choice);
        expect(createLocalDiagnosticsPreference().read()).toBe(enabled);
        expect(localStorage.getItem(key)).toBe(choice);
        expect(Analytics.setEnabled).toHaveBeenCalledWith(enabled);
        expect(Analytics.init).toHaveBeenCalledTimes(Number(enabled));
    });

    it('writes Settings choices and starts one session on the first enable', () => {
        localStorage.setItem(key, 'denied');
        const preference = createLocalDiagnosticsPreference();
        preference.write(true);
        expect(preference.read()).toBe(true);
        expect(localStorage.getItem(key)).toBe('granted');
        preference.write(false);
        expect(preference.read()).toBe(false);
        expect(localStorage.getItem(key)).toBe('denied');
        preference.write(true);
        expect(Analytics.setEnabled.mock.calls).toEqual([[false], [true], [false], [true]]);
        expect(Analytics.init).toHaveBeenCalledTimes(1);
    });

    it('keeps logging off until explicitly enabled if storage cannot be read', () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('Blocked', 'SecurityError'); });
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Blocked', 'SecurityError'); });
        const preference = createLocalDiagnosticsPreference();
        expect(preference.read()).toBe(false);
        expect(Analytics.init).not.toHaveBeenCalled();
        preference.write(true);
        expect(preference.read()).toBe(true);
        expect(Analytics.init).toHaveBeenCalledTimes(1);
    });
});
