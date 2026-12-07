import * as esbuild from 'esbuild';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const extSrc = path.join(root, 'extension');
const outDir = path.join(root, 'dist-extension');
const iconsDir = path.join(outDir, 'icons');
const zipDir = path.join(root, 'dist');
const zipOut = path.join(zipDir, 'italki-advanced-teacher-search.zip');

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(iconsDir, { recursive: true });
fs.mkdirSync(zipDir, { recursive: true });

await Promise.all([
  esbuild.build({
    entryPoints: [path.join(extSrc, 'content.ts')],
    bundle: true,
    format: 'iife',
    target: ['chrome114', 'edge114'],
    outfile: path.join(outDir, 'content.js'),
    minify: false,
  }),
  esbuild.build({
    entryPoints: [path.join(extSrc, 'background.ts')],
    bundle: true,
    format: 'iife',
    target: ['chrome114', 'edge114'],
    outfile: path.join(outDir, 'background.js'),
    minify: false,
  }),
  esbuild.build({
    entryPoints: [path.join(extSrc, 'popup.ts')],
    bundle: true,
    format: 'iife',
    target: ['chrome114', 'edge114'],
    outfile: path.join(outDir, 'popup.js'),
    minify: false,
  }),
]);

for (const file of ['manifest.json', 'content.css', 'popup.html']) {
  fs.copyFileSync(path.join(extSrc, file), path.join(outDir, file));
}

const pyScript = `
import os, struct, zlib, zipfile

def write_png(path, size):
    rows = []
    cx = (size - 1) / 2.0
    cy = (size - 1) / 2.0
    r_outer = size * 0.44
    r_ring_out = size * 0.27
    r_ring_in = size * 0.17
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            dx = x - cx
            dy = y - cy
            dist = (dx*dx + dy*dy) ** 0.5
            if dist <= r_outer:
                is_ring = r_ring_in <= dist <= r_ring_out
                is_hand = (abs(dx) <= max(1, size * 0.04) and -r_ring_in <= dy <= 0) or (abs(dy) <= max(1, size * 0.04) and 0 <= dx <= r_ring_in * 0.85)
                if is_ring or is_hand:
                    row.extend([255, 255, 255, 255])
                else:
                    row.extend([255, 67, 56, 255])
            else:
                row.extend([0, 0, 0, 0])
        rows.append(bytes(row))
    raw = b''.join(rows)
    def chunk(tag, data):
        return struct.pack('!I', len(data)) + tag + data + struct.pack('!I', zlib.crc32(tag + data) & 0xffffffff)
    ihdr = struct.pack('!IIBBBBB', size, size, 8, 6, 0, 0, 0)
    png = b'\\x89PNG\\r\\n\\x1a\\n' + chunk(b'IHDR', ihdr) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
    with open(path, 'wb') as f:
        f.write(png)

for s in (16, 48, 128):
    write_png(os.path.join(${JSON.stringify(iconsDir)}, f"icon{s}.png"), s)

out_dir = ${JSON.stringify(outDir)}
zip_path = ${JSON.stringify(zipOut)}
with zipfile.ZipFile(zip_path, 'w', zipfile.ZIP_DEFLATED) as zf:
    for root_dir, _, files in os.walk(out_dir):
        for fn in sorted(files):
            full = os.path.join(root_dir, fn)
            rel = os.path.relpath(full, out_dir)
            zf.write(full, rel)
`;

execFileSync('python3', ['-c', pyScript], { stdio: 'inherit' });
console.log(`Built extension into ${outDir} and packaged ${zipOut}`);
