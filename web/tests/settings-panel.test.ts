import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

describe("settings panel", () => {
  it("gives the settings form a visible heading and keeps generation actions outside its collapsible options", () => {
    expect(html).toMatch(/<h2[^>]*id="settings-heading"[^>]*>Settings<\/h2>/);
    expect(html).toMatch(/<form[^>]*id="controls"[^>]*aria-labelledby="settings-heading"/);
    expect(html).toMatch(/<details[^>]*id="settings-options"[\s\S]*?<\/details>\s*<div class="buttons">/);
  });
});
