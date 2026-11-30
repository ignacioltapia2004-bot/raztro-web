const MINUTE = 60;
const WEEKS = 8;
const LEVELS = [0, 5, 10];

// Each row is seconds of easy jogging, seconds of recovery walking, and number of repeats.
const INTERVALS = [
  [30, 90, 6], [45, 90, 6], [60, 90, 6], [90, 90, 6], [120, 90, 6],
  [150, 90, 5], [180, 90, 5], [240, 90, 4], [300, 90, 3], [360, 90, 3],
  [480, 120, 2], [600, 120, 2], [720, 120, 2], [900, 120, 1], [1080, 120, 1],
];

export function createPlan(level, days, previous) {
  const goal = days * WEEKS;
  const done = previous
    ? Math.min(goal, Math.floor(previous.done / previous.days) * days + Math.min(days, previous.done % previous.days))
    : 0;
  return { level, days, done };
}

export function readPlan(saved) {
  if (!LEVELS.includes(saved?.level) || ![2,3].includes(saved.days)
    || !Number.isInteger(saved.done) || saved.done < 0 || saved.done > saved.days * WEEKS) return null;
  return { level: saved.level, days: saved.days, done: saved.done };
}

export function beginnerSession(plan, index = plan.done) {
  if (index < 0 || index >= plan.days * WEEKS) return null;
  const week = Math.floor(index / plan.days);
  const day = index % plan.days;
  const offset = LEVELS.indexOf(plan.level) * 3;
  const [jog, walk, repeats] = INTERVALS[offset + week];
  const phases = [{ label: 'Camina para calentar', seconds: 5 * MINUTE }];
  for (let i = 0; i < repeats; i += 1) {
    phases.push({ label: 'Trota suave', seconds: jog }, { label: 'Camina', seconds: walk });
  }
  phases.push({ label: 'Camina para terminar', seconds: 5 * MINUTE });
  return { index, week: week + 1, day: day + 1, jog, walk, repeats, phases,
    seconds: phases.reduce((sum, phase) => sum + phase.seconds, 0) };
}

export function phaseAt(session, seconds) {
  let elapsed = 0;
  for (const [index, phase] of session.phases.entries()) {
    elapsed += phase.seconds;
    if (seconds < elapsed) {
      return { label: phase.label, remaining: elapsed - seconds, next: session.phases[index + 1]?.label };
    }
  }
  return null;
}

export function readWeight(value) {
  const kg = Number(value);
  return Number.isFinite(kg) && kg >= 20 && kg <= 500 ? kg : null;
}

export function activeCalories(kg, meters, seconds) {
  if (!readWeight(kg) || !Number.isFinite(meters) || meters <= 0 || !Number.isFinite(seconds) || seconds <= 0 || seconds > 25) return 0;
  const kph = meters / seconds * 3.6;
  if (kph < 1.5 || kph > 30) return 0;
  // Approximate categories from the 2024 Adult Compendium, excluding resting energy.
  const met = kph < 4.5 ? 2.8 : kph < 5.6 ? 3.8 : kph < 6.5 ? 4.8 : kph < 8 ? 6.5
    : kph < 9.6 ? 8.5 : kph < 11.2 ? 9.3 : kph < 12.8 ? 11 : 12;
  return (met - 1) * 3.5 * kg / 200 * (seconds / MINUTE);
}
