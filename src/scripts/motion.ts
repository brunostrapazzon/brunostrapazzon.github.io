// ---------- motion ----------
// Whether the page moves: the visitor's choice from the header button (kept in localStorage) wins over the
// system's setting. The head script in Base.astro writes the result on <html data-motion> before the first paint,
// so the CSS and every script read the same answer; changing it reloads the page, so nothing listens for changes.
export const KEY = "motion";
export const reduced = () => document.documentElement.dataset.motion === "reduce";
