#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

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

function printHelp() {
  console.log(`
Usage:
  node scripts/playwright_mcp/setup-playwright-mcp.mjs [--name playwright] [--profile-dir <dir>] [--output-dir <dir>]

Description:
  Registers a persistent Playwright MCP server in Codex using a dedicated browser profile.

Examples:
  node scripts/playwright_mcp/setup-playwright-mcp.mjs
  node scripts/playwright_mcp/setup-playwright-mcp.mjs --name playwright-p1
  node scripts/playwright_mcp/setup-playwright-mcp.mjs --profile-dir ~/.codex/playwright-mcp-profile
`);
}

function run(command, args) {
  return execFileSync(command, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function runAllowFailure(command, args) {
  try {
    return {
      ok: true,
      stdout: run(command, args),
    };
  } catch (error) {
    return {
      ok: false,
      stdout: error.stdout?.toString() || '',
      stderr: error.stderr?.toString() || '',
      status: error.status,
    };
  }
}

function expandHome(input) {
  if (!input) return input;
  if (input === '~') return os.homedir();
  if (input.startsWith('~/')) return path.join(os.homedir(), input.slice(2));
  return input;
}

function ensureDir(dir) {
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  printHelp();
  process.exit(0);
}

const name = args.name || 'playwright';
const profileDir = path.resolve(expandHome(args['profile-dir'] || '~/.codex/playwright-mcp-profile'));
const outputDir = path.resolve(expandHome(args['output-dir'] || '~/.codex/playwright-mcp-output'));
const scriptDir = path.dirname(fileURLToPath(import.meta.url));

ensureDir(profileDir);
ensureDir(outputDir);

const codexCheck = runAllowFailure('codex', ['--version']);
if (!codexCheck.ok) {
  console.error('codex command not found. Install Codex first.');
  process.exit(1);
}

const nodeCheck = runAllowFailure('npx', ['-y', '@playwright/mcp@latest', '--version']);
if (!nodeCheck.ok) {
  console.error('npx could not run @playwright/mcp@latest.');
  console.error(nodeCheck.stderr || nodeCheck.stdout);
  process.exit(1);
}

const existing = runAllowFailure('codex', ['mcp', 'get', name]);
if (existing.ok) {
  console.log(`MCP server already exists: ${name}`);
  console.log(existing.stdout.trim());
  console.log('');
  console.log('No changes made. Use a different --name if you want another registration.');
  process.exit(0);
}

const addArgs = [
  'mcp',
  'add',
  name,
  '--',
  'npx',
  '-y',
  '@playwright/mcp@latest',
  '--browser',
  'chrome',
  '--caps',
  'vision,pdf',
  '--user-data-dir',
  profileDir,
  '--output-dir',
  outputDir,
  '--save-session',
];

const added = runAllowFailure('codex', addArgs);
if (!added.ok) {
  console.error('Failed to register Playwright MCP server.');
  console.error(added.stderr || added.stdout);
  process.exit(1);
}

console.log(`Registered MCP server: ${name}`);
console.log(`Profile dir: ${profileDir}`);
console.log(`Output dir: ${outputDir}`);
console.log('');
console.log('Next steps:');
console.log(`1. node "${path.join(scriptDir, 'open-login-browser.mjs')}" --profile-dir "${profileDir}"`);
console.log(`2. In that Chrome window, login to Feishu and Douyin once.`);
console.log('3. Close that Chrome window before running Playwright MCP tasks.');
