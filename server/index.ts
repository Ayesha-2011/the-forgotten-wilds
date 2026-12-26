/**
 * Optional. Lets a language model write the lab report instead of the evidence engine.
 * The game is complete without it. Credentials stay in this process and never reach the browser.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { analyse, connect, MODEL } from './analyst';

const PORT = Number(process.env.PORT ?? 8787);
const LIMIT = 30; // requests an hour

const model = await connect();
console.log(model ? `Live analysis is on, using ${model}.` : 'Live analysis is off: no working Claude credentials. The game will use its evidence engine.');

const recent: number[] = [];
const send = (res: ServerResponse, status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));

async function readBody(req: IncomingMessage): Promise<unknown> {
  let text = '';
  for await (const part of req) {
    text += part;
    if (text.length > 4000) throw new Error('Request is too large');
  }
  return JSON.parse(text);
}

createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/api/status') return void send(res, 200, { model });
  if (req.method !== 'POST' || req.url !== '/api/analyse') return void send(res, 404, { error: 'Not found' });
  if (!model) return void send(res, 503, { error: 'No model is configured' });
  const now = Date.now();
  while (recent.length && now - recent[0] > 3_600_000) recent.shift();
  if (recent.length >= LIMIT) return void send(res, 429, { error: 'Too many requests this hour' });
  let body: unknown;
  try {
    body = await readBody(req);
  } catch {
    return void send(res, 400, { error: 'The request could not be read' });
  }
  recent.push(now);
  const result = await analyse(body);
  if ('error' in result) {
    console.error(`${MODEL}: ${result.error}`);
    return void send(res, result.status, { error: result.error });
  }
  send(res, 200, result);
}).listen(PORT, '127.0.0.1', () => console.log(`Listening on http://127.0.0.1:${PORT}`));
