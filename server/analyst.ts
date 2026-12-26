import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { parseLiveAnalysis, type LiveAnalysis } from '../src/analysis/validate';
import { INVESTIGATIONS } from '../src/data/investigations';
import type { EvidenceDef, InvestigationDef } from '../src/data/types';

export const MODEL = 'claude-opus-5-6';

let client: Anthropic | null = null;

/** Returns the model's name if there are credentials and they work. Listing a model is free. */
export async function connect(): Promise<string | null> {
  try {
    client = new Anthropic({ maxRetries: 1, timeout: 40_000 });
    await client.models.retrieve(MODEL);
    return MODEL;
  } catch (error) {
    if (error instanceof Anthropic.APIError && error.status !== 401) console.error(`Claude API: ${error.message}`);
    client = null;
    return null;
  }
}

const RULES = `You are the analysis computer in a field laboratory, in a game that teaches students how plant scientists reason.
Read the evidence and weigh every listed explanation. Use only what the evidence says. Say so when it is thin or could be read more than one way.
Never state which explanation is correct: the student decides that. Give each explanation a confidence from 0 to 1.
Write plainly, for a curious fourteen-year-old. No headings, lists or markup inside the text.
Keep the summary under 80 words, the explanation under 180 words, and each characteristic or next step to one short sentence.`;

const describe = (e: EvidenceDef): string => [
  `${e.name} (${e.tag})`,
  `Field note: ${e.fieldNote}`,
  `Lab note: ${e.labNote}`,
  ...(e.readings ?? []).map((r) => `Reading: ${r.label} ${r.value} ${r.unit}. Expected here: ${r.normal[0]} to ${r.normal[1]}.`),
].join('\n');

export function promptFor(def: InvestigationDef, items: EvidenceDef[]): string {
  return `Site: ${def.name}, ${def.environment}\nQuestion: ${def.objective}\n\nEVIDENCE\n\n${items.map(describe).join('\n\n')}\n\nEXPLANATIONS\n\n${def.diagnoses.map((d) => `${d.id}: ${d.title}. ${d.detail}`).join('\n')}`;
}

type Failure = { error: string; status: number };

/** The browser sends ids only. Everything the model reads comes from this server's own copy. */
export async function analyse(body: unknown): Promise<LiveAnalysis | Failure> {
  const { locationId, evidenceIds } = (body ?? {}) as { locationId?: unknown; evidenceIds?: unknown };
  const def = INVESTIGATIONS.find((d) => d.id === locationId);
  if (!def || !Array.isArray(evidenceIds)) return { error: 'Unknown investigation', status: 400 };
  const items = def.evidence.filter((e) => evidenceIds.includes(e.id));
  if (!items.length) return { error: 'No evidence was submitted', status: 400 };
  if (!client) return { error: 'No model is configured', status: 503 };

  const ids = def.diagnoses.map((d) => d.id) as [string, ...string[]];
  const Report = z.object({
    summary: z.string(),
    characteristics: z.array(z.string()).describe('Two to six things the evidence shows'),
    explanation: z.string(),
    nextSteps: z.array(z.string()).describe('One to three checks that would help'),
    causes: z.array(z.object({ causeId: z.enum(ids), confidence: z.number() })).describe('Every explanation exactly once'),
  });

  try {
    const message = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16_000,
      system: RULES,
      messages: [{ role: 'user', content: promptFor(def, items) }],
      output_config: { effort: 'low', format: betaZodOutputFormat(Report) },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    });
    if (message.stop_reason !== 'end_turn') return { error: `The model stopped early (${message.stop_reason})`, status: 502 };
    const text = message.content.map((block) => (block.type === 'text' ? block.text : '')).join('');
    // The same check the game runs, so a bad answer never leaves this process.
    const report = parseLiveAnalysis({ ...JSON.parse(text), model: message.model }, def);
    return report ?? { error: 'The answer did not have the expected shape', status: 502 };
  } catch (error) {
    if (error instanceof Anthropic.RateLimitError) return { error: 'The model is busy', status: 429 };
    if (error instanceof Anthropic.APIError) return { error: `Claude API error ${error.status ?? ''}`.trim(), status: 502 };
    return { error: 'The answer could not be read', status: 502 };
  }
}
