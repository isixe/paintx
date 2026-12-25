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

const bullets = lines
  .slice(startIndex + 1, endIndex)
  .map((line) => line.trimEnd())
  .join('\n')
  .trim();

if (!bullets) {
  console.error(`CHANGELOG.md section for version "${version}" is empty.`);
  process.exit(1);
}

const releaseNotes = [
  '## 更新内容',
  '',
  bullets,
  '',
  '## 下载说明',
  '',
  '- Windows：选择安装版（`-setup.exe`）或便携版（`-portable.exe`）',
  '- Linux：选择 `.AppImage` 或 `.deb`',
  '- macOS：选择对应芯片的 `.dmg`（Apple Silicon / Intel）',
  '',
  '> 浏览器用户无需更新，直接使用在线版本即可。',
  '',
].join('\n');

const outputPath = resolve(process.cwd(), outFile);
writeFileSync(outputPath, releaseNotes, 'utf8');
console.log(`Wrote release notes for v${version} to ${outputPath} (${releaseNotes.length} chars).`);
