#!/usr/bin/env node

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

function printHelp() {
  console.log(`
Usage:
  node scripts/playwright_mcp/open-login-browser.mjs [--profile-dir <dir>]

Description:
  Opens a dedicated Chrome instance for first-time manual login.
`);
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  printHelp();
  process.exit(0);
}

const profileDir = path.resolve(expandHome(args['profile-dir'] || '~/.codex/playwright-mcp-profile'));

try {
  execFileSync('open', [
    '-na',
    'Google Chrome',
    '--args',
    `--user-data-dir=${profileDir}`,
    '--new-window',
    'https://www.feishu.cn',
    'https://www.douyin.com',
  ], { stdio: 'ignore' });
} catch (error) {
  console.error('Failed to open Google Chrome.');
  console.error(error.message);
  process.exit(1);
}

console.log(`Opened Chrome with profile: ${profileDir}`);
console.log('Login to Feishu and Douyin in that window, then close it before running Playwright MCP tasks.');
