// Nikita Visual Arts – nikitavisual.art
import { afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveAudioPaths, withRelativeAudioPaths, writeFileAtomic } from '../electron/projectFiles';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-pf-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('project files', () => {
  const projectPath = path.join(dir, 'show', 'show.json');
  fs.mkdirSync(path.join(dir, 'show', 'audio'), { recursive: true });
  const inside = path.join(dir, 'show', 'audio', 'a.wav');
  const outside = path.join(dir, 'b.wav');
  fs.writeFileSync(inside, 'x');
  fs.writeFileSync(outside, 'x');

  it('stores a relative path only for audio under the project folder', () => {
    const json = JSON.stringify({ songs: [{ audioPath: inside }, { audioPath: outside }, { audioPath: null }] });
    const out = JSON.parse(withRelativeAudioPaths(json, projectPath));
    expect(out.songs.map((s: { audioRelPath: string | null }) => s.audioRelPath)).toEqual(['audio/a.wav', null, null]);
  });

  it('prefers the relative path when the project folder moved', () => {
    const moved = path.join(dir, 'moved');
    fs.mkdirSync(path.join(moved, 'audio'), { recursive: true });
    fs.writeFileSync(path.join(moved, 'audio', 'a.wav'), 'x');
    const json = JSON.stringify({ songs: [{ audioPath: '/old/place/audio/a.wav', audioRelPath: 'audio/a.wav' }, { audioPath: '/nowhere/x.wav' }, {}] });
    const res = resolveAudioPaths(json, path.join(moved, 'show.json'));
    expect(res[0]).toEqual({ path: path.join(moved, 'audio', 'a.wav'), exists: true });
    expect(res[1]).toEqual({ path: '/nowhere/x.wav', exists: false });
    expect(res[2]).toEqual({ path: null, exists: false });
  });

  it('writes atomically', () => {
    const f = path.join(dir, 'atomic.json');
    writeFileAtomic(f, '{"a":1}');
    writeFileAtomic(f, '{"a":2}');
    expect(fs.readFileSync(f, 'utf8')).toBe('{"a":2}');
    expect(fs.readdirSync(dir).filter((n) => n.includes('.tmp-'))).toEqual([]);
  });
});
