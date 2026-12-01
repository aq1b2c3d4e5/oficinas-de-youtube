// Montaje con ffmpeg: normalizar clips, unirlos, miniatura y verticales 9:16 para Shorts/TikTok.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

function findFfmpeg() {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  const winget = path.join(os.homedir(), 'AppData', 'Local', 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe');
  return fs.existsSync(winget) ? winget : 'ffmpeg';
}
const FFMPEG = findFfmpeg();

export function ffmpeg(args) {
  return new Promise((resolve, reject) => {
    const p = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => reject(new Error(`No se pudo ejecutar ffmpeg (${e.message}). ¿Está instalado?`)));
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg salió con ${code}: ${err.slice(-400)}`))));
  });
}

// Clip de prueba para el modo demo (sin gastar créditos de Higgsfield).
export function demoClip(outFile, seconds, index, aspect = '16:9') {
  const size = aspect === '9:16' ? '1080x1920' : '1920x1080';
  return ffmpeg([
    '-f', 'lavfi', '-i', `testsrc2=s=${size}:r=30:d=${seconds}`,
    '-f', 'lavfi', '-i', `sine=frequency=${300 + index * 80}:duration=${seconds}`,
    '-vf', `hue=h=${index * 45}`,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', outFile,
  ]);
}

// Todos los clips al mismo formato (1920x1080, 30 fps, con pista de audio) para poder unirlos sin errores.
async function normalize(input, output) {
  await ffmpeg([
    '-i', input,
    '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000',
    '-filter_complex',
    '[0:v]scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p[v]',
    '-map', '[v]', '-map', '0:a?', '-map', '1:a',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20',
    '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-shortest', output,
  ]);
}

export async function concatClips(clips, outFile) {
  const dir = path.dirname(outFile);
  const normalized = [];
  for (const [i, c] of clips.entries()) {
    const n = path.join(dir, `norm_${path.basename(outFile, '.mp4')}_${i}.mp4`);
    await normalize(c, n);
    normalized.push(n);
  }
  const list = path.join(dir, `concat_${path.basename(outFile)}.txt`);
  fs.writeFileSync(list, normalized.map((f) => `file '${f.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'));
  await ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', outFile]);
  return outFile;
}

export function thumbnail(video, outFile) {
  return ffmpeg(['-ss', '1', '-i', video, '-frames:v', '1', '-q:v', '2', outFile]);
}

// Vertical 1080x1920: el plano horizontal centrado sobre un fondo desenfocado del mismo plano.
export function toVertical(input, outFile, maxSeconds = 59) {
  return ffmpeg([
    '-i', input, '-t', String(maxSeconds),
    '-filter_complex',
    '[0:v]split[a][b];[a]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=25:2[bg];[b]scale=1080:-2[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,format=yuv420p[v]',
    '-map', '[v]', '-map', '0:a?',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-c:a', 'aac', '-movflags', '+faststart', outFile,
  ]);
}
