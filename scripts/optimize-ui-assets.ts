import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import sharp from 'sharp';

// Run with: corepack pnpm exec tsx scripts/optimize-ui-assets.ts
// Pass group names (e.g. home cursors) to generate only those groups.
// Keep source artwork intact; runtime files have a separate cache-safe name.
const assetsRoot = resolve('public/assets');
const suffix = '-display-v1.webp';
const selectedGroups = new Set(process.argv.slice(2));
type Asset = { path: string; group: string; maxWidth?: number; maxHeight?: number; quality?: number; format?: 'png' };

function icoPixels(input: Buffer): { data: Buffer; width: number; height: number } {
  if (input.length < 6 || input.readUInt16LE(0) !== 0 || ![1, 2].includes(input.readUInt16LE(2))) {
    throw new Error('Expected an ICO or CUR file');
  }
  const count = input.readUInt16LE(4);
  if (!count || input.length < 6 + count * 16) throw new Error('Invalid ICO directory');
  const frames = Array.from({ length: count }, (_, index) => {
    const entry = 6 + index * 16;
    return {
      width: input[entry] || 256,
      height: input[entry + 1] || 256,
      offset: input.readUInt32LE(entry + 12),
      size: input.readUInt32LE(entry + 8)
    };
  }).sort((a, b) => b.width * b.height - a.width * a.height);
  const frame = frames[0]!;
  if (frame.offset + frame.size > input.length || frame.size < 40) throw new Error('Invalid ICO frame');
  const dib = input.subarray(frame.offset, frame.offset + frame.size);
  if (dib.readUInt32LE(0) !== 40 || dib.readUInt16LE(14) !== 32 || dib.readUInt32LE(16) !== 0
    || dib.readInt32LE(4) !== frame.width || dib.readInt32LE(8) !== frame.height * 2) {
    throw new Error('Expected the existing icons’ uncompressed 32-bit DIB frame');
  }
  const { width, height } = frame;
  const pixelBytes = width * height * 4;
  const maskStride = Math.ceil(width / 32) * 4;
  if (dib.length < 40 + pixelBytes + maskStride * height) throw new Error('Truncated ICO pixels');
  const pixels = dib.subarray(40, 40 + pixelBytes);
  let hasAlpha = false;
  for (let index = 3; index < pixels.length; index += 4) hasAlpha ||= pixels[index] !== 0;
  const data = Buffer.alloc(pixelBytes);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const source = ((height - 1 - y) * width + x) * 4;
      const target = (y * width + x) * 4;
      const mask = dib[40 + pixelBytes + (height - 1 - y) * maskStride + Math.floor(x / 8)]!;
      data[target] = pixels[source + 2]!;
      data[target + 1] = pixels[source + 1]!;
      data[target + 2] = pixels[source]!;
      data[target + 3] = mask & (0x80 >> (x % 8)) ? 0 : hasAlpha ? pixels[source + 3]! : 255;
    }
  }
  return { data, width, height };
}

const [coverPng, coverWebp] = await Promise.all([
  sharp(join(assetsRoot, 'home/cover.png')).metadata(),
  sharp(join(assetsRoot, 'home/cover.webp')).metadata()
]);
const assets: Asset[] = [
  {
    path: coverPng.width === coverWebp.width && coverPng.height === coverWebp.height ? 'home/cover.png' : 'home/cover.webp',
    group: 'home',
    quality: 80
  },
  { path: 'about-interests/hardware-acceleration-card.webp', group: 'about', maxWidth: 1400 },
  { path: 'images/avatar.jpg', group: 'avatar', maxWidth: 256, maxHeight: 256 },
  { path: 'friends/portal-vortex.webp', group: 'friends' },
  { path: 'friends/portal-frame.png', group: 'friends' },
  { path: 'guestbook/terminal-frame.png', group: 'guestbook' },
  { path: 'home-textures/blue-metal-plate.jpg', group: 'home textures' },
  { path: 'home-textures/microscheme.png', group: 'home textures' },
  { path: 'home-textures/treadplate1.png', group: 'home textures' }
];
for (const name of ['pointer', 'link', 'text', 'move', 'unavailable']) {
  assets.push({ path: `cursors/${name}.cur`, group: 'cursors', format: 'png' });
}
for (const name of await readdir(join(assetsRoot, 'project-jar-specimens'))) {
  if (name.endsWith('.webp') && !name.endsWith(suffix)) {
    // Expanded vessel is at most 310px wide; its artwork occupies 72% (~223px).
    assets.push({ path: `project-jar-specimens/${name}`, group: 'project specimens', maxWidth: 448 });
  }
}
for (const name of await readdir(join(assetsRoot, 'tool-icons'))) {
  if (/\.(png|ico)$/i.test(name)) {
    assets.push({ path: `tool-icons/${name}`, group: 'tool icons', maxWidth: 256, maxHeight: 256 });
  }
}

const totals = new Map<string, { source: number; output: number; files: number }>();
for (const asset of assets) {
  if (selectedGroups.size && !selectedGroups.has(asset.group)) continue;
  const source = join(assetsRoot, asset.path);
  const input = await readFile(source);
  let pipeline;
  if (extname(source) === '.ico' || extname(source) === '.cur') {
    const { data, width, height } = icoPixels(input);
    pipeline = sharp(data, { raw: { width, height, channels: 4 } });
  } else {
    pipeline = sharp(input);
    const metadata = await pipeline.metadata();
    if ((metadata.pages ?? 1) > 1) throw new Error(`Refusing to flatten animation: ${asset.path}`);
  }
  if (asset.maxWidth) {
    pipeline = pipeline.resize(asset.maxWidth, asset.maxHeight, { fit: 'inside', withoutEnlargement: true });
  }
  const output = source.slice(0, -extname(source).length) + `-display-v1.${asset.format ?? 'webp'}`;
  let encoded: Buffer;
  if (asset.format === 'png') {
    encoded = await pipeline.png({ compressionLevel: 9, adaptiveFiltering: true, palette: false }).toBuffer();
  } else {
    encoded = await pipeline.clone().webp({ quality: asset.quality ?? (asset.group === 'tool icons' ? 94 : 88), alphaQuality: 100, effort: 6 }).toBuffer();
    if (asset.group === 'tool icons') {
      // Flat-color icons often compress better losslessly, without introducing edge noise.
      const lossless = await pipeline.webp({ lossless: true, effort: 6 }).toBuffer();
      if (lossless.length < encoded.length) encoded = lossless;
    }
  }
  await writeFile(output, encoded);
  const bytes = (await stat(output)).size;
  const total = totals.get(asset.group) ?? { source: 0, output: 0, files: 0 };
  total.source += input.length;
  total.output += bytes;
  total.files += 1;
  totals.set(asset.group, total);
  console.log(`${basename(output)}: ${input.length} -> ${bytes} bytes`);
}
console.table([...totals].map(([group, total]) => ({ group, ...total, saved: `${(100 * (1 - total.output / total.source)).toFixed(1)}%` })));
