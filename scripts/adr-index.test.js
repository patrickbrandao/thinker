const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ADR_DIR = path.resolve(__dirname, '../docs/adr');
const README_PATH = path.join(ADR_DIR, 'README.md');

function listAdrFiles() {
  return fs
    .readdirSync(ADR_DIR)
    .filter((file) => /^\d{4}-.+\.md$/.test(file))
    .sort();
}

function parseHeader(content) {
  const lines = content.split(/\r?\n/).slice(0, 20);
  const statusLine = lines.find((line) => /^-\s+\*{0,2}Status:\*{0,2}/i.test(line)) ?? '';
  const amendsLines = lines.filter((line) =>
    /^-\s+\*{0,2}(Altera|Substitui|Emenda):\*{0,2}/i.test(line),
  );
  return { statusLine, amendsLines };
}

function extractAdrNumbers(line) {
  const nums = new Set();
  for (const match of line.matchAll(/\b(?:ADR\s+)?(\d{4})\b/g)) {
    nums.add(match[1]);
  }
  for (const match of line.matchAll(/\((\d{4})-[^)]+\.md\)/g)) {
    nums.add(match[1]);
  }
  return [...nums];
}

describe('docs/adr index and reciprocal status checks', () => {
  const files = listAdrFiles();
  const byNumber = new Map(files.map((file) => [file.slice(0, 4), file]));
  const readme = fs.readFileSync(README_PATH, 'utf8');

  it('lists every ADR file in docs/adr/README.md without broken or duplicate entries', () => {
    const indexed = new Map();
    for (const line of readme.split(/\r?\n/)) {
      const rowMatch = line.match(/^\|\s*\[(\d{4})\]\(([^)]+)\)\s*\|/);
      if (!rowMatch) continue;
      const [, num, target] = rowMatch;
      assert.ok(!indexed.has(num), `Duplicate ADR ${num} in docs/adr/README.md`);
      assert.ok(fs.existsSync(path.join(ADR_DIR, target)), `Broken link in index: ${target}`);
      indexed.set(num, target);
    }

    for (const file of files) {
      const num = file.slice(0, 4);
      assert.equal(
        indexed.get(num),
        file,
        `ADR ${file} is missing or mislinked in docs/adr/README.md`,
      );
    }
  });

  it('requires every Altera/Substitui reference to have a reciprocal note in the target ADR Status', () => {
    const missing = [];
    for (const file of files) {
      const sourceNum = file.slice(0, 4);
      const { amendsLines } = parseHeader(fs.readFileSync(path.join(ADR_DIR, file), 'utf8'));
      for (const line of amendsLines) {
        for (const targetNum of extractAdrNumbers(line)) {
          if (targetNum === sourceNum) continue;
          const targetFile = byNumber.get(targetNum);
          if (!targetFile) continue;
          const targetHeader = parseHeader(
            fs.readFileSync(path.join(ADR_DIR, targetFile), 'utf8'),
          );
          if (!targetHeader.statusLine.includes(sourceNum)) {
            missing.push(
              `${file} declares "${line.trim()}", but ${targetFile} Status ("${targetHeader.statusLine.trim()}") does not reference ${sourceNum}`,
            );
          }
        }
      }
    }
    assert.deepEqual(missing, []);
  });

  it('reflects amended/superseded links from ADR Status headers in docs/adr/README.md', () => {
    const rowByNum = new Map();
    for (const line of readme.split(/\r?\n/)) {
      const rowMatch = line.match(/^\|\s*\[(\d{4})\]\([^)]+\)\s*\|/);
      if (rowMatch) rowByNum.set(rowMatch[1], line);
    }

    for (const file of files) {
      const num = file.slice(0, 4);
      const { statusLine } = parseHeader(fs.readFileSync(path.join(ADR_DIR, file), 'utf8'));
      if (!/(alterad|emendad|substitu[íi]d)/i.test(statusLine)) continue;
      const row = rowByNum.get(num) ?? '';
      for (const ref of extractAdrNumbers(statusLine)) {
        if (ref === num) continue;
        assert.ok(
          row.includes(`[${ref}]`),
          `docs/adr/README.md row for ${num} must reference ${ref} (from ${file} Status)`,
        );
      }
    }
  });
});
