/**
 * Development only: keeps React's "Performance Tracks" off unless asked for.
 *
 * A development build of React (19.2+) logs every component render to the
 * browser's performance timeline, together with a diff of the props that
 * changed. That diff walks a changed array of plain objects in full — its
 * "more than 100 properties" cut-off is not reached for entries it descends
 * into — so each render of the telegram list diffed every telegram in the
 * buffer, twice (`telegrams` and `readPhaseTelegrams`): about 200 000 entries
 * per render at 5 000 telegrams, growing with the buffer. Measured on the dev
 * server at 60 telegrams/s this was more than half of all main-thread time.
 *
 * React decides once, while `react-dom` loads, whether the timeline is
 * available (`console.timeStamp` and `performance.measure` both functions).
 * This module must therefore be the first import of the entry file: it hides
 * `console.timeStamp` for that moment, and {@link restoreConsoleTimeStamp}
 * puts it back once `react-dom` has loaded.
 *
 * To record React's tracks in the Performance panel, run
 * `localStorage.setItem('spectrum-knx.reactPerfTracks', '1')` and reload.
 *
 * Production builds are not affected: React logs nothing there, and the
 * bundler drops this code.
 */
export const REACT_PERF_TRACKS_KEY = 'spectrum-knx.reactPerfTracks';

let hidden: Console['timeStamp'] | null = null;

function tracksRequested(): boolean {
  try {
    return localStorage.getItem(REACT_PERF_TRACKS_KEY) === '1';
  } catch {
    return false;
  }
}

if (import.meta.env.DEV && typeof console.timeStamp === 'function' && !tracksRequested()) {
  hidden = console.timeStamp;
  (console as { timeStamp?: Console['timeStamp'] }).timeStamp = undefined;
}

/** Call after `react-dom` has loaded. */
export function restoreConsoleTimeStamp(): void {
  if (!hidden) return;
  console.timeStamp = hidden;
  hidden = null;
}
