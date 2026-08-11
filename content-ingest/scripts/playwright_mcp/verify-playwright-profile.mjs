#!/usr/bin/env node

import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i];
    if (!item.startsWith('--')) continue;
    const key = item.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) {
      args[key] = true;
    } else {
      args[key] = next;
      i += 1;
    }
  }
  return args;
}

function expandHome(input) {
  if (!input) return input;
  if (input === '~') return os.homedir();
  if (input.startsWith('~/')) return path.join(os.homedir(), input.slice(2));
  return input;
}

function sqliteQuery(dbPath, sql) {
  return execFileSync('sqlite3', [dbPath, sql], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

const args = parseArgs(process.argv.slice(2));
const profileDir = path.resolve(expandHome(args['profile-dir'] || '~/.codex/playwright-mcp-profile'));
const defaultDir = path.join(profileDir, 'Default');
const historyPath = path.join(defaultDir, 'History');
const cookiesPath = path.join(defaultDir, 'Cookies');

if (!existsSync(defaultDir)) {
  console.error(`Profile not found: ${defaultDir}`);
  process.exit(1);
}

const summary = {
  profile_dir: profileDir,
  has_history: existsSync(historyPath),
  has_cookies: existsSync(cookiesPath),
  has_local_storage: existsSync(path.join(defaultDir, 'Local Storage')),
  has_indexeddb: existsSync(path.join(defaultDir, 'IndexedDB')),
  recent_feishu_urls: [],
  recent_douyin_urls: [],
  douyin_cookie_hosts: [],
};

try {
  if (summary.has_history) {
    const feishu = sqliteQuery(
      historyPath,
      "select url from urls where url like '%feishu%' or url like '%lark%' or url like '%larksuite%' order by last_visit_time desc limit 10;",
    );
    const douyin = sqliteQuery(
      historyPath,
      "select url from urls where url like '%douyin%' order by last_visit_time desc limit 10;",
    );
    summary.recent_feishu_urls = feishu ? feishu.split('\n') : [];
    summary.recent_douyin_urls = douyin ? douyin.split('\n') : [];
  }

  if (summary.has_cookies) {
    const hosts = sqliteQuery(
      cookiesPath,
      "select distinct host_key from cookies where host_key like '%douyin%' or host_key like '%feishu%' or host_key like '%lark%' order by host_key limit 20;",
    );
    summary.douyin_cookie_hosts = hosts ? hosts.split('\n') : [];
  }
} catch (error) {
  summary.sqlite_note = `sqlite query skipped: ${error.message}`;
}

console.log(JSON.stringify(summary, null, 2));
