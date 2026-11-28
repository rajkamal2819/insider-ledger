// Addresses inside the console page. Every matter and tab has its own, so an officer can share or bookmark it:
//   /                      matters        /setup  /lab
//   /matter/<id>           register       /matter/<id>/spread | /exposure | /record | /close
// Paths are relative to the app's page URL (view.createHistory).

export const SECTIONS = ['register', 'spread', 'exposure', 'record', 'close'] as const;
export type Section = (typeof SECTIONS)[number];
export type Top = 'matters' | 'setup' | 'lab';
export interface Route {
  top: Top;
  matter: string | null;
  section: Section;
}
export const HOME: Route = { top: 'matters', matter: null, section: 'register' };

export const parseRoute = (path: string): Route => {
  const p = (path ?? '').split('/').filter(Boolean);
  if (p[0] === 'setup') return { ...HOME, top: 'setup' };
  if (p[0] === 'lab') return { ...HOME, top: 'lab' };
  if (p[0] === 'matter' && p[1]) {
    const section = (SECTIONS as readonly string[]).includes(p[2] ?? '') ? (p[2] as Section) : 'register';
    let matter: string;
    try {
      matter = decodeURIComponent(p[1]);
    } catch {
      return HOME;
    }
    return { top: 'matters', matter, section };
  }
  return HOME;
};
export const routePath = (r: Route): string =>
  r.top === 'setup' ? '/setup' : r.top === 'lab' ? '/lab' : r.matter ? `/matter/${encodeURIComponent(r.matter)}${r.section === 'register' ? '' : `/${r.section}`}` : '/';

