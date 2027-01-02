// Lifetime records are independent of the campaign. Each saved encounter carries
// a receipt so an interrupted write can finish without replaying the encounter.
const KEY = 'mvm_class_progress_v1';
const thresholds = [100, 300, 600, 1000, 1400];
const shared = { reroll: 100, mana: 200, ally: 300, combo: 400 };
const comboXP = { bloodstalker: 1000, annihilator: 1400, sentinel: 1400, summoner: 600 };
const moves = {
    tactician: [
        ['Volley', 'Hit the enemy and gain a reroll next turn.'],
        ['Guard', 'Gain Shield and draw a die next turn.'],
        ['Reroll command', 'Gain a reroll and draw a die next turn.'],
        ['Fallen Pawn', 'A lost Pawn gives you a reroll next turn.'],
        ['Boost', 'Spend Command to power up your next attack.']
    ],
    arcanist: [
        ['Spark', 'Hit the enemy and gain 1 Mana.'],
        ['Ice', 'Gain Shield and weaken the enemy.'],
        ['Fire', 'Choose Fire instead of Ice to deal damage.'],
        ['Fallen Wisp', 'A lost Wisp gives you Mana next turn.'],
        ['Lightning', 'Use your spell for an extra reroll.']
    ],
    bloodstalker: [
        ['Bite', 'Hit the enemy and heal 3 HP.'],
        ['Minor Tribute', 'Fill your Blood Pool and spend it on a Tribute.'],
        ['Major Tribute', 'With a full pool, pay 15% of max HP to strike and inflict Bleed.'],
        ['Feeding Frenzy', 'Combine two attacks and a defence die to heal.'],
        ['Grand Tribute', 'Spend a full pool on your strongest Tribute.']
    ],
    annihilator: [
        ['Blast', 'Hit the enemy through its Shield.'],
        ['Vent', 'Release Heat before the core overheats.'],
        ['Blood reroll', 'Pay HP to reroll when you have no tokens left.'],
        ['Bomb Bot counter', 'A bot destroyed with a charge left hits all enemies. Drop another ALLY die on it to add a charge.'],
        ['Overload', 'Combine dice to power up an attack.']
    ],
    sentinel: [
        ['Bash', 'Gain 10 Shield and hit the enemy.'],
        ['Aegis Plates', 'Charge your plates by gaining Shield.'],
        ['Counter', 'Strike back when your Shield breaks.'],
        ['Armoured Guardian', 'Guardians arrive with 10 Shield.'],
        ['Fortress', 'Combine defensive dice to gain 5 Thorns.']
    ],
    summoner: [
        ['Call', 'Hit an enemy and summon a Spirit if there is room.'],
        ['Sacred Grove', 'Pick a bloom to summon a Spirit.'],
        ['Wild Pack', 'Combine dice to strengthen your Spirits.'],
        ['Spirit revival', 'A fallen Spirit can return to battle.'],
        ['Apex', 'Grow the Grove to unleash Apex.']
    ]
};
const ids = Object.keys(moves);
const number = value => Number.isSafeInteger(value) && value >= 0;
const lessons = total => Object.keys(shared).filter(k => total >= shared[k]);
const validList = list => Array.isArray(list) && list.every(x => typeof x === 'string' && x.length <= 512);
function blank() {
    return { v: 1, revision: 0, xp: Object.fromEntries(ids.map(id => [id, 0])),
        shared: [], seen: [], run: null, wins: [] };
}
function parse(raw) {
    try {
        const p = JSON.parse(raw);
        if (p?.v !== 1 || !number(p.revision) || !p.xp || Object.keys(p.xp).length !== ids.length
            || !ids.every(id => number(p.xp[id])) || !validList(p.seen) || !validList(p.wins)
            || !(p.run == null || number(p.run)) || JSON.stringify(p.shared) !==
            JSON.stringify(lessons(ids.reduce((sum, k) => sum + p.xp[k], 0)))) return null;
        return p;
    } catch { return null; }
}
let profile = null, loaded = null, onFailure;
function persist(next) {
    const raw = JSON.stringify(next);
    localStorage.setItem(KEY, raw);
    if (localStorage.getItem(KEY) !== raw) throw new Error('Class progress could not be verified');
    profile = next;
    loaded = raw;
}
export const Progress = {
    parse,
    get active() { return !!profile; },
    open(failure) {
        onFailure = failure;
        try {
            loaded = localStorage.getItem(KEY);
            profile = parse(loaded);
            if (loaded !== null) {
                if (profile && localStorage.getItem('mvm_profile_ready') !== '1') localStorage.setItem('mvm_profile_ready', '1');
                return !!profile;
            }
            if (localStorage.getItem('mvm_profile_ready') !== null) return false;
            persist(blank());
            localStorage.setItem('mvm_profile_ready', '1');
            return true;
        } catch { return false; }
    },
    current() {
        try { return !profile || localStorage.getItem(KEY) === loaded; } catch { return false; }
    },
    xp(id) { return profile?.xp[id] || 0; },
    milestones(id) {
        return (moves[id] || []).map(([name, description], i) => ({ xp: thresholds[i], name, description }));
    },
    next(id, xp = this.xp(id)) { return this.milestones(id).find(m => m.xp > xp) || null; },
    // Standalone combat (previews, shared presets and practice) has no career.
    has(id, xp) { return !profile || this.xp(id) >= xp; },
    shared(key) { return !profile || profile.shared.includes(key); },
    classCombo(id) { return this.shared('combo') && this.has(id, comboXP[id] || 0); },
    unlockedShared(key, award) {
        if (!profile || !award) return false;
        // The receipt can be displayed again after its XP has been credited.
        const before = ids.reduce((sum, id) => sum + (id === award.classId ? award.before : this.xp(id)), 0);
        return before < shared[key] && before + award.amount >= shared[key];
    },
    seen(key) { return !profile || profile.seen.includes(key); },
    mark(key) {
        if (this.seen(key)) return true;
        try {
            if (!this.current()) throw new Error('Stale profile');
            persist({ ...profile, revision: profile.revision + 1, seen: [...profile.seen, key] });
            return true;
        } catch { return onFailure?.(() => this.mark(key)) ?? false; }
    },
    plan(game, type) {
        if (!profile || game._practiceSession || game._sharedGauntletStarted) return null;
        const run = game.runStartedAt || 0, classId = game.player.classId;
        const mode = game.archiveMode ? 'archive' : game._endlessActive ? 'endless' : game.challengeMode ? 'challenge' : 'campaign';
        const id = JSON.stringify([run, mode, game.sector, game.map?.currentIdx, type]);
        if (profile.run === run && profile.wins.includes(id)) return null;
        const before = this.xp(classId), amount = type === 'boss' ? 200 : type === 'elite' ? 150 : 100;
        const after = before + amount;
        return { run, id, classId, before, amount, after,
            unlocks: this.milestones(classId).filter(m => m.xp > before && m.xp <= after) };
    },
    validAward(a) {
        return !!a && number(a.run) && validList([a.id]) && ids.includes(a.classId) && number(a.before)
            && [100, 150, 200].includes(a.amount) && number(a.after) && a.after === a.before + a.amount
            && Array.isArray(a.unlocks) && a.unlocks.every(m => number(m?.xp) && validList([m.name, m.description]))
            && JSON.stringify(a.unlocks.map(m => m.xp)) === JSON.stringify(thresholds.filter(xp => xp > a.before && xp <= a.after));
    },
    commit(a) {
        if (!profile || !a) return;
        if (!this.validAward(a) || !this.current()) throw new Error('Class receipt or save changed');
        const wins = a.run === profile.run ? profile.wins : [];
        if (wins.includes(a.id)) return;
        if (this.xp(a.classId) !== a.before) throw new Error('Class XP does not match receipt');
        const xp = { ...profile.xp, [a.classId]: a.after };
        persist({ ...profile, revision: profile.revision + 1, run: a.run, wins: [...wins, a.id], xp,
            shared: lessons(Object.values(xp).reduce((sum, n) => sum + n, 0)) });
    },
    module(id) {
        if (!profile) return true;
        if (['reroll_chip','gamblers_chip','dice_cache','kinetic_battery','c_fracture'].includes(id)) return this.shared('reroll');
        if (['tidal_recycler','c_paradox','c_unstable_core','mana_up','mana_syphon','mana_battery','solar_battery','hex_fragment','recycle_bin','munitions_belt','echo_chamber',
            'dervish_mode','spark_battery','pressure_valve','overcharge_vent','flux_overload','c_void_siphon',
            'voodoo_doll','overcharge_chip','reckless_drive','static_capacitor','c_overclock'].includes(id)) return this.shared('mana');
        if (['minion_core','wisp_hp','neural_link','shard_reactor','swarm_beacon','ghost_cache','warden_protocol',
            'nano_forge','phalanx_drive','c_thanatos'].includes(id)) return this.shared('ally');
        if (id === 'tacticians_eye') return this.shared('combo');
        if (id === 'vermilion_hunger') return this.has('bloodstalker', 300);
        return true;
    },
    die(d) {
        if (d?.slot === 'minion') return this.shared('ally');
        if (d?.slot === 'mana' || d?.cost > 0 || !d?.slot) return this.shared('mana');
        return true;
    }
};
