import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';

// Walk the actual HTML, static/literal-dynamic module imports, CSS imports
// and CSS url() dependencies. External fonts and inline data/SVG references
// remain optional; local startup dependencies must be present and precached.
export async function offlineClosure(directory, { localOnly = false } = {}) {
  const origin = 'https://bundle.invalid';
  const required = new Set();
  const pending = ['/index.html', '/src/version.js'];
  function enqueue(reference, owner) {
    const value = reference.trim();
    if (!value || value.startsWith('#') || /^(?:data|blob):/i.test(value)) return;
    const url = new URL(value, origin + owner);
    if (url.origin !== origin) {
      assert(!localOnly, 'Unexpected external asset: ' + value);
      return;
    }
    assert(!/%2f|%5c/i.test(url.pathname), 'Offline dependency must use ordinary local paths: ' + value);
    if (!required.has(url.pathname)) pending.push(url.pathname);
  }
  while (pending.length) {
    const path = pending.pop();
    if (required.has(path)) continue;
    required.add(path);
    const file = join(directory, decodeURIComponent(path));
    await access(file);
    if (!/\.(?:html|js|css)$/.test(path)) continue;
    const text = await readFile(file, 'utf8');
    if (path.endsWith('.html')) {
      for (const [tag] of text.matchAll(/<(?:script|link|img)\b[^>]*>/gi)) {
        const reference = tag.match(/\b(?:src|href)\s*=\s*(['"])(.*?)\1/i)?.[2];
        if (reference) enqueue(reference, path);
      }
    } else if (path.endsWith('.js')) {
      for (const match of text.matchAll(/^\s*(?:import|export)\s+(?:[^'";]*?\bfrom\s*)?(['"])([^'"]+)\1/gm)) {
        assert(/^(?:\.?\.?\/)/.test(match[2]), 'Browser imports must use local relative/root paths: ' + match[2]);
        enqueue(match[2], path);
      }
      for (const match of text.matchAll(/\bimport\s*\(\s*(['"])([^'"]+)\1\s*\)/g)) {
        if (/^(?:\.?\.?\/)/.test(match[2])) enqueue(match[2], path);
      }
    } else {
      const css = text.replace(/\/\*[\s\S]*?\*\//g, '');
      for (const match of css.matchAll(/@import\s+(?:url\(\s*)?(['"])([^'"]+)\1/gi)) enqueue(match[2], path);
      for (const match of css.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^\s)]+))\s*\)/gi)) {
        enqueue(match[1] ?? match[2] ?? match[3], path);
      }
    }
  }
  return required;
}
