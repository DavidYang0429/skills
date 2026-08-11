#!/usr/bin/env node

import { constants } from 'node:fs';
import { access, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_MANIFEST = process.env.MANIFEST_PATH || path.join(SCRIPT_DIR, '../../reports/本地转写同步清单.json');
const DEFAULT_REPORT = process.env.REPORT_PATH || path.join(SCRIPT_DIR, '../../reports/潜在重复内容移动报告.json');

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

async function exists(filePath) {
  try {
    await access(filePath, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function nonOverwritingTarget(targetPath) {
  if (!(await exists(targetPath))) return targetPath;

  const dir = path.dirname(targetPath);
  const ext = path.extname(targetPath);
  const stem = path.basename(targetPath, ext);

  for (let i = 1; i < 10_000; i += 1) {
    const candidate = path.join(dir, `${stem}__duplicate_${i}${ext}`);
    if (!(await exists(candidate))) return candidate;
  }

  throw new Error(`Cannot find non-overwriting target for: ${targetPath}`);
}

function targetForTranscript(filePath) {
  const sourceDir = path.dirname(filePath);
  const accountDir = path.dirname(sourceDir);
  return path.join(accountDir, '潜在重复内容', 'transcripts', path.basename(filePath));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const manifestPath = path.resolve(args.manifest || DEFAULT_MANIFEST);
  const reportPath = path.resolve(args.report || DEFAULT_REPORT);
  const dryRun = Boolean(args['dry-run']);
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  const duplicates = (manifest.items || []).filter((item) => !item.should_sync);

  const moved = [];
  const skipped = [];
  const failed = [];

  for (const item of duplicates) {
    const source = path.resolve(item.file);
    const baseTarget = targetForTranscript(source);

    try {
      if (!(await exists(source))) {
        skipped.push({ source, reason: 'source_missing' });
        continue;
      }

      const target = await nonOverwritingTarget(baseTarget);
      if (dryRun) {
        moved.push({ source, target, dry_run: true });
        continue;
      }

      await mkdir(path.dirname(target), { recursive: true });
      await rename(source, target);
      moved.push({ source, target });
    } catch (error) {
      failed.push({ source, target: baseTarget, error: error.message });
    }
  }

  const report = {
    dry_run: dryRun,
    manifest: manifestPath,
    duplicate_count: duplicates.length,
    moved_count: moved.length,
    skipped_count: skipped.length,
    failed_count: failed.length,
    moved,
    skipped,
    failed,
  };

  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({
    dry_run: dryRun,
    duplicate_count: report.duplicate_count,
    moved_count: report.moved_count,
    skipped_count: report.skipped_count,
    failed_count: report.failed_count,
    report: reportPath,
  }, null, 2));
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
