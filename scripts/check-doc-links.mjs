#!/usr/bin/env node
/**
 * Validates relative Markdown links, heading anchors, and gitignored path
 * references across project documentation (`docs/**`, root `*.md`, and
 * `deploy/*\/TUTORIAL.md`).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function listDocFiles() {
  const out = execFileSync(
    'git',
    ['ls-files', '--', 'docs/*.md', 'docs/**/*.md', '*.md', 'deploy/*/TUTORIAL.md'],
    { cwd: ROOT, encoding: 'utf8' },
  );
  return [...new Set(out.split(/\r?\n/).filter(Boolean))]
    .filter((rel) => fs.existsSync(path.join(ROOT, rel)))
    .sort();
}

/** GitHub-compatible heading slugger (Unicode letters/digits kept, spaces -> `-`). */
export function slugifyHeading(raw) {
  return raw
    .trim()
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_~]/g, '')
    .replace(/<[^>]+>/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-');
}

export function extractAnchors(markdown) {
  const anchors = new Set();
  const counts = new Map();
  let inFence = false;
  for (const line of markdown.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const heading = line.match(/^#{1,6}\s+(.+?)\s*#*\s*$/);
    if (heading) {
      const base = slugifyHeading(heading[1]);
      if (base) {
        const prev = counts.get(base) ?? 0;
        counts.set(base, prev + 1);
        anchors.add(prev === 0 ? base : `${base}-${prev}`);
      }
    }
    for (const match of line.matchAll(/<a\s+[^>]*(?:id|name)=["']([^"']+)["']/gi)) {
      anchors.add(match[1]);
    }
  }
  return anchors;
}

export function stripFencesAndInlineCode(markdown) {
  const lines = markdown.split(/\r?\n/);
  let inFence = false;
  return lines
    .map((line) => {
      if (/^\s*```/.test(line)) {
        inFence = !inFence;
        return '';
      }
      if (inFence) return '';
      return line.replace(/`[^`]*`/g, (m) => ' '.repeat(m.length));
    })
    .join('\n');
}

export function checkDocLinks(root = ROOT) {
  const files = listDocFiles();
  const anchorCache = new Map();
  const getAnchors = (absPath) => {
    if (!anchorCache.has(absPath)) {
      anchorCache.set(absPath, extractAnchors(fs.readFileSync(absPath, 'utf8')));
    }
    return anchorCache.get(absPath);
  };

  const issues = [];
  const linkRe = /!?\[[^\]]*\]\(([^)]+)\)/g;

  for (const rel of files) {
    const abs = path.join(root, rel);
    const raw = fs.readFileSync(abs, 'utf8');
    const cleaned = stripFencesAndInlineCode(raw);
    const dir = path.dirname(abs);

    // Check markdown links and anchors
    const cleanedLines = cleaned.split('\n');
    for (let i = 0; i < cleanedLines.length; i++) {
      const line = cleanedLines[i];
      for (const match of line.matchAll(linkRe)) {
        let target = match[1].trim();
        // Strip optional title: (path "title")
        const titleSep = target.match(/^(\S+)\s+["'(]/);
        if (titleSep) target = titleSep[1];
        if (target.startsWith('<') && target.endsWith('>')) {
          target = target.slice(1, -1);
        }
        if (
          !target ||
          /^(?:https?:|mailto:|tel:|data:|javascript:)/i.test(target) ||
          target.startsWith('/api/')
        ) {
          continue;
        }

        const [filePartRaw, anchorRaw] = target.split('#');
        const filePart = decodeURIComponent(filePartRaw || '');
        const anchor = anchorRaw ? decodeURIComponent(anchorRaw) : '';

        const resolved = filePart
          ? filePart.startsWith('/')
            ? path.join(root, filePart)
            : path.resolve(dir, filePart)
          : abs;

        if (!fs.existsSync(resolved)) {
          issues.push(`${rel}:${i + 1}: broken link "${target}" (target does not exist)`);
          continue;
        }
        const relResolved = path.relative(root, resolved).replace(/\\/g, '/');
        if (relResolved.startsWith('tmp/')) {
          issues.push(`${rel}:${i + 1}: link "${target}" points into gitignored tmp/`);
          continue;
        }
        if (anchor && fs.statSync(resolved).isFile() && resolved.endsWith('.md')) {
          const anchors = getAnchors(resolved);
          if (!anchors.has(anchor) && !anchors.has(anchor.toLowerCase())) {
            issues.push(
              `${rel}:${i + 1}: broken anchor "#${anchor}" in "${filePart || rel}"`,
            );
          }
        }
      }
    }

    // Check backticked references into gitignored tmp/ (excluding local *.local.md notes
    // and local upstream checkout paths under tmp/fontes/ inside docs/externos/).
    const rawLines = raw.split(/\r?\n/);
    let inFence = false;
    for (let i = 0; i < rawLines.length; i++) {
      const line = rawLines[i];
      if (/^\s*```/.test(line)) {
        inFence = !inFence;
        continue;
      }
      if (inFence) continue;
      for (const m of line.matchAll(/`(tmp\/[^`\s]+)`/g)) {
        const ref = m[1];
        if (ref.endsWith('.local.md') || ref.includes('*')) continue;
        if (rel.startsWith('docs/externos/') && ref.startsWith('tmp/fontes/')) continue;
        issues.push(`${rel}:${i + 1}: backticked reference to gitignored path "${ref}"`);
      }
    }
  }

  return { filesCount: files.length, issues };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { filesCount, issues } = checkDocLinks();
  if (issues.length > 0) {
    console.error(`Doc link check failed (${issues.length} issue(s) across ${filesCount} files):`);
    for (const issue of issues) console.error(`  - ${issue}`);
    process.exit(1);
  }
  console.log(`✓ doc links verified across ${filesCount} markdown files`);
}
