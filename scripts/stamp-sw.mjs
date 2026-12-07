// Give this build its own service-worker cache name.
//
// public/sw.js ships with __BUILD_ID__ so the source stays readable and `vp dev`
// never needs the substitution. The deploy id (or the build clock on a local
// build) makes every release a fresh shell; the worker then deletes caches from
// earlier builds on activate.

import { readFile, writeFile } from "node:fs/promises";

const file = new URL("../dist/sw.js", import.meta.url);
const id = (process.env.GITHUB_SHA || Date.now().toString(36)).slice(0, 12);

const source = await readFile(file, "utf8");
await writeFile(file, source.replaceAll("__BUILD_ID__", id));
