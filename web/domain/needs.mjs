// Core physiology. Pure functions; no clock, economy, learning or persistence mutation.
export const needKeys = Object.freeze(['energy', 'satiety', 'hydration', 'hygiene', 'health', 'stress']);
const clamp = value => Math.max(0, Math.min(100, value));

export function initialNeeds() {
  return { energy: 85, satiety: 85, hydration: 85, hygiene: 90, health: 100, stress: 10 };
}

export function restoredNeeds() {
  return Object.fromEntries(needKeys.map(key => [key, key === 'stress' ? 0 : 100]));
}

export function validNeeds(state) {
  return state != null && needKeys.every(key =>
    Number.isFinite(state[key]) && state[key] >= 0 && state[key] <= 100);
}

// Quality uses pre-activity values, before any recovery or consumption.
export function learningQuality(state) {
  return Math.max(.15, Math.min(1, state.energy / 45, state.satiety / 40,
    state.hydration / 40, state.health / 60, 1 - state.stress / 130));
}

// Exactly one simulated hour. The caller supplies the executed (not merely planned)
// activity; the caller owns time, costs, travel, learning, events and logging.
export function advanceNeeds(state, id, activity) {
  const energy = clamp(state.energy + (activity.energy || 0));
  const satiety = clamp(state.satiety - 3 + (activity.satiety || 0));
  const hydration = clamp(state.hydration - 2.5 + (activity.hydration || 0));
  const hygiene = clamp(state.hygiene - 1 + (activity.hygiene || 0));
  const stress = clamp(state.stress + (activity.stress || 0));
  const deficits = [energy, satiety, hydration, hygiene].filter(value => value < 15).length;
  const health = clamp(state.health - (deficits * .4) - (stress > 90 ? .2 : 0)
    + (deficits === 0 && stress < 70 && id === 'sleep' ? .35 : 0));
  return { needs: { energy, satiety, hydration, hygiene, health, stress }, deficits };
}

// Needs policy proposes a care action. The engine retains affordability,
// routing and execution; explicit travel currently bypasses this policy.
export function prioritizeCare(state, id, activityEnergy, canAffordFood) {
  if (state.hydration < 12 && id !== 'sleep' && id !== 'eat') return 'water';
  if (state.energy < 10 && (activityEnergy || 0) < 0) return 'sleep';
  if (state.satiety < 12 && canAffordFood && id !== 'sleep' && id !== 'eat') return 'eat';
  return id;
}
