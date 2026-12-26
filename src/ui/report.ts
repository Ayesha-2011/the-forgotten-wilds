import { BRAND } from '../config/branding';
import { h } from '../core/dom';
import { ACHIEVEMENTS } from '../data/achievements';
import { getInvestigation, INVESTIGATIONS } from '../data/investigations';
import type { InvestigationDef } from '../data/types';
import { WORLDS } from '../data/worlds';
import type { Services } from '../app/services';
import { buildReport } from '../systems/field-report';
import { DIFFICULTY } from '../config/player';
import type { InvestigationRecord } from '../systems/save';
import { indicatorValue, SIM_MONTHS, simulate, type SimPoint } from '../systems/simulation';
import { icon } from './icons';

const GRADE = { good: 'Recovering', partial: 'Partly recovering', poor: 'Not recovering' } as const;
const TWO_YEARS = 'after two simulated years';

/** Drag across to compare the site before and after. */
export function compare(before: string, after: string): HTMLElement {
  const top = h('div', { class: 'cmp-top' }, h('img', { src: before, alt: 'The site before restoration' }));
  const range = h('input', { type: 'range', min: 0, max: 100, value: 50, 'aria-label': 'Compare before and after', oninput: () => set(Number(range.value)) });
  const line = h('i', { class: 'cmp-line' });
  const set = (v: number) => {
    top.style.clipPath = `inset(0 ${100 - v}% 0 0)`;
    line.style.left = `${v}%`;
  };
  set(50);
  return h('figure', { class: 'compare' }, h('div', { class: 'cmp-frame' }, h('img', { src: after, alt: 'The site after simulated restoration' }), top, line, range), h('figcaption', null, h('span', null, 'BEFORE RESTORATION'), h('span', null, 'AFTER SIMULATED RESTORATION')));
}

/** Plant health over the simulated months, with and without the plan. */
export function outcomeChart(plan: SimPoint[], baseline: SimPoint[]): HTMLElement {
  const W = 420, H = 150;
  const path = (pts: SimPoint[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${((p.month / SIM_MONTHS) * W).toFixed(1)} ${(H - 8 - p.plants * (H - 20)).toFixed(1)}`).join('');
  const el = document.createElement('figure');
  el.className = 'chart';
  const end = (pts: SimPoint[]) => H - 8 - pts[pts.length - 1].plants * (H - 20);
  const gap = Math.abs(end(plan) - end(baseline)) < 16 ? 16 : 0;
  const ay = end(plan) + 4, by = end(baseline) + 4 + (end(baseline) >= end(plan) ? gap : -gap);
  el.innerHTML = `<svg viewBox="0 0 ${W + 104} ${H + 22}" role="img" aria-label="Plant health over 24 months with your plan and with no action">
    ${[0, 0.5, 1].map((v) => `<line x1="0" x2="${W}" y1="${H - 8 - v * (H - 20)}" y2="${H - 8 - v * (H - 20)}" class="rule"/>`).join('')}
    <path d="${path(baseline)}" class="base"/><path d="${path(plan)}" class="plan"/>
    <text x="${W + 8}" y="${ay}" class="plan-t">Your plan</text><text x="${W + 8}" y="${by}" class="base-t">No action</text>
    ${[0, 6, 12, 18, 24].map((m) => `<text x="${(m / 24) * W}" y="${H + 16}" text-anchor="${m === 0 ? 'start' : m === 24 ? 'end' : 'middle'}">${m ? `${m} mo` : 'Start'}</text>`).join('')}</svg>`;
  el.append(h('figcaption', null, 'Modelled plant health'));
  return el;
}

function indicatorTable(def: InvestigationDef, points: SimPoint[], baseline: SimPoint[]): HTMLElement {
  const last = points[points.length - 1], none = baseline[baseline.length - 1];
  const f = (v: number, d = 0) => v.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });
  return h('table', { class: 'indicators' }, h('thead', null, h('tr', null, ['', 'Before', 'Your plan', 'No action'].map((t) => h('th', null, t)))),
    h('tbody', null, def.indicators.map((i) => {
      const v = indicatorValue(def, i, last);
      const good = v >= i.normal[0] && v <= i.normal[1];
      return h('tr', null, h('th', { scope: 'row' }, i.label, i.unit && h('small', null, i.unit)), h('td', null, f(indicatorValue(def, i, points[0]), i.digits)), h('td', { class: good ? 'good' : '' }, f(v, i.digits)), h('td', null, f(indicatorValue(def, i, none), i.digits)));
    })));
}

/** First screen after the restoration: what changed and why. */
export function resultsScreen(record: InvestigationRecord, unlocked: InvestigationDef | null, a: { report: () => void; map: () => void; again: () => void }): HTMLElement {
  const def = getInvestigation(record.locationId);
  const sim = simulate(def, record.decision.actionIds);
  const r = buildReport(record);
  const { score } = record;
  return h('main', { class: 'results' }, h('div', { class: 'results-in paper' },
    h('header', null, h('p', null, def.name), h('h1', null, GRADE[record.grade]), h('p', { class: 'lead' }, def.outcome[record.grade])),
    record.before && record.after ? compare(record.before, record.after) : null,
    h('p', { class: 'faint' }, `This is a simplified model of how the site might respond, shown ${TWO_YEARS}. Real places take longer and are less certain.`),
    h('div', { class: 'results-cols' },
      h('section', null, h('h2', null, 'What changed'), outcomeChart(sim.points, sim.baseline), indicatorTable(def, sim.points, sim.baseline)),
      h('section', null, h('h2', null, 'Your reasoning'),
        h('p', null, h('b', null, r.decision.diagnosis), '. ', r.decision.feedback),
        r.decision.actions.map((x) => h('p', null, h('b', null, x.title), '. ', x.feedback)),
        record.grade !== 'good' && h('div', { class: 'missed' }, h('h3', null, 'Clues worth another look'), h('ul', null, def.evidence.filter((e) => e.key && (e.likelihood[def.diagnoses.find((d) => d.correct)!.id] ?? 0) > 0.7 && !record.decision.citedIds.includes(e.id)).slice(0, 3).map((e) => h('li', null, h('b', null, e.name), `. ${e.labNote}`)))),
        r.decision.timedOut && h('p', { class: 'faint' }, 'This decision came after the deadline.'))),
    h('section', { class: 'score' }, h('h2', null, `${score.rating}, ${score.total} of 100`), h('ul', null, score.lines.map((l) => h('li', null, h('span', null, l.label), h('i', null, h('u', { style: { width: `${(l.earned / l.max) * 100}%` } })), h('b', null, `${l.earned}/${l.max}`), h('small', null, l.note))))),
    unlocked && h('p', { class: 'unlocked' }, icon('compass'), `${unlocked.name} is now open on the map.`),
    h('footer', null, h('button', { class: 'btn primary', autofocus: true, onclick: a.map }, 'Return to the map'), h('button', { class: 'btn', onclick: a.report }, 'Read the field report'), record.grade !== 'good' && h('button', { class: 'btn', onclick: a.again }, 'Investigate again'))));
}

export function reportSheet(record: InvestigationRecord): HTMLElement {
  const r = buildReport(record);
  const def = getInvestigation(record.locationId);
  const sim = simulate(def, record.decision.actionIds);
  const part = (n: number, title: string, ...body: (Node | string | null | false | (Node | null)[])[]) => h('section', null, h('h2', null, h('span', null, String(n)), title), ...body);
  return h('article', { class: 'report paper' },
    h('header', null, h('div', null, h('p', null, BRAND.network), h('h1', null, r.title), h('p', null, `${def.environment}. ${def.chapter}.`)), h('dl', null, h('dt', null, 'Report'), h('dd', null, r.code), h('dt', null, 'Filed'), h('dd', null, r.date), h('dt', null, 'Status'), h('dd', null, GRADE[r.grade]))),
    part(1, 'Investigation summary', h('p', null, r.summary)),
    part(2, 'Environmental problem', h('p', null, r.problem)),
    part(3, 'Evidence collected', h('table', { class: 'evidence-table' }, h('tbody', null, r.evidence.map((e) => h('tr', null, h('td', null, h('code', null, e.tag)), h('th', { scope: 'row' }, e.name, e.cited && h('small', null, 'Cited')), h('td', null, e.note)))))),
    part(4, 'Analysis findings', h('p', null, r.findings.text), h('p', { class: 'source' }, `Source: ${r.findings.source}`), r.leafNotes.length > 0 && h('ul', null, r.leafNotes.map((l) => h('li', null, l)))),
    part(5, 'Decision', h('p', null, h('b', null, r.decision.diagnosis), '. ', r.decision.feedback), h('ul', null, r.decision.actions.map((x) => h('li', null, h('b', null, x.title), '. ', x.feedback))), r.decision.timedOut && h('p', { class: 'faint' }, 'Decided after the deadline.')),
    part(6, 'Simulated outcome', record.before && record.after ? compare(record.before, record.after) : null, h('p', null, r.outcome), h('div', { class: 'report-out' }, outcomeChart(sim.points, sim.baseline), indicatorTable(def, sim.points, sim.baseline)), h('p', { class: 'faint' }, 'Modelled for this game. Not a measurement of a real place.')),
    part(7, 'What we learned', h('ul', null, r.facts.map((f) => h('li', null, f)))),
    part(8, 'A question to keep', h('p', { class: 'question' }, r.reflection)),
    h('aside', { class: 'thread' }, h('h2', null, icon('thread'), r.thread.title), h('p', null, r.thread.text)));
}

export function openReport(s: Services, record: InvestigationRecord): void {
  const el = h('div', { class: 'modal scroll', role: 'dialog', 'aria-label': 'Field report', onclick: (e: Event) => { if (e.target === el) close(); } }, h('div', { class: 'report-wrap' }, h('button', { class: 'icon-btn', 'aria-label': 'Close report', onclick: () => close() }, icon('close')), reportSheet(record)));
  s.audio.play('page');
  const close = s.ui.open(el, { onClose: () => s.audio.play('close') });
}

/** Everything earned so far, on one sheet. */
export function openProgress(s: Services): void {
  const { records, achievements } = s.saves.data;
  const p = s.progress.points();
  const stat = (n: number | string, label: string) => h('div', null, h('b', null, String(n)), h('span', null, label));
  const el = h('div', { class: 'modal scroll', role: 'dialog', 'aria-label': 'Your progress', onclick: (e: Event) => { if (e.target === el) close(); } }, h('div', { class: 'report-wrap' }, h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: () => close() }, icon('close')),
    h('article', { class: 'progress paper' },
      h('header', null, h('img', { src: s.portraits.player, alt: 'Your investigator' }), h('div', null, h('h1', null, 'Field record'), h('div', { class: 'stats' }, stat(`${p.completed}/${p.total}`, 'investigations'), stat(p.investigation.toLocaleString('en-GB'), 'investigation points'), stat(p.knowledge, 'knowledge points')))),
      h('section', null, h('h2', null, 'The Withering Forest'), h('ul', { class: 'sites' }, INVESTIGATIONS.map((d) => {
        const r = records[d.id], st = s.progress.status(d);
        return h('li', { class: st }, h('div', null, h('b', null, d.name), h('small', null, r ? `${GRADE[r.grade]}. Best score ${r.bestTotal}. ${DIFFICULTY[r.difficulty].label}.` : st === 'locked' ? `Opens after ${getInvestigation(d.unlockAfter!).name}.` : st === 'active' ? 'In progress.' : 'Ready to visit.')), r ? h('button', { class: 'btn small', onclick: () => openReport(s, r) }, 'Report') : icon(st === 'locked' ? 'lock' : 'compass'));
      }))),
      h('section', null, h('h2', null, 'Achievements'), h('ul', { class: 'badges' }, ACHIEVEMENTS.map((a) => h('li', { class: achievements[a.id] ? 'got' : '' }, icon(a.glyph), h('div', null, h('b', null, a.title), h('small', null, a.how)))))),
      h('section', null, h('h2', null, 'Further afield'), h('ul', { class: 'worlds' }, WORLDS.filter((w) => !w.playable).map((w) => h('li', null, h('b', null, w.name), h('small', null, `${w.teaser} Not in this version.`))))))));
  s.audio.play('page');
  const close = s.ui.open(el, { onClose: () => s.audio.play('close') });
}
