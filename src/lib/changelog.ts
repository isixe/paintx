import changelogSource from '../../CHANGELOG.md?raw';
import type { Locale } from './i18n';

export interface ReleaseNoteBlock {
  kind: 'heading' | 'bullet' | 'note' | 'text';
  text: string;
}

export interface ChangelogEntry {
  version: string;
  notes: Partial<Record<Locale, string>>;
}

const LOCALE_HEADINGS: Record<string, Locale> = {
  中文: 'zh',
  english: 'en',
};

function cleanInlineMarkdown(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1');
}

export function parseReleaseNoteBlocks(markdown: string): ReleaseNoteBlock[] {
  const blocks: ReleaseNoteBlock[] = [];
  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('# ')) continue;
    const heading = line.match(/^#{2,6}\s+(.*)$/);
    if (heading) {
      blocks.push({ kind: 'heading', text: cleanInlineMarkdown(heading[1]) });
      continue;
    }
    const bullet = line.match(/^[-*+]\s+(.*)$/);
    if (bullet) {
      blocks.push({ kind: 'bullet', text: cleanInlineMarkdown(bullet[1]) });
      continue;
    }
    const note = line.match(/^>\s?(.*)$/);
    if (note) {
      blocks.push({ kind: 'note', text: cleanInlineMarkdown(note[1]) });
      continue;
    }
    blocks.push({ kind: 'text', text: cleanInlineMarkdown(line) });
  }
  return blocks;
}

function parseChangelog(source: string): ChangelogEntry[] {
  const entries: ChangelogEntry[] = [];
  let entry: ChangelogEntry | null = null;
  let activeLocale: Locale | null = null;
  let noteLines: string[] = [];

  const flushNotes = () => {
    if (!entry || !activeLocale) return;
    const text = noteLines.join('\n').trim();
    if (text) entry.notes[activeLocale] = text;
    noteLines = [];
  };

  for (const rawLine of source.replace(/\r\n?/g, '\n').split('\n')) {
    const versionMatch = rawLine.match(/^##\s+v?([^\s#]+)\s*$/i);
    if (versionMatch) {
      flushNotes();
      activeLocale = null;
      entry = { version: versionMatch[1], notes: {} };
      entries.push(entry);
      continue;
    }
    if (!entry) continue;
    const localeMatch = rawLine.match(/^###\s+(.+?)\s*$/);
    if (localeMatch) {
      flushNotes();
      activeLocale = LOCALE_HEADINGS[localeMatch[1].trim().toLowerCase()] ?? null;
      continue;
    }
    if (activeLocale) noteLines.push(rawLine);
  }
  flushNotes();

  return entries.filter((item) => item.notes.zh || item.notes.en);
}

export const changelogEntries = parseChangelog(changelogSource);

export function getChangelogEntry(tagOrVersion: string | null | undefined): ChangelogEntry | null {
  if (!tagOrVersion) return null;
  const normalized = tagOrVersion.trim().replace(/^v/i, '').toLowerCase();
  return changelogEntries.find((entry) => entry.version.toLowerCase() === normalized) ?? null;
}
