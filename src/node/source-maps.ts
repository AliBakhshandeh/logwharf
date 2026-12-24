import { readFileSync } from "node:fs";
import { SourceMap } from "node:module";
import { resolve, sep } from "node:path";

export interface StackMapperOptions {
  /** Folder of the built files and their `.map` files, such as `dist` (Vite) or `.next` (Next.js). */
  dir: string;
  /** Start of the script URLs that `dir` serves, removed before the file is looked up, such as `/_next` (Next.js). */
  urlPrefix?: string;
}

// A frame position at the end of a script URL or path: Chrome's `(…/app.js:1:2)` and Firefox's `…@…/app.js:1:2`.
const FRAME = /((?:https?:\/\/(?:[^\s()@]|\([^\s()@]*\))+)|(?:\/(?:[^\s()@:]|\([^\s()@:]*\))+))\.(m?js):(\d+):(\d+)/g;
const MAX_MAPS = 100;

/**
 * Turns the minified positions of a browser stack into positions in your source, with the `.map` files of your build.
 * Pass it to `createClientLogHandler({ mapStack })`. Frames it cannot map stay as they are.
 * Keep the `.map` files on the server: the browser does not need them.
 */
export function createStackMapper({ dir, urlPrefix = "" }: StackMapperOptions): (stack: string) => string {
  const root = resolve(dir);
  const maps = new Map<string, SourceMap | null>();

  /** The map of a script path, or null. The path comes from the browser, so it may not leave `dir`. */
  const mapOf = (path: string): SourceMap | null => {
    if (maps.has(path)) return maps.get(path) ?? null;
    let map: SourceMap | null = null;
    const file = resolve(root, `.${path}.map`);
    if (file.startsWith(root + sep)) {
      try {
        map = new SourceMap(JSON.parse(readFileSync(file, "utf8")));
      } catch {
        map = null; // no map for this file
      }
    }
    if (maps.size >= MAX_MAPS) maps.delete(maps.keys().next().value as string);
    maps.set(path, map);
    return map;
  };

  return (stack) =>
    stack.replace(FRAME, (frame, location: string, extension: string, line: string, column: string) => {
      try {
        let path = location.startsWith("/") ? location : new URL(location).pathname;
        if (urlPrefix && path.startsWith(urlPrefix)) path = path.slice(urlPrefix.length);
        const entry = mapOf(`${decodeURIComponent(path)}.${extension}`)?.findEntry(Number(line) - 1, Number(column) - 1);
        if (!entry || !("originalSource" in entry)) return frame;
        return `${entry.originalSource}:${entry.originalLine + 1}:${entry.originalColumn + 1}`;
      } catch {
        return frame;
      }
    });
}
