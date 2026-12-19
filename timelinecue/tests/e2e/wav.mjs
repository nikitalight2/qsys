// Nikita Visual Arts – nikitavisual.art
// Writes a mono 16-bit PCM WAV with a short click every second (test audio).
import fs from 'node:fs';

export function writeClickWav(file, seconds, sampleRate = 44100) {
  const n = Math.round(seconds * sampleRate);
  const data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const frac = t - Math.floor(t);
    const v = frac < 0.01 ? Math.sin(2 * Math.PI * 1000 * t) * 0.6 : Math.sin(2 * Math.PI * 110 * t) * 0.05;
    data.writeInt16LE(Math.round(v * 32767), i * 2);
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(sampleRate, 24); h.writeUInt32LE(sampleRate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(data.length, 40);
  fs.writeFileSync(file, Buffer.concat([h, data]));
}
