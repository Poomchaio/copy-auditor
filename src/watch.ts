/**
 * A change in the watched key is worth a new verdict: a new buy appeared,
 * or the buy already reported has now been sold. A failed poll (null) is ignored.
 */
export function nextWatch(
  lastKey: string | null,
  key: string | null,
): { emit: boolean; lastKey: string | null } {
  if (key === null || key === lastKey) return { emit: false, lastKey };
  return { emit: true, lastKey: key };
}

export async function runWatch(options: {
  keys: AsyncIterable<string | null>;
  onChange: (key: string) => Promise<void> | void;
}): Promise<void> {
  let lastKey: string | null = null;
  for await (const key of options.keys) {
    const step = nextWatch(lastKey, key);
    lastKey = step.lastKey;
    if (step.emit && key !== null) await options.onChange(key);
  }
}

/** Posts a plain-text message to a Discord-style webhook. False when it did not land. */
export async function postAlert(webhookUrl: string, text: string): Promise<boolean> {
  try {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: text }),
    });
    return response.ok;
  } catch {
    return false;
  }
}
