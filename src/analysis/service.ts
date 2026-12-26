import { getInvestigation } from '../data/investigations';
import type { EvidenceDef, InvestigationDef } from '../data/types';
import { scenarioReport } from './evidence-engine';
import { renderLeaf, toNetInput, TRAY } from './leaf';
import { LeafNet, type PackedModel } from './leafnet/model';
import type { AnalysisReport, AnalysisRequest, LeafFinding } from './types';
import { parseLiveAnalysis } from './validate';

/**
 * Turns collected evidence into findings.
 *
 *   evidence -> LeafNet (real network, in the browser)
 *            -> live AI server, when one is running and answers in time
 *            -> evidence engine otherwise
 *
 * The report always records which system wrote it.
 */
export class AnalysisService {
  private net: Promise<LeafNet> | null = null;
  private liveModel: string | null | undefined;

  constructor(private readonly endpoint: string = import.meta.env.VITE_ANALYSIS_URL ?? '/api') {}

  leafNet(): Promise<LeafNet> {
    this.net ??= import('./leafnet/weights.json').then((m) => new LeafNet(m.default as PackedModel));
    return this.net;
  }

  async classify(item: EvidenceDef): Promise<LeafFinding> {
    const net = await this.leafNet();
    const image = renderLeaf(item.leaf!, 128, { background: TRAY });
    const { ranked, attention, mapSize, millis } = net.predict(toNetInput(image, 128));
    return { evidenceId: item.id, ranked, attention: Array.from(attention), mapSize, millis };
  }

  /** Name of the live model, or null when no server is configured. Asked once. */
  async liveStatus(): Promise<string | null> {
    if (this.liveModel !== undefined) return this.liveModel;
    // A static build has no server unless one was configured for it.
    if (import.meta.env.PROD && !import.meta.env.VITE_ANALYSIS_URL) return (this.liveModel = null);
    try {
      const res = await fetch(`${this.endpoint}/status`, { signal: AbortSignal.timeout(1500) });
      const body = res.ok && res.headers.get('content-type')?.includes('json') ? await res.json() : null;
      this.liveModel = typeof body?.model === 'string' ? body.model : null;
    } catch {
      this.liveModel = null;
    }
    return this.liveModel!;
  }

  async analyse(request: AnalysisRequest): Promise<AnalysisReport> {
    const def = getInvestigation(request.locationId);
    const items = def.evidence.filter((e) => request.evidenceIds.includes(e.id));
    if (!items.length) throw new Error('No evidence was submitted');
    const leaves = await Promise.all(items.filter((i) => i.leaf).map((i) => this.classify(i)));
    const scenario = scenarioReport(def, items, leaves);
    if (!(await this.liveStatus())) return scenario;
    return (await this.askLive(def, items, scenario)) ?? scenario;
  }

  private async askLive(def: InvestigationDef, items: EvidenceDef[], scenario: AnalysisReport): Promise<AnalysisReport | null> {
    try {
      const res = await fetch(`${this.endpoint}/analyse`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        // Only ids travel. The server looks the evidence up in its own copy.
        body: JSON.stringify({ locationId: def.id, evidenceIds: items.map((i) => i.id) }),
        signal: AbortSignal.timeout(45_000),
      });
      const live = res.ok ? parseLiveAnalysis(await res.json(), def) : null;
      if (!live) return null;
      const causes = scenario.causes
        .map((c) => ({ ...c, confidence: live.causes.find((x) => x.causeId === c.causeId)!.confidence }))
        .sort((a, b) => b.confidence - a.confidence);
      return { ...scenario, source: 'live', model: live.model, summary: live.summary, characteristics: live.characteristics, explanation: live.explanation, nextSteps: live.nextSteps, causes };
    } catch {
      return null;
    }
  }
}
