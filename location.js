import { distance } from './geo.js';

export const START_ACCURACY = 20;
export const COURSE_ACCURACY = 20;
export const STALE_AFTER = 40_000;
const OPTIONS = { enableHighAccuracy: true, maximumAge: 0, timeout: 5000 };

export function readFix(position, now = Date.now()) {
  if (!position?.coords) return null;
  const { latitude: lat, longitude: lon, accuracy } = position.coords;
  const timestamp = position.timestamp;
  if (![lat,lon,accuracy,timestamp].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lon) > 180
    || accuracy <= 0 || timestamp > now + 3000 || now - timestamp > 30_000) return null;
  return { lat, lon, accuracy, timestamp };
}

export function trackFixStatus(previous, fix) {
  if (fix.accuracy > (previous ? COURSE_ACCURACY : START_ACCURACY)) return 'coarse';
  if (!previous) return 'accept';
  const elapsed = (fix.timestamp - previous.timestamp) / 1000;
  if (elapsed <= 0) return 'ignore';
  const segment = distance(previous, fix);
  const uncertainty = 3.5;
  if (elapsed > STALE_AFTER / 1000) return 'gap';
  if (segment < uncertainty) return 'ignore';
  return segment > Math.max(26 + uncertainty, elapsed * 9) ? 'jump' : 'accept';
}

export class LiveLocation {
  #provider;
  #onUpdate;
  #generation = 0;
  #watch = null;
  #refreshing = false;

  fix = null;
  status = 'off';

  constructor(provider, onUpdate) {
    this.#provider = provider;
    this.#onUpdate = onUpdate;
  }

  start() {
    if (!this.#provider) {
      this.#report('unsupported');
      return;
    }
    if (this.#watch !== null) {
      this.refresh();
      return;
    }
    const generation = ++this.#generation;
    this.#report('locating');
    try {
      const watch = this.#provider.watchPosition(
        position => this.#receive(generation, position),
        error => this.#error(generation, error),
        OPTIONS,
      );
      if (this.#generation === generation) this.#watch = watch;
      else this.#provider.clearWatch(watch);
    } catch {
      this.#report('unavailable');
    }
  }

  refresh() {
    if (this.#watch === null || this.#refreshing) return;
    const generation = this.#generation;
    this.#refreshing = true;
    const done = callback => value => {
      if (generation !== this.#generation) return;
      this.#refreshing = false;
      callback(value);
    };
    try {
      this.#provider.getCurrentPosition(
        done(position => this.#receive(generation, position)),
        done(error => this.#error(generation, error)),
        OPTIONS,
      );
    } catch {
      this.#refreshing = false;
      if (!this.fix || Date.now()-this.fix.timestamp > STALE_AFTER) this.#report('unavailable');
    }
  }

  stop() {
    this.#clearWatch();
    this.#report('off');
  }

  #clearWatch() {
    this.#generation += 1;
    if (this.#watch !== null) this.#provider.clearWatch(this.#watch);
    this.#watch = null;
    this.#refreshing = false;
    this.fix = null;
  }

  #receive(generation, position) {
    if (generation !== this.#generation) return;
    const fix = readFix(position);
    if (!fix || (this.fix && fix.timestamp <= this.fix.timestamp)) return;
    this.fix = fix;
    this.#report(fix.accuracy <= COURSE_ACCURACY ? 'ready' : 'coarse', fix);
  }

  #error(generation, error) {
    if (generation !== this.#generation) return;
    if (error.code === 1) {
      this.#clearWatch();
      this.#report('blocked');
    } else {
      this.#report('unavailable');
    }
  }

  #report(status, freshFix) {
    this.status = status;
    this.#onUpdate(freshFix);
  }
}
