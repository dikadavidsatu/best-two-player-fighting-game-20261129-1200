// main.ts — Ember Clash's hand-in program (Node 22, standard library only).
//
// It copies this repository's game/ and screenshots/ into the grader's
// /output directory (or $MAKEFUN_OUTPUT_DIR when run locally) and writes
// /output/dossier.json with buildDossier from the vendored make.fun library.
// The program runs twice and both runs must write the same bytes, so every
// step here is deterministic: no timestamps, no random file order.
//
// Local check:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildDossier,
  DOSSIER_MAX_BYTES,
  DOSSIER_MAX_IMAGES,
  DossierError,
  GAME_PATH_MAX_BYTES,
  type DossierCaps,
} from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's caps, as the gate's reference data states them. The dossier
// text is capped at 160 KiB; game/ at 993 entries and 48 MiB; screenshots at
// 4 files of 256 KiB each. buildDossier refuses anything over them, and the
// refusal report below prints every reason instead of only the first.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: DOSSIER_MAX_IMAGES, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: GAME_PATH_MAX_BYTES,
};

function copyTree(src: string, dst: string): void {
  mkdirSync(dst, { recursive: true });
  const entries = readdirSync(src).sort();
  for (const name of entries) {
    const from = join(src, name);
    const to = join(dst, name);
    if (statSync(from).isDirectory()) copyTree(from, to);
    else cpSync(from, to);
  }
}

function countGameEntries(dir: string): number {
  let n = 0;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    n += 1;
    if (statSync(p).isDirectory()) n += countGameEntries(p);
  }
  return n;
}

mkdirSync(outDir, { recursive: true });
copyTree(join(here, 'game'), join(outDir, 'game'));
mkdirSync(join(outDir, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  copyTree(join(here, 'screenshots'), join(outDir, 'screenshots'));
}

const gameEntries = countGameEntries(join(outDir, 'game'));
if (gameEntries > caps.game_max_files) {
  console.error(`main.ts: game/ holds ${gameEntries} entries (max ${caps.game_max_files})`);
  process.exit(1);
}

try {
  const dossier = buildDossier(outDir, caps);
  // Determinism: the grader runs this program twice and both runs must
  // write the same bytes. Rebuild in memory and refuse to ship a dossier
  // that is not byte-stable. (buildDossier returns bytes, so compare the
  // buffers, not the object identities.)
  const dossierAgain = buildDossier(outDir, caps);
  if (!Buffer.from(dossier).equals(Buffer.from(dossierAgain))) {
    console.error('main.ts: dossier.json is not deterministic across builds');
    process.exit(1);
  }
  writeFileSync(join(outDir, 'dossier.json'), dossier);
  if (Buffer.byteLength(dossier, 'utf8') > DOSSIER_MAX_BYTES) {
    console.error(`main.ts: dossier.json is over ${DOSSIER_MAX_BYTES} bytes`);
    process.exit(1);
  }
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`main.ts: no dossier.json written: ${err.message}`);
    process.exit(1);
  }
  throw err;
}
