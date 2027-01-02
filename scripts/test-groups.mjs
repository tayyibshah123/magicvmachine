// Each automated check has one reporting owner. Files may retain distinct
// unit, routing and real-renderer cases within that area.
export const TEST_GROUPS = {
  health: { label: 'Health and mechanics', files: ['damage-flow', 'self-destruct', 'support-action-deaths', 'combat-correctness', 'target-damage', 'module-effects', 'module-ranked-entities'] },
  decisions: { label: 'Dice and enemy decisions', files: ['dice', 'event-rewards', 'boss-intent', 'intent-preview', 'encounter-roster', 'dice-selection', 'reward-rarity', 'module-eligibility', 'module-ranks', 'bloodstalker-strategy', 'annihilator-strategy', 'campaign-input', 'campaign-diagnostics'] },
  actions: { label: 'Actions and turns', files: ['combat-lifecycle', 'settled-combat-actions', 'settled-secondary-effects', 'widget-combat-actions', 'ranked-combat'] },
  timing: { label: 'Timing and presentation', files: ['combat-control-status', 'presentation-completion', 'impact-timing', 'enemy-actions', 'sleep-pause', 'victory-reveal'] },
  saves: { label: 'Saves and progression', files: ['combat-recovery', 'save-migration', 'class-progress', 'save-storage', 'save-transactions', 'run-rules', 'run-mode-regressions', 'run-mode-persistence', 'streak', 'achievement-progress', 'build-achievements', 'combat-achievements'] },
  platform: { label: 'Browser and mobile behaviour', files: ['qa-runner', 'gesture', 'native-back', 'null-deref-guards', 'service-worker-lifecycle', 'edition-storage', 'ux-learning', 'cipher-practice', 'staged-onboarding', 'first-launch'] },
  services: { label: 'Supporting services', files: ['analytics', 'consent', 'sector-music', 'audio-assets', 'matchup-hints', 'share', 'fabricator'] }
};

export function groupFor(filename) {
  const name = filename.replaceAll('\\', '/').split('/').pop().replace(/\.test\.js$/, '');
  return Object.entries(TEST_GROUPS).find(([, group]) => group.files.includes(name))?.[0];
}
