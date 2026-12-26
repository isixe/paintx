import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [, , rawTag, outFile = 'release-notes.md'] = process.argv;

if (!rawTag) {
  console.error('Usage: node scripts/release-notes.mjs <tag-or-version> [output-file]');
  process.exit(1);
}

const version = rawTag.replace(/^v/i, '');
const changelogPath = resolve(process.cwd(), 'CHANGELOG.md');
const changelog = readFileSync(changelogPath, 'utf8').replace(/\r\n?/g, '\n');

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const headingPattern = new RegExp(`^##\\s+v?${escapeRegExp(version)}(?:\\s|$)`, 'i');
const lines = changelog.split('\n');
const startIndex = lines.findIndex((line) => headingPattern.test(line));

if (startIndex === -1) {
  const available = lines
    .filter((line) => /^##\s+/.test(line))
    .map((line) => line.replace(/^##\s+/, '').trim())
    .join(', ');
  console.error(`No CHANGELOG.md section found for version "${version}". Available: ${available}`);
  process.exit(1);
}

let endIndex = lines.length;
for (let index = startIndex + 1; index < lines.length; index += 1) {
  if (/^##\s+/.test(lines[index])) {
    endIndex = index;
    break;
  }
}

// Each version section holds "### 中文" and "### English" subsections; the
// release body is emitted with both so the GitHub release reads bilingually.
function sectionLines(name) {
  const pattern = new RegExp(`^###\\s+${name}\\s*$`, 'i');
  const start = lines.findIndex(
    (line, index) => index > startIndex && index < endIndex && pattern.test(line),
  );
  if (start === -1) return [];
  let stop = endIndex;
  for (let index = start + 1; index < endIndex; index += 1) {
    if (/^#{2,3}\s+/.test(lines[index])) {
      stop = index;
      break;
    }
  }
  return lines
    .slice(start + 1, stop)
    .map((line) => line.trimEnd())
    .join('\n')
    .trim();
}

const zhNotes = sectionLines('中文');
const enNotes = sectionLines('English');

if (!zhNotes && !enNotes) {
  console.error(`CHANGELOG.md section for version "${version}" has no "### 中文" or "### English" notes.`);
  process.exit(1);
}

const blocks = [];
if (enNotes) blocks.push(["## What's New", '', enNotes, ''].join('\n'));
if (zhNotes) blocks.push(['## 更新内容', '', zhNotes, ''].join('\n'));
blocks.push(
  [
    '## 下载说明 / Download',
    '',
    '- Windows：选择安装版（`-setup.exe`）或便携版（`-portable.exe`）/ Choose the installer (`-setup.exe`) or portable (`-portable.exe`)',
    '- Linux：选择 `.AppImage` 或 `.deb` / Pick `.AppImage` or `.deb`',
    '- macOS：选择对应芯片的 `.dmg`（Apple Silicon / Intel）/ Pick the `.dmg` for your chip (Apple Silicon / Intel)',
    '',
    '> 浏览器用户无需更新，直接使用在线版本即可。/ Browser users do not need to update — just use the web version.',
    '',
  ].join('\n'),
);

const releaseNotes = blocks.join('\n');

const outputPath = resolve(process.cwd(), outFile);
writeFileSync(outputPath, releaseNotes, 'utf8');
console.log(`Wrote bilingual release notes for v${version} to ${outputPath} (${releaseNotes.length} chars).`);
