#!/usr/bin/env node

import { constants } from 'node:fs';
import { access, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { glob } from 'node:fs/promises';

import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = process.env.RESOURCES_ROOT || path.join(SCRIPT_DIR, '../../media_resources');
const DEFAULT_REPORT = process.env.REPORT_PATH || path.join(SCRIPT_DIR, '../../reports/弱咨询相关移动报告.json');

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
    const candidate = path.join(dir, `${stem}__weak_${i}${ext}`);
    if (!(await exists(candidate))) return candidate;
  }
  throw new Error(`Cannot find non-overwriting target for: ${targetPath}`);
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

function normalize(text) {
  return text
    .toLowerCase()
    .replace(/[^\p{Script=Han}a-z0-9]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function countMatches(text, patterns) {
  return patterns.filter((pattern) => pattern.test(text)).length;
}

function matchedLabels(text, entries) {
  return entries
    .filter(([, pattern]) => pattern.test(text))
    .map(([label]) => label);
}

const weakEntries = [
  ['活动宣传', /活动|专场|相亲局|交友局|大集|读书会|烧烤|音乐节|旅行社|自驾游|放烟花|求姻缘|红螺寺|报名|名额|门槛|无门槛|线下|现场实况/],
  ['直播预告', /直播|开播|点播|今晚|明天|周末|下周|不见不散|近期.*安排|活动安排/],
  ['日常记录', /演唱会|五月天|鸟巢|维多利亚港|香港|健身房|雾化|新家|婚礼|证婚人|孩子|女儿|爸爸当家|吃饭|自助餐|开网约车|生活实况|成长快乐/],
  ['品牌宣传', /欢迎大家来玩|会员|结婚送|我们的活动|组织的|每个月.*场|普通活动/],
];

const strongEntries = [
  ['择偶建议', /择偶|找对象|相亲难题|相亲问题|婚恋|婚姻|恋爱|分手|复合|短择|上嫁|下嫁|慕强|门当户对|条件|要求|颜值打分|吸引|付出|真诚|筛选|对象/],
  ['咨询拆解', /为什么|怎么办|问题|建议|路径|困境|选择|标准|公式|识别|判断|原因|心态|认知|案例|分析|解释/],
  ['用户画像', /男生|女生|富二代|白富美|博士|程序员|投行|精英|创一代|老板|土著|离异|母单|家境|收入|资产/],
];

function classifyWeak({ title, transcript }) {
  const normalizedTitle = normalize(title);
  const normalizedTranscript = normalize(transcript);
  const head = normalizedTranscript.slice(0, 500);
  const text = `${normalizedTitle} ${head}`;
  const fullText = `${normalizedTitle} ${normalizedTranscript}`;

  const weakLabels = matchedLabels(text, weakEntries);
  const strongLabels = matchedLabels(fullText, strongEntries);
  const weakScore = countMatches(text, weakEntries.map(([, pattern]) => pattern));
  const strongScore = countMatches(fullText, strongEntries.map(([, pattern]) => pattern));

  const transcriptChars = transcript.replace(/\s+/g, '').length;

  if (transcriptChars < 80 && weakScore >= 1) {
    return {
      isWeak: true,
      category: '短文本活动/日常信息',
      weakScore,
      strongScore,
      weakLabels,
      strongLabels,
    };
  }

  if (weakScore >= 2 && strongScore <= 1) {
    return {
      isWeak: true,
      category: '活动宣传/直播预告',
      weakScore,
      strongScore,
      weakLabels,
      strongLabels,
    };
  }

  if (weakScore >= 1 && strongScore === 0) {
    return {
      isWeak: true,
      category: '弱咨询相关',
      weakScore,
      strongScore,
      weakLabels,
      strongLabels,
    };
  }

  return {
    isWeak: false,
    category: '',
    weakScore,
    strongScore,
    weakLabels,
    strongLabels,
  };
}

function targetForTranscript(filePath, root) {
  const sourceDir = path.dirname(filePath);
  const accountDir = path.dirname(sourceDir);
  const account = path.basename(accountDir);
  return path.join(root, '弱咨询相关', account, 'transcripts', path.basename(filePath));
}

async function loadCandidates(root) {
  const files = [];
  for await (const file of glob('*/transcripts/*.md', { cwd: root })) {
    files.push(path.join(root, file));
  }
  files.sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));

  const candidates = [];
  const retained = [];

  for (const file of files) {
    const raw = await readFile(file, 'utf8');
    const title = parseTitle(raw, file);
    const transcript = parseTranscript(raw);
    const classification = classifyWeak({ title, transcript });
    const item = {
      file,
      account: path.relative(root, file).split(path.sep)[0],
      title,
      transcript_chars: transcript.replace(/\s+/g, '').length,
      ...classification,
    };
    if (classification.isWeak) candidates.push(item);
    else retained.push(item);
  }

  return { files, candidates, retained };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const root = path.resolve(args.root || DEFAULT_ROOT);
  const reportPath = path.resolve(args.report || DEFAULT_REPORT);
  const dryRun = Boolean(args['dry-run']);

  const { files, candidates, retained } = await loadCandidates(root);
  const moved = [];
  const failed = [];

  for (const item of candidates) {
    const source = item.file;
    const baseTarget = targetForTranscript(source, root);
    try {
      const target = await nonOverwritingTarget(baseTarget);
      if (!dryRun) {
        await mkdir(path.dirname(target), { recursive: true });
        await rename(source, target);
      }
      moved.push({
        source,
        target,
        account: item.account,
        title: item.title,
        category: item.category,
        weakLabels: item.weakLabels,
        strongLabels: item.strongLabels,
        transcript_chars: item.transcript_chars,
      });
    } catch (error) {
      failed.push({ source, target: baseTarget, error: error.message });
    }
  }

  const report = {
    dry_run: dryRun,
    root,
    scanned_count: files.length,
    weak_candidate_count: candidates.length,
    retained_count: retained.length,
    moved_count: moved.length,
    failed_count: failed.length,
    moved,
    failed,
  };

  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

  const byAccount = {};
  const byCategory = {};
  for (const item of moved) {
    byAccount[item.account] = (byAccount[item.account] || 0) + 1;
    byCategory[item.category] = (byCategory[item.category] || 0) + 1;
  }

  console.log(JSON.stringify({
    dry_run: dryRun,
    scanned_count: report.scanned_count,
    weak_candidate_count: report.weak_candidate_count,
    retained_count: report.retained_count,
    moved_count: report.moved_count,
    failed_count: report.failed_count,
    byAccount,
    byCategory,
    report: reportPath,
  }, null, 2));
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
