import { ACTION_HEADERS, actionJson } from "@/src/blink";

/** Tells Blink clients which paths on this site are Solana Actions. */
export function GET(): Response {
  return actionJson({
    rules: [{ pathPattern: "/api/actions/**", apiPath: "/api/actions/**" }],
  });
}

export function OPTIONS(): Response {
  return new Response(null, { headers: ACTION_HEADERS });
}
