/**
 * A tempo that can change without the beat jumping: the count of beats at any time, and
 * the time of any beat. Pure, so it runs on whatever clock it is given; the experience
 * gives it the time sound reaches the player (see `Experience.musicTime`).
 */
export class BeatClock {
  private bpmValue: number;
  private anchorTime: number;
  private anchorBeat = 0;

  constructor(bpm = 90, startTime = 0) {
    this.bpmValue = validBpm(bpm);
    this.anchorTime = startTime;
  }

  get bpm(): number {
    return this.bpmValue;
  }

  /** Seconds per beat at the current tempo. */
  get period(): number {
    return 60 / this.bpmValue;
  }

  /** Changes tempo from `time` on. The beat count carries on from where it was. */
  setBpm(bpm: number, time: number): void {
    this.anchorBeat = this.beatAt(time);
    this.anchorTime = time;
    this.bpmValue = validBpm(bpm);
  }

  /**
   * Moves the clock onto another timeline: the beat count at `to` becomes what it was at
   * `from`. For switching between clocks that read differently.
   */
  rebase(from: number, to: number): void {
    this.anchorBeat = this.beatAt(from);
    this.anchorTime = to;
  }

  /** Beats counted at `time`, with a fraction: 3.5 is halfway from the fourth beat to the fifth. */
  beatAt(time: number): number {
    return this.anchorBeat + ((time - this.anchorTime) * this.bpmValue) / 60;
  }

  /** The time beat `beat` falls on, at the current tempo. */
  timeOfBeat(beat: number): number {
    return this.anchorTime + ((beat - this.anchorBeat) * 60) / this.bpmValue;
  }

  /** How far through the current beat `time` is, 0 (on it) to just under 1. */
  phase(time: number): number {
    const beat = this.beatAt(time);
    return beat - Math.floor(beat);
  }

  /**
   * The nearest beat to `time` on a grid of `division` steps per beat (2 is eighths), and
   * how far off `time` is in seconds: negative is early, positive late.
   */
  nearest(time: number, division = 1): { readonly beat: number; readonly offset: number } {
    const steps = Math.max(1, Math.round(division));
    const beat = Math.round(this.beatAt(time) * steps) / steps;
    return { beat, offset: time - this.timeOfBeat(beat) };
  }
}

function validBpm(bpm: number): number {
  return Number.isFinite(bpm) && bpm > 0 ? bpm : 90;
}
