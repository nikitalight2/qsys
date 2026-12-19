// Nikita Visual Arts – nikitavisual.art
import { Cue, CueAction, EndBehavior } from '../src/shared/model';

let n = 0;
export function cue(layer: number, start: number, dur: number, action: CueAction = { type: 'clip', clip: 1 }, endBehavior?: EndBehavior, extra: Partial<Cue> = {}): Cue {
  n++;
  return {
    id: extra.id ?? `c${String(n).padStart(4, '0')}`,
    layer,
    startSec: start,
    durationSec: dur,
    name: extra.name ?? `cue${n}`,
    color: '#ffffff',
    action,
    endBehavior: endBehavior ?? (action.type === 'clip' ? 'clearLayer' : 'none'),
    enabled: extra.enabled ?? true,
  };
}
