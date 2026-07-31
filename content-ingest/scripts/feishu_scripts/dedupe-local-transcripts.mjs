#!/usr/bin/env node

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { glob } from 'node:fs/promises';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = process.env.RESOURCES_ROOT || path.join(SCRIPT_DIR, '../../media_resources');
const DEFAULT_OUT_DIR = process.env.REPORTS_ROOT || path.join(SCRIPT_DIR, '../../reports');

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

function sha1(value, length = 16) {
  return createHash('sha1').update(value).digest('hex').slice(0, length);
}

function parseTitle(raw, filePath) {
  const h1 = raw.match(/^#\s+(.+)$/m);
  if (h1?.[1]) return h1[1].trim();
  return path.basename(filePath, path.extname(filePath)).trim();
}

function parseTranscript(raw) {
  const marker = raw.match(/##\s*转录文本\s*\n([\s\S]*)$/);
  if (!marker) return raw.trim();
  return marker[1]
    .replace(/\n-{3,}\n[\s\S]*$/g, '')
    .trim();
}

function normalizeChineseText(text) {
  return text
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[^\p{Script=Han}a-z0-9]+/gu, '')
    .trim();
}

function inferPlatform(filePath) {
  const base = path.basename(filePath);
  if (base.startsWith('小红书_')) return '小红书';
  return '抖音';
}

function getAccountName(filePath, root) {
  const relative = path.relative(root, filePath);
  return relative.split(path.sep)[0] || '';
}

function firstSentence(text) {
  return text
    .split(/[。！？!?\n]/)
    .map((item) => item.trim())
    .find(Boolean) || '';
}

function shingleSet(text, size = 8) {
  if (text.length <= size) return new Set(text ? [text] : []);
  const set = new Set();
  for (let i = 0; i <= text.length - size; i += 1) {
    set.add(text.slice(i, i + size));
  }
  return set;
}

function jaccard(a, b) {
  if (!a.size && !b.size) return 1;
  let intersection = 0;
  const small = a.size <= b.size ? a : b;
  const large = a.size <= b.size ? b : a;
  for (const item of small) {
    if (large.has(item)) intersection += 1;
  }
  return intersection / (a.size + b.size - intersection);
}

function titleSimilarity(a, b) {
  const left = shingleSet(a, 4);
  const right = shingleSet(b, 4);
  return jaccard(left, right);
}

function transcriptSimilarity(a, b) {
  const left = shingleSet(a, 12);
  const right = shingleSet(b, 12);
  return jaccard(left, right);
}

function groupBy(items, keyFn) {
  const map = new Map();
  for (const item of items) {
    const key = keyFn(item);
    if (!key) continue;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  }
  return [...map.entries()]
    .filter(([, group]) => group.length > 1)
    .map(([key, group]) => ({ key, items: group }));
}

function hasEnoughTranscript(item) {
  return item.normalizedTranscript.length >= 80;
}

function hasEnoughTitle(item) {
  return item.normalizedTitle.length >= 8;
}

function chooseRepresentative(group) {
  return [...group].sort((a, b) => {
    const aLength = a.transcript?.length ?? a.transcript_chars ?? 0;
    const bLength = b.transcript?.length ?? b.transcript_chars ?? 0;
    const lengthDiff = bLength - aLength;
    if (lengthDiff) return lengthDiff;
    return a.file.localeCompare(b.file, 'zh-Hans-CN');
  })[0];
}

function makeGroup(items, reason, score = 1) {
  const representative = chooseRepresentative(items);
  return {
    group_id: `${reason}-${sha1(items.map((item) => item.file).sort().join('|'), 12)}`,
    reason,
    score,
    representative: representative.file,
    items: items.map((item) => ({
      file: item.file,
      account: item.account,
      platform: item.platform,
      title: item.title,
      transcript_chars: item.transcript?.length ?? item.transcript_chars ?? 0,
    })),
  };
}

function buildPotentialGroups(items) {
  const groups = [];
  const usedPairs = new Set();

  for (let i = 0; i < items.length; i += 1) {
    for (let j = i + 1; j < items.length; j += 1) {
      const a = items[i];
      const b = items[j];
      if (!hasEnoughTranscript(a) || !hasEnoughTranscript(b)) continue;

      const lengthRatio = Math.min(a.normalizedTranscript.length, b.normalizedTranscript.length)
        / Math.max(a.normalizedTranscript.length || 1, b.normalizedTranscript.length || 1);

      if (lengthRatio < 0.55) continue;

      const titleScore = titleSimilarity(a.normalizedTitle, b.normalizedTitle);
      const hookScore = titleSimilarity(a.normalizedHook, b.normalizedHook);

      if (titleScore < 0.7 && hookScore < 0.7) continue;

      const transcriptScore = transcriptSimilarity(a.normalizedTranscript, b.normalizedTranscript);
      const combined = Math.max(transcriptScore, titleScore * 0.75 + hookScore * 0.25);

      if (transcriptScore >= 0.82 || combined >= 0.86) {
        const pairKey = [a.file, b.file].sort().join('|');
        if (!usedPairs.has(pairKey)) {
          usedPairs.add(pairKey);
          groups.push(makeGroup([a, b], 'potential_similar', Number(combined.toFixed(4))));
        }
      }
    }
  }

  return groups;
}

function mergeGroups(groups) {
  const parent = new Map();

  function find(x) {
    if (!parent.has(x)) parent.set(x, x);
    const p = parent.get(x);
    if (p === x) return x;
    const root = find(p);
    parent.set(x, root);
    return root;
  }

  function union(a, b) {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parent.set(rootB, rootA);
  }

  for (const group of groups) {
    const files = group.items.map((item) => item.file);
    for (const file of files.slice(1)) union(files[0], file);
  }

  const merged = new Map();
  for (const group of groups) {
    for (const item of group.items) {
      const root = find(item.file);
      if (!merged.has(root)) {
        merged.set(root, {
          reasons: new Set(),
          maxScore: 0,
          items: new Map(),
        });
      }
      const target = merged.get(root);
      target.reasons.add(group.reason);
      target.maxScore = Math.max(target.maxScore, group.score);
      target.items.set(item.file, item);
    }
  }

  return [...merged.values()].map((group) => {
    const items = [...group.items.values()];
    return makeGroup(items, [...group.reasons].sort().join('+'), Number(group.maxScore.toFixed(4)));
  });
}

async function loadItems(root) {
  const files = [];
  for await (const filePath of glob('*/transcripts/*.md', { cwd: root })) {
    files.push(path.join(root, filePath));
  }
  files.sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));

  const items = [];
  for (const file of files) {
    const raw = await readFile(file, 'utf8');
    const title = parseTitle(raw, file);
    const transcript = parseTranscript(raw);
    const hook = firstSentence(transcript);
    const normalizedTitle = normalizeChineseText(title);
    const normalizedTranscript = normalizeChineseText(transcript);
    const normalizedHook = normalizeChineseText(hook);

    items.push({
      file,
      account: getAccountName(file, root),
      platform: inferPlatform(file),
      title,
      hook,
      transcript,
      normalizedTitle,
      normalizedTranscript,
      normalizedHook,
      titleHash: sha1(normalizedTitle),
      transcriptHash: sha1(normalizedTranscript),
    });
  }

  return items;
}

function buildSyncManifest(items, duplicateGroups) {
  const duplicateToRepresentative = new Map();
  for (const group of duplicateGroups) {
    for (const item of group.items) {
      if (item.file !== group.representative) {
        duplicateToRepresentative.set(item.file, group.representative);
      }
    }
  }

  return items.map((item) => ({
    file: item.file,
    account: item.account,
    platform: item.platform,
    title: item.title,
    should_sync: !duplicateToRepresentative.has(item.file),
    duplicate_of: duplicateToRepresentative.get(item.file) || '',
  }));
}

function renderMarkdown({ items, groups, manifest }) {
  const duplicateItems = manifest.filter((item) => !item.should_sync).length;
  const syncItems = manifest.filter((item) => item.should_sync).length;
  const lines = [
    '# 本地转写去重报告',
    '',
    `- 扫描文件数：${items.length}`,
    `- 去重后建议同步数：${syncItems}`,
    `- 建议暂不同步重复数：${duplicateItems}`,
    `- 重复/疑似重复组数：${groups.length}`,
    '',
    '## 规则',
    '',
    '1. 完全重复：规范化后的转写文本完全一致。',
    '2. 标题重复：规范化后的标题完全一致。',
    '3. 疑似重复：标题或 Hook 高相似，且转写文本整体相似度达到阈值。',
    '4. 本报告不删除、不移动任何文件，只生成同步建议。',
    '',
    '## 重复组预览',
    '',
  ];

  for (const group of groups.slice(0, 50)) {
    lines.push(`### ${group.group_id}`);
    lines.push('');
    lines.push(`- 原因：${group.reason}`);
    lines.push(`- 相似分：${group.score}`);
    lines.push(`- 建议保留：${group.representative}`);
    lines.push('');
    for (const item of group.items) {
      lines.push(`- ${item.file}`);
      lines.push(`  标题：${item.title}`);
    }
    lines.push('');
  }

  if (groups.length > 50) {
    lines.push(`仅预览前 50 组，完整结果见 JSON 报告。`);
  }

  return `${lines.join('\n')}\n`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const root = path.resolve(args.root || DEFAULT_ROOT);
  const outDir = path.resolve(args.out || DEFAULT_OUT_DIR);
  await mkdir(outDir, { recursive: true });

  const items = await loadItems(root);
  const exactTranscriptGroups = groupBy(
    items.filter(hasEnoughTranscript),
    (item) => item.transcriptHash,
  )
    .map((group) => makeGroup(group.items, 'exact_transcript', 1));
  const exactTitleGroups = groupBy(
    items.filter(hasEnoughTitle),
    (item) => item.titleHash,
  )
    .map((group) => makeGroup(group.items, 'exact_title', 1));
  const potentialGroups = buildPotentialGroups(items);
  const groups = mergeGroups([...exactTranscriptGroups, ...exactTitleGroups, ...potentialGroups]);
  const manifest = buildSyncManifest(items, groups);

  const report = {
    root,
    scanned_files: items.length,
    suggested_sync_count: manifest.filter((item) => item.should_sync).length,
    suggested_duplicate_count: manifest.filter((item) => !item.should_sync).length,
    duplicate_group_count: groups.length,
    groups,
  };

  const reportJson = path.join(outDir, '本地转写去重报告.json');
  const reportMd = path.join(outDir, '本地转写去重报告.md');
  const manifestJson = path.join(outDir, '本地转写同步清单.json');

  await writeFile(reportJson, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  await writeFile(reportMd, renderMarkdown({ items, groups, manifest }), 'utf8');
  await writeFile(manifestJson, `${JSON.stringify({ root, items: manifest }, null, 2)}\n`, 'utf8');

  console.log(JSON.stringify({
    scanned_files: report.scanned_files,
    suggested_sync_count: report.suggested_sync_count,
    suggested_duplicate_count: report.suggested_duplicate_count,
    duplicate_group_count: report.duplicate_group_count,
    report_json: reportJson,
    report_md: reportMd,
    manifest_json: manifestJson,
  }, null, 2));
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
