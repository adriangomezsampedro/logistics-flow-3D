/** Slower than about 40 frames per second. */
const SLOW_FRAME = 1 / 40;
/** Slower than about 25 frames per second: the device itself is slow, not just limited to 30. */
const VERY_SLOW_FRAME = 1 / 25;
const FRAMES_MEASURED = 45;
/** Lowering the quality must save at least this share of the frame time to be worth it. */
const USEFUL_SAVING = 0.15;

/**
 * Chooses a quality level, 0 being the best. It goes down one level while frames
 * are slow. If the lowest level is not clearly faster and the page still runs near 30
 * frames per second, the device limits it (for example, to save battery), so it
 * returns to the best level.
 */
export class QualityControl {
  level = 0;
  private readonly lowest: number;
  private frames = 0;
  private time = 0;
  private firstAverage: number | null = null;
  private settled = false;

  constructor(levels: number) {
    this.lowest = levels - 1;
  }

  /** Adds the duration of a frame, in seconds. Returns true if the level has changed. */
  add(elapsed: number): boolean {
    if (this.settled) return false;
    this.time += elapsed;
    if (++this.frames < FRAMES_MEASURED) return false;
    const average = this.time / this.frames;
    this.time = 0;
    this.frames = 0;
    if (average <= SLOW_FRAME) return false;

    this.firstAverage ??= average;
    if (this.level < this.lowest) {
      this.level++;
      return true;
    }
    this.settled = true;
    const useful = average <= this.firstAverage * (1 - USEFUL_SAVING);
    if (useful || average > VERY_SLOW_FRAME) return false;
    this.level = 0;
    return true;
  }
}
