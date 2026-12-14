import { Analytics } from './analytics.js';

const PREFERENCE_KEY = 'mvm_analytics_consent';

export function createLocalDiagnosticsPreference() {
    // An unset preference uses local diagnostics. If storage cannot be read,
    // leave them off because an existing opt-out cannot be checked.
    let enabled = false;
    try { enabled = localStorage.getItem(PREFERENCE_KEY) !== 'denied'; } catch (_) {}

    let initialized = false;
    function apply() {
        Analytics.setEnabled(enabled);
        if (enabled && !initialized) {
            initialized = true;
            Analytics.init();
        }
    }

    apply();
    return {
        read: () => enabled,
        write(value) {
            enabled = Boolean(value);
            try { localStorage.setItem(PREFERENCE_KEY, enabled ? 'granted' : 'denied'); } catch (_) {}
            apply();
        }
    };
}
