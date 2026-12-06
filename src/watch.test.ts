import assert from "node:assert/strict";
import test from "node:test";
import { runWatch } from "./watch";

test("the watcher reports a buy once, then again when it is sold or replaced", async () => {
  const seen: string[] = [];
  async function* keys() {
    yield "tx-1:held";
    yield "tx-1:held";
    yield null; // a failed poll is not news
    yield "tx-1:sold";
    yield "tx-2:held";
  }
  await runWatch({ keys: keys(), onChange: (key) => void seen.push(key) });
  assert.deepEqual(seen, ["tx-1:held", "tx-1:sold", "tx-2:held"]);
});
