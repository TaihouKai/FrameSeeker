// A minimal OpenAI-compatible chat client (the caller chooses the provider). Tests use Venice with the key file.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const KEY_FILE = join(homedir(), '.secrets', 'venice.key');

export interface ChatMsg { role: 'system' | 'user' | 'assistant'; content: string }
export type Chat = (messages: ChatMsg[], opts?: { maxTokens?: number; temperature?: number }) => Promise<string>;

export function openAiChat(cfg: { baseUrl: string; apiKey: string; model: string; extra?: Record<string, unknown> }): Chat & { spent: () => number } {
  let usd = 0;
  const chat = async (messages: ChatMsg[], opts: { maxTokens?: number; temperature?: number } = {}) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: 'POST', headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: cfg.model, messages, max_tokens: opts.maxTokens ?? 6000, temperature: opts.temperature ?? 0.4, ...cfg.extra }),
      });
      const j = await r.json().catch(() => ({})) as { choices?: { message?: { content?: string } }[]; cost?: { usd?: number } };
      if (!r.ok) { if (attempt === 2) throw new Error(`HTTP ${r.status}: ${JSON.stringify(j).slice(0, 300)}`); continue; }
      usd += Number(j.cost?.usd ?? 0);
      return String(j.choices?.[0]?.message?.content ?? '').replace(/<think>[\s\S]*?<\/think>/, '').trim();
    }
    throw new Error('unreachable');
  };
  return Object.assign(chat, { spent: () => usd });
}

/** Venice: the key from VENICE_API_KEY, else the local test key file (testing only). */
export function veniceChat(model = 'deepseek-v4-1-flash') {
  const key = process.env.VENICE_API_KEY ?? (existsSync(KEY_FILE) ? readFileSync(KEY_FILE, 'utf8').trim() : '');
  if (!key) throw new Error('no LLM configured: set FRAMESEEKER_LLM_URL, FRAMESEEKER_LLM_KEY and FRAMESEEKER_LLM_MODEL (any OpenAI-compatible endpoint), or VENICE_API_KEY');
  return openAiChat({
    baseUrl: 'https://api.venice.ai/api/v1', apiKey: key, model,
    extra: { venice_parameters: { include_venice_system_prompt: false, enable_web_search: 'off' } },
  });
}

/**
 * The pipeline's LLM, from the environment (so a key never sits in a command line or a saved workflow): any
 * OpenAI-compatible endpoint from FRAMESEEKER_LLM_URL (e.g. https://api.openai.com/v1), FRAMESEEKER_LLM_KEY and
 * FRAMESEEKER_LLM_MODEL; without a URL, Venice (FRAMESEEKER_LLM_MODEL picks its model).
 */
export function envChat(env: Record<string, string | undefined> = process.env): Chat & { spent: () => number } {
  const url = env.FRAMESEEKER_LLM_URL, model = env.FRAMESEEKER_LLM_MODEL;
  if (!url) return model ? veniceChat(model) : veniceChat();
  if (!model) throw new Error('FRAMESEEKER_LLM_URL is set but FRAMESEEKER_LLM_MODEL is not');
  return openAiChat({ baseUrl: url.replace(/\/+$/, ''), apiKey: env.FRAMESEEKER_LLM_KEY ?? '', model });
}

/** The first JSON object in a model's answer (code fences and prose around it allowed). */
export function jsonOf(text: string): unknown {
  const s = text.indexOf('{'), e = text.lastIndexOf('}');
  if (s < 0 || e <= s) throw new Error('no JSON object in the answer');
  return JSON.parse(text.slice(s, e + 1));
}
