// Nikita Visual Arts – nikitavisual.art
// Project file helpers: relative audio paths and recovery file location.

import fs from 'node:fs';
import path from 'node:path';

/** Adds audioRelPath for songs whose audio lives under the project folder. */
export function withRelativeAudioPaths(json: string, projectPath: string): string {
  const data = JSON.parse(json);
  const dir = path.dirname(projectPath);
  if (Array.isArray(data.songs)) {
    for (const s of data.songs) {
      s.audioRelPath = null;
      if (typeof s.audioPath === 'string' && s.audioPath) {
        const rel = path.relative(dir, s.audioPath);
        if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) s.audioRelPath = rel.split(path.sep).join('/');
      }
    }
  }
  return JSON.stringify(data, null, 2);
}

/** Resolves each song's audio path, preferring the relative path when that file exists. */
export function resolveAudioPaths(json: string, projectPath: string): { path: string | null; exists: boolean }[] {
  const data = JSON.parse(json);
  const dir = path.dirname(projectPath);
  const out: { path: string | null; exists: boolean }[] = [];
  for (const s of Array.isArray(data.songs) ? data.songs : []) {
    if (typeof s.audioRelPath === 'string' && s.audioRelPath) {
      const p = path.resolve(dir, s.audioRelPath);
      if (fs.existsSync(p)) { out.push({ path: p, exists: true }); continue; }
    }
    if (typeof s.audioPath === 'string' && s.audioPath) {
      out.push({ path: s.audioPath, exists: fs.existsSync(s.audioPath) });
    } else {
      out.push({ path: null, exists: false });
    }
  }
  return out;
}

/** Writes via a temp file and rename so a crash cannot leave a half-written project. */
export function writeFileAtomic(file: string, content: string): void {
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, file);
}
