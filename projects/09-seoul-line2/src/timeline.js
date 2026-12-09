// timeline.js - the one clock both the picture and the sound read, so they cannot drift.
//
// 15 s at 30 fps = 450 frames. 0 to 0.4 s: still, before the first train. 0.4 to ~13.9 s: the
// service day runs linearly, from a little before the first train to a little after the last.
// ~13.9 to 15 s: the line is still.

export const FPS = 30;
export const FRAMES = 450;
export const DURATION = FRAMES / FPS; // seconds
export const DAY_F0 = 12;
export const DAY_F1 = 418;

// service-day window shown, from the dataset summary
export function dayWindow(summary) {
  return { t0: Math.floor((summary.firstMin - 20) / 5) * 5, t1: Math.ceil((summary.lastMin + 10) / 5) * 5 };
}

const clamp = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

// frame (may be fractional) -> minute of the service day
export function minuteAt(win, frame) {
  return win.t0 + clamp((frame - DAY_F0) / (DAY_F1 - DAY_F0)) * (win.t1 - win.t0);
}

// minute of the service day -> seconds into the video (inverse of minuteAt inside the day)
export function secondAt(win, minute) {
  const f = DAY_F0 + ((minute - win.t0) / (win.t1 - win.t0)) * (DAY_F1 - DAY_F0);
  return f / FPS;
}

// timetable minutes covered by one frame (used for motion blur)
export const minutesPerFrame = (win) => (win.t1 - win.t0) / (DAY_F1 - DAY_F0);
