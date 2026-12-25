export const $ = <T extends HTMLElement = HTMLElement>(q: string, r: ParentNode = document) => r.querySelector(q) as T;
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export function el(html: string): HTMLElement { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild as HTMLElement; }
export const txt = (e: HTMLElement | null, s: string) => { if (e && e.textContent !== s) e.textContent = s; };
export const mmss = (s: number) => { s = Math.max(0, Math.ceil(s)); return `${(s / 60) | 0}:${String(s % 60).padStart(2, '0')}`; };
