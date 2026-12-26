import { LEAF_CLASS_LABEL, renderLeaf, TRAY } from '../analysis/leaf';
import { SOURCE_LABEL, type AnalysisReport, type LeafFinding } from '../analysis/types';
import { h } from '../core/dom';
import type { EvidenceDef, InvestigationDef } from '../data/types';
import type { Services } from '../app/services';
import type { Difficulty } from '../config/player';
import type { ActiveInvestigation } from '../systems/save';
import { evidenceImage } from '../ui/art';

/** The leaf with the areas that swayed the network painted over it. */
export function attentionImage(item: EvidenceDef, leaf: LeafFinding): HTMLCanvasElement {
  const n = 220;
  const c = h('canvas', { width: n, height: n, role: 'img', 'aria-label': 'Leaf with the areas LeafNet used highlighted' });
  const g = c.getContext('2d')!;
  g.putImageData(new ImageData(new Uint8ClampedArray(renderLeaf(item.leaf!, n, { background: TRAY })), n, n), 0, 0);
  const m = leaf.mapSize;
  const heat = document.createElement('canvas');
  heat.width = heat.height = m;
  const hg = heat.getContext('2d')!;
  const img = hg.createImageData(m, m);
  leaf.attention.forEach((v, i) => img.data.set([214, 74 + v * 130, 34, Math.max(0, v - 0.3) * 250], i * 4));
  hg.putImageData(img, 0, 0);
  g.imageSmoothingQuality = 'high';
  g.globalCompositeOperation = 'multiply';
  g.drawImage(heat, 0, 0, n, n);
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 0.35;
  g.drawImage(heat, 0, 0, n, n);
  return c;
}

const bar = (label: string, share: number, strong: boolean) =>
  h('div', { class: `bar ${strong ? 'strong' : ''}` }, h('span', null, label), h('b', null, `${Math.round(share * 100)}%`), h('i', null, h('u', { style: { width: `${Math.max(1.5, share * 100)}%` } })));

export function reportView(def: InvestigationDef, r: AnalysisReport, difficulty: Difficulty): HTMLElement {
  const item = (id: string) => def.evidence.find((e) => e.id === id)!;
  const source = SOURCE_LABEL[r.source];
  const names = (ids: string[]) => ids.map((id) => item(id).name).join(', ');
  const shown = difficulty === 'relaxed' ? r.causes : difficulty === 'standard' ? r.causes.slice(0, 2) : [];
  return h('div', { class: 'analysis' },
    r.leaves.map((l) => h('section', { class: 'an-leaf' },
      h('div', { class: 'an-pics' }, evidenceImage(item(l.evidenceId)), attentionImage(item(l.evidenceId), l)),
      h('div', null, h('h3', null, item(l.evidenceId).name, h('code', null, item(l.evidenceId).tag)),
        l.ranked.slice(0, 3).map((x, i) => bar(LEAF_CLASS_LABEL[x.label], x.p, i === 0)),
        h('p', { class: 'source' }, h('strong', null, SOURCE_LABEL.leafnet.name), `. ${SOURCE_LABEL.leafnet.note} Took ${Math.max(1, Math.round(l.millis))} ms. The marked areas are where it looked.`)))),
    h('section', null, h('h3', null, 'What stands out'), h('ul', { class: 'an-list' }, r.characteristics.map((c) => h('li', null, c)))),
    h('section', null, h('h3', null, 'Possible causes'),
      shown.length
        ? shown.map((c, i) => h('div', { class: 'cause' }, bar(c.title, c.confidence, i === 0),
            c.supporting.length > 0 && h('p', null, h('b', null, 'Supported by '), names(c.supporting)),
            c.against.length > 0 && h('p', null, h('b', null, 'Does not fit '), names(c.against))))
        : h('p', null, 'On Challenge the analyser reports signals but does not name a cause. Weigh them yourself.'),
      difficulty === 'standard' && h('p', { class: 'faint' }, `${r.causes.length - shown.length} other explanations scored lower.`),
      shown.length > 0 && h('p', null, r.explanation)),
    h('section', { class: `certainty ${r.certainty}` }, h('h3', null, { low: 'Low certainty', moderate: 'Moderate certainty', high: 'High certainty' }[r.certainty]), h('p', null, r.certaintyNote)),
    h('section', null, h('h3', null, 'Next steps'), h('ul', { class: 'an-list' }, r.nextSteps.map((c) => h('li', null, c)))),
    h('p', { class: 'source' }, h('strong', null, r.model ? `${source.name} (${r.model})` : source.name), `. ${source.note}`));
}

/** Choose evidence, run the analysis, read the result. */
export function analysisPanel(s: Services, def: InvestigationDef, active: ActiveInvestigation, onRun: (share: number) => void, onDone: () => void): HTMLElement {
  const items = def.evidence.filter((e) => active.collected.includes(e.id));
  const chosen = new Set(active.analysis?.submitted ?? items.map((e) => e.id));
  const out = h('div', { class: 'an-out', tabindex: '0', 'aria-live': 'polite' });
  const run = h('button', { class: 'btn primary', onclick: () => void start() }, 'Run the analysis');
  const live = h('p', { class: 'faint' });
  void s.analysis.liveStatus().then((m) => (live.textContent = m ? `Live AI is connected (${m}).` : 'Leaves go to LeafNet, a small neural network in this page. The rest goes to a scripted evidence engine.'));
  const idle = () => out.replaceChildren(h('div', { class: 'an-empty' }, h('p', null, 'Choose what to submit. The analysis can only weigh what you give it, so leaving something out changes the answer.')));
  if (active.analysis) out.replaceChildren(reportView(def, active.analysis, active.difficulty));
  else idle();

  const list = h('div', { class: 'an-pick' }, items.map((e) => h('label', null,
    h('input', { type: 'checkbox', checked: chosen.has(e.id), onchange: (ev: Event) => {
      if ((ev.target as HTMLInputElement).checked) chosen.add(e.id); else chosen.delete(e.id);
      run.disabled = !chosen.size;
      s.audio.play('click');
    } }),
    evidenceImage(e, active.photos), h('span', null, e.name, e.mode === 'sample' && !active.examined.includes(e.id) && h('small', null, 'Not examined yet')))));

  let busy = false;
  const start = async () => {
    if (busy) return;
    busy = run.disabled = true;
    s.audio.play('scan');
    // Each line appears when that step really finishes.
    const log = h('ol', { class: 'an-log' });
    out.replaceChildren(log);
    const ids = [...chosen];
    const leaves = items.filter((e) => ids.includes(e.id) && e.leaf);
    const step = async <T>(text: string, work: () => Promise<T>): Promise<T> => {
      const li = h('li', null, text);
      log.append(li);
      const v = await work();
      li.classList.add('done');
      return v;
    };
    try {
      onRun(0.1);
      if (leaves.length) await step('Loading the neural network', () => s.analysis.leafNet());
      onRun(0.35);
      for (const e of leaves) await step(`Reading ${e.name.toLowerCase()}`, () => s.analysis.classify(e));
      onRun(0.6);
      const model = await s.analysis.liveStatus();
      active.analysis = await step(model ? `Asking ${model}` : 'Weighing the evidence', () => s.analysis.analyse({ locationId: def.id, evidenceIds: ids }));
      onRun(1);
      s.saves.save();
      s.audio.play('record');
      out.replaceChildren(reportView(def, active.analysis, active.difficulty));
      out.scrollTop = 0;
      onDone();
    } catch {
      out.replaceChildren(h('div', { class: 'an-empty' }, h('p', null, 'The analysis did not finish. Your evidence is safe. Try running it again.')));
      s.audio.play('warn');
    }
    onRun(0);
    busy = false;
    run.disabled = !chosen.size;
    run.textContent = 'Run it again';
  };
  if (active.analysis) run.textContent = 'Run it again';
  return h('section', { class: 'terminal', 'aria-label': 'Analysis computer' },
    h('div', { class: 'an-side' }, h('h2', null, 'Evidence analysis'), list, run, live), out);
}
