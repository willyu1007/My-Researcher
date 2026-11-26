#!/usr/bin/env node

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distMainDir = path.resolve(__dirname, '../dist/main');
const srcJs = path.join(distMainDir, 'preload.js');
const targetCjs = path.join(distMainDir, 'preload.cjs');

await fs.rename(srcJs, targetCjs);
await fs.rm(path.join(distMainDir, 'preload.js.map'), { force: true }).catch(() => {});
