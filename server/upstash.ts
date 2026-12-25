/**
 * Minimal Upstash Redis client built on the REST API (no extra dependency).
 * Env: UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN
 */
type Cmd = (string | number)[];

const URL_ = () => (process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/+$/, '');
const TOKEN = () => process.env.UPSTASH_REDIS_REST_TOKEN || '';

export function upstashConfigured(): boolean {
  return Boolean(URL_() && TOKEN());
}

/** Runs commands in one round trip and returns each command's result. */
export async function upstashPipeline(commands: Cmd[]): Promise<any[]> {
  if (commands.length === 0) return [];
  const res = await fetch(`${URL_()}/pipeline`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${TOKEN()}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(commands)
  });
  if (!res.ok) {
    throw new Error(`Upstash request failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  }
  const body = (await res.json()) as Array<{ result?: any; error?: string }>;
  return body.map(item => {
    if (item.error) throw new Error(`Upstash error: ${item.error}`);
    return item.result;
  });
}
