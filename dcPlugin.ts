import { readFileSync } from "node:fs";
import type { Plugin } from "vite";

/**
 * Turns a Design Component file (`*.dc.html?dc`, the format the site's design mockups are authored in) into an ES
 * module: `markup` is the content of its <x-dc> element (helmet + page) and `createLogic(DCLogic)` returns its
 * `class Component extends DCLogic { … }`. The logic becomes real bundled code, never eval'd at runtime.
 */
export const dcPlugin = (): Plugin => ({
  name: "gllarix-dc",
  enforce: "pre",
  load(id) {
    const [file, query] = id.split("?");
    if (query !== "dc" || !file.endsWith(".dc.html")) return null;
    const html = readFileSync(file, "utf8");
    this.addWatchFile(file);
    const markup = html.match(/<x-dc>([\s\S]*?)<\/x-dc>/)?.[1];
    const logic = html.match(/<script type="text\/x-dc"[^>]*>([\s\S]*?)<\/script>/)?.[1];
    if (markup === undefined || logic === undefined) this.error(`${file}: no <x-dc> markup or logic script`);
    return `export const markup = ${JSON.stringify(markup)};\nexport function createLogic(DCLogic) {\n${logic}\nreturn Component;\n}\n`;
  },
});
