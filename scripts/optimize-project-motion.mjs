import { spawn } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import sharp from 'sharp';

// Run from the project root: node scripts/optimize-project-motion.mjs
// This project uses the shared FFmpeg installation explicitly, never a PATH fallback.
const ffmpeg = 'E:/AgentTools/ffmpeg/bin/ffmpeg.exe';
const directory = resolve('public/assets/project-images');

for (const name of ['robomaster-06', 'robomaster-07']) {
  const source = resolve(directory, `${name}.webp`);
  const output = resolve(directory, `${name}-display-v1.mp4`);
  const poster = resolve(directory, `${name}-poster-v1.webp`);
  const metadata = await sharp(source, { animated: true }).metadata();
  const { width, pageHeight: height, pages, delay } = metadata;
  if (!width || !height || !pages || !delay || delay.length !== pages || !delay[0]
    || delay.some((duration) => duration !== delay[0])) {
    throw new Error(`${name}: expected uniform, nonzero animation frame durations`);
  }

  // Sharp/libvips composites the animated WebP. Stream its frames to FFmpeg
  // because this FFmpeg build only supports still WebP decoding.
  const encoder = spawn(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-nostdin', '-n',
    '-f', 'rawvideo', '-pixel_format', 'rgba', '-video_size', `${width}x${height}`,
    '-framerate', `1000/${delay[0]}`, '-i', 'pipe:0',
    '-frames:v', String(pages), '-an', '-map_metadata', '-1',
    '-vf', 'scale=iw:trunc(ih/2)*2:flags=lanczos,setsar=1',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-video_track_timescale', '1000', '-movflags', '+faststart', output
  ], { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
  let errors = '';
  encoder.stderr.setEncoding('utf8');
  encoder.stderr.on('data', (text) => { errors += text; });
  const finished = new Promise((accept, reject) => {
    encoder.on('error', reject);
    encoder.on('close', (code) => code === 0 ? accept() : reject(new Error(`${name}: FFmpeg exited ${code}: ${errors}`)));
  });
  await Promise.all([
    pipeline(sharp(source, { animated: true }).ensureAlpha().raw(), encoder.stdin),
    finished
  ]);
  await sharp(source).webp({ quality: 88, effort: 6 }).toFile(poster);
  console.log(JSON.stringify({
    name, frames: pages, frameDurationMs: delay[0], durationMs: pages * delay[0],
    sourceBytes: (await stat(source)).size, videoBytes: (await stat(output)).size,
    posterBytes: (await stat(poster)).size
  }));
}
