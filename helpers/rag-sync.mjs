/**
 * rag-sync.mjs — Stop hook
 *
 * Auto-syncs new/modified memory files and skill files to LightRAG
 * when Claude's turn ends. Silent fail on all errors.
 */

import { readdirSync, statSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { homedir } from 'node:os';

const BASE_URL = process.env.LIGHTRAG_SERVER_URL || 'http://YOUR_LIGHTRAG_HOST:YOUR_PERSONAL_PORT';
const HOME = homedir();

const CLAUDE_DIR = join(HOME, '.claude');
const PROJECTS_DIR = join(CLAUDE_DIR, 'projects');
const SKILLS_DIR = join(CLAUDE_DIR, 'skills');
const MEMORY_MARKER = join(CLAUDE_DIR, '.lightrag-last-sync');
const SKILLS_MARKER = join(CLAUDE_DIR, '.lightrag-skills-sync');

let cachedToken = null;

async function getToken() {
  if (cachedToken) return cachedToken;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`${BASE_URL}/auth-status`, { signal: controller.signal });
    clearTimeout(timeout);
    if (!res.ok) return null;
    const data = await res.json();
    cachedToken = data.access_token || null;
    return cachedToken;
  } catch {
    return null;
  }
}

function getMarkerTime(markerPath) {
  try {
    const content = readFileSync(markerPath, 'utf-8').trim();
    const parsed = Number(content);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeMarkerTime(markerPath, timeMs) {
  try {
    writeFileSync(markerPath, String(timeMs));
  } catch {}
}

function findModifiedFiles(dir, since, pattern = /\.md$/) {
  const files = [];
  try {
    const scan = (d) => {
      for (const entry of readdirSync(d, { withFileTypes: true })) {
        const full = join(d, entry.name);
        if (entry.isDirectory()) scan(full);
        else if (pattern.test(entry.name)) {
          try {
            const mtime = statSync(full).mtimeMs;
            if (mtime > since) files.push({ path: full, mtime });
          } catch {}
        }
      }
    };
    scan(dir);
  } catch {}
  return files;
}

/**
 * Scan all project memory directories: ~/.claude/projects/*/memory/
 */
function findMemoryFiles(since) {
  const files = [];
  try {
    for (const entry of readdirSync(PROJECTS_DIR, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const memDir = join(PROJECTS_DIR, entry.name, 'memory');
      if (existsSync(memDir)) {
        files.push(...findModifiedFiles(memDir, since));
      }
    }
  } catch {}
  return files;
}

/**
 * Scan only rag-* skill directories (not all skills).
 */
function findSkillFiles(since) {
  const files = [];
  try {
    for (const entry of readdirSync(SKILLS_DIR, { withFileTypes: true })) {
      if (!entry.isDirectory() || !entry.name.startsWith('rag-')) continue;
      files.push(...findModifiedFiles(join(SKILLS_DIR, entry.name), since));
    }
  } catch {}
  return files;
}

async function insertDocument(filePath, token) {
  try {
    const text = readFileSync(filePath, 'utf-8');
    if (!text.trim()) return false;

    const fileSource = `[Auto-sync] ${basename(filePath)} — synced ${new Date().toISOString().slice(0, 10)}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    const res = await fetch(`${BASE_URL}/documents/text`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ file_source: fileSource, text }),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    return res.ok;
  } catch {
    return false;
  }
}

async function main() {
  const token = await getToken();

  const memorySince = getMarkerTime(MEMORY_MARKER);
  const skillsSince = getMarkerTime(SKILLS_MARKER);

  const memoryFiles = findMemoryFiles(memorySince);
  const skillFiles = findSkillFiles(skillsSince);

  if (memoryFiles.length === 0 && skillFiles.length === 0) return;

  // Track max mtime of successfully synced files per category
  let maxMemoryMtime = 0;
  let maxSkillsMtime = 0;

  for (const file of memoryFiles) {
    const ok = await insertDocument(file.path, token);
    if (ok && file.mtime > maxMemoryMtime) maxMemoryMtime = file.mtime;
  }

  for (const file of skillFiles) {
    const ok = await insertDocument(file.path, token);
    if (ok && file.mtime > maxSkillsMtime) maxSkillsMtime = file.mtime;
  }

  // Only advance markers to the max mtime of successfully processed files
  if (maxMemoryMtime > 0) writeMarkerTime(MEMORY_MARKER, maxMemoryMtime);
  if (maxSkillsMtime > 0) writeMarkerTime(SKILLS_MARKER, maxSkillsMtime);
}

main().catch(() => {});
