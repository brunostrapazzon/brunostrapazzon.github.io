// Weaker GPUs: once a scene has settled, its drawn frames are timed, and the quality steps down when they come
// slower than 45 a second: first the resolution, then the glow.
export function watchQuality(settled: number, stepDown: (level: number) => void) {
  let frames = 0, spent = 0, level = 0;
  return {
    /** how many steps down so far (0 to 2) */
    get level() { return level; },
    /** one drawn frame, `dt` seconds long, `time` seconds after the start. Says whether it stepped down, so a frame
     *  that was going to be skipped draws instead (a resize clears the canvas) */
    sample(dt: number, time: number) {
      if (level > 1 || time < settled) return false;
      frames++; spent += dt;
      if (frames < 90) return false;
      const avg = spent / frames;
      frames = 0; spent = 0;
      if (avg < 1 / 45) return false;
      stepDown(++level);
      return true;
    },
  };
}
