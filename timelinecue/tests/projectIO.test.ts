// Nikita Visual Arts – nikitavisual.art
import { describe, expect, it } from 'vitest';
import { newProject, AUTHOR } from '../src/shared/model';
import { parseProject, serializeProject } from '../src/shared/projectIO';
import { cue } from './helpers';

describe('project serialisation', () => {
  it('round-trips songs, cues and Resolume settings', () => {
    const p = newProject('0.1.0');
    p.name = 'My Show';
    p.resolume = { host: '10.0.0.20', port: 8090, enabled: false, latencyOffsetMs: 25 };
    p.layerCount = 6;
    p.reverseLayerOrder = true;
    p.songs[0].audioPath = 'C:/Shows/intro.mp3';
    p.songs[0].audioFileName = 'intro.mp3';
    p.songs[0].durationSec = 61.277;
    p.songs[0].cues = [
      cue(1, 16.7, 4, { type: 'clip', clip: 5 }, 'clearLayer'),
      cue(2, 31.195, 4.515, { type: 'customRequest', method: 'PUT', path: '/parameter/by-id/1', body: '{"value":1}' }, 'none'),
      cue(6, 2, 1, { type: 'column', column: 3 }, 'hold', { enabled: false }),
    ];
    p.songs.push({ ...p.songs[0], id: 'song-2', name: 'Second', cues: [] });
    p.activeSongIndex = 1;
    const json = serializeProject(p, '0.1.0');
    const { project, warnings } = parseProject(json, '0.1.0');
    expect(warnings).toEqual([]);
    expect(project.songs).toEqual(p.songs);
    expect(project.resolume).toEqual(p.resolume);
    expect(project.layerCount).toBe(6);
    expect(project.reverseLayerOrder).toBe(true);
    expect(project.activeSongIndex).toBe(1);
    expect(JSON.parse(json).author).toBe(AUTHOR);
  });

  it('loads the example from the specification', () => {
    const json = JSON.stringify({
      version: 1, name: 'My Show',
      resolume: { host: '127.0.0.1', port: 8080, enabled: true, latencyOffsetMs: 0 },
      layerCount: 4, reverseLayerOrder: false, activeSongIndex: 0,
      songs: [{ id: 'song-1', name: 'Intro', audioPath: 'C:/Shows/intro.mp3', audioFileName: 'intro.mp3', durationSec: 61.277,
        cues: [
          { id: 'cue-1', layer: 1, startSec: 16.7, durationSec: 4.0, name: 'Strobe', color: '#f5c542', action: { type: 'clip', clip: 5 }, endBehavior: 'clearLayer', enabled: true },
          { id: 'cue-2', layer: 2, startSec: 31.195, durationSec: 4.515, name: 'Custom', color: '#22c3a6', action: { type: 'customRequest', method: 'POST', path: '/composition/columns/3/connect' }, endBehavior: 'none', enabled: true },
        ] }],
    });
    const { project } = parseProject(json, '0.1.0');
    expect(project.songs[0].cues.map((c) => c.name)).toEqual(['Strobe', 'Custom']);
    expect(project.playback.retriggerOnSeek).toBe(true);
  });

  it('repairs bad cues instead of dropping them', () => {
    const json = JSON.stringify({ songs: [{ name: 'S', cues: [
      { layer: 9, startSec: -2, durationSec: 0, action: { type: 'weird' }, color: 'red' },
      { id: 'x', layer: 1, startSec: 1, durationSec: 1, action: { type: 'customRequest', method: 'DELETE', path: '/a' } },
    ] }] });
    const { project, warnings } = parseProject(json, '0.1.0');
    const cues = project.songs[0].cues;
    expect(cues).toHaveLength(2);
    expect(cues[0]).toMatchObject({ layer: 9, startSec: 0, durationSec: 0.05, enabled: false });
    expect(cues[1].action).toMatchObject({ type: 'customRequest', method: 'POST' });
    expect(project.layerCount).toBe(9);
    expect(warnings.length).toBeGreaterThanOrEqual(2);
  });

  it('rejects files that are not projects', () => {
    expect(() => parseProject('nope', '0.1.0')).toThrow(/JSON/);
    expect(() => parseProject('{"a":1}', '0.1.0')).toThrow(/songs/);
  });
});
