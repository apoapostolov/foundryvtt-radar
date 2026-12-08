import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.js';

const ASSETS = path.join(ROOT, 'assets');
const IMAGE = /\.(png|jpe?g|webp|gif|svg|avif)$/i;
const VIDEO = /\.(mp4|webm|mov)$/i;

function caption(name) {
  return name
    .replace(/\.[^.]+$/, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function item(name, source = 'asset') {
  return {
    src: `/media/${encodeURIComponent(name)}`,
    name,
    caption: caption(name),
    type: VIDEO.test(name) ? 'video' : 'image',
    source,
  };
}

export function galleryItems() {
  const items = [];
  if (fs.existsSync(ASSETS)) {
    const files = fs.readdirSync(ASSETS)
      .filter((name) => IMAGE.test(name) || VIDEO.test(name))
      .sort((a, b) => {
        const rank = (name) => (name.startsWith('hero') ? 0 : name.startsWith('icon') || name.startsWith('fvtt') ? 1 : 2);
        return rank(a) - rank(b) || a.localeCompare(b);
      });
    for (const name of files) items.push(item(name));
  }

  const readme = path.join(ROOT, 'README.md');
  if (fs.existsSync(readme)) {
    const text = fs.readFileSync(readme, 'utf8');
    for (const match of text.matchAll(/!\[[^\]]*\]\(([^)\s]+)/g)) {
      const source = match[1].replace(/^\.\//, '');
      const name = path.basename(source);
      if ((IMAGE.test(name) || VIDEO.test(name)) && /^assets\//i.test(source) && !items.some((entry) => entry.name === name)) {
        items.push(item(name, 'readme'));
      }
    }
    for (const match of text.matchAll(/<video[^>]+src=["']([^"']+)["']/gi)) {
      const name = path.basename(match[1]);
      if (VIDEO.test(name) && !items.some((entry) => entry.name === name)) items.push(item(name, 'readme'));
    }
  }
  return items;
}

export function assetPath(name) {
  const safe = path.basename(name);
  const target = path.join(ASSETS, safe);
  if (!target.startsWith(ASSETS) || !fs.existsSync(target) || !fs.statSync(target).isFile()) return null;
  return target;
}
