import assert from "node:assert/strict";
import test from "node:test";
import { eventToBinding } from "../src/lib/hotkeys/binding.ts";

test("shifted bracket navigation reads braces on US keyboards, without remapping typed braces", () => {
  const brace = { key: "}", code: "BracketRight", shiftKey: true };
  assert.equal(eventToBinding({ ...brace, ctrlKey: true }), "mod+shift+]");
  assert.equal(eventToBinding({ ...brace, metaKey: true }), "mod+shift+]");
  assert.equal(eventToBinding(brace), "shift+}");
  assert.equal(
    eventToBinding({ ...brace, metaKey: true, isComposing: true }),
    null,
  );
});
