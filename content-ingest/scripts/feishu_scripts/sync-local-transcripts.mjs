#!/usr/bin/env node

import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { glob } from 'node:fs/promises';

const FEISHU_BASE = 'https://open.feishu.cn/open-apis';
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CONFIG = path.join(SCRIPT_DIR, 'feishu.config.json');
const DEFAULT_TRANSCRIPTS_ROOT = process.env.RESOURCES_ROOT || path.join(SCRIPT_DIR, '../../media_resources');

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

async function loadConfig(configPath) {
  const fileConfig = await exists(configPath)
    ? JSON.parse(await readFile(configPath, 'utf8'))
    : {};

  const config = {
    app_id: process.env.FEISHU_APP_ID || fileConfig.app_id,
    app_secret: process.env.FEISHU_APP_SECRET || fileConfig.app_secret,
    app_token: process.env.FEISHU_APP_TOKEN || fileConfig.app_token,
    table_id: process.env.FEISHU_TABLE_ID || fileConfig.table_id,
    max_records: Number(process.env.FEISHU_MAX_RECORDS || fileConfig.max_records || 5000),
  };

  const missing = Object.entries(config)
    .filter(([key, value]) => key !== 'max_records' && !value)
    .map(([key]) => key);

  if (missing.length) {
    throw new Error(`Missing Feishu config: ${missing.join(', ')}`);
  }

  return config;
}

async function requestJson(url, options = {}, attempt = 1) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);

  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        ...(options.headers || {}),
      },
    });

    const text = await res.text();
    const body = text ? JSON.parse(text) : {};
    if (!res.ok || body.code !== 0) {
      throw new Error(`Feishu API error (${res.status}): ${JSON.stringify(body)}`);
    }

    return body;
  } catch (error) {
    if (attempt < 3) {
      await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
      return requestJson(url, options, attempt + 1);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function getTenantAccessToken(config) {
  const body = await requestJson(`${FEISHU_BASE}/auth/v3/tenant_access_token/internal`, {
    method: 'POST',
    body: JSON.stringify({
      app_id: config.app_id,
      app_secret: config.app_secret,
    }),
  });

  return body.tenant_access_token;
}

function normalizeFieldValue(value) {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (Array.isArray(value)) {
    return value.map(normalizeFieldValue).filter(Boolean).join(' ');
  }
  if (typeof value === 'object') {
    if (value.link) return String(value.link);
    if (value.text) return String(value.text);
    if (value.name) return String(value.name);
  }
  return String(value);
}

function getField(record, name) {
  return normalizeFieldValue(record?.fields?.[name]).trim();
}

function normalizeFieldsForWrite(fields) {
  return Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [key, normalizeFieldValue(value)]),
  );
}

async function listRecords({ token, config }) {
  const records = [];
  let pageToken = '';

  while (records.length < config.max_records) {
    const url = new URL(`${FEISHU_BASE}/bitable/v1/apps/${config.app_token}/tables/${config.table_id}/records`);
    url.searchParams.set('page_size', '500');
    if (pageToken) url.searchParams.set('page_token', pageToken);

    const body = await requestJson(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    });

    records.push(...(body.data?.items || []));
    if (!body.data?.has_more || !body.data?.page_token) break;
    pageToken = body.data.page_token;
  }

  return records.slice(0, config.max_records);
}

function indexRecords(records) {
  const bySampleId = new Map();

  for (const record of records) {
    const sampleId = getField(record, '样本ID');
    if (sampleId) {
      bySampleId.set(sampleId, record);
    }
  }

  return { bySampleId };
}

function parseMetric(value) {
  if (!value) return '';
  const normalized = value.trim().toLowerCase();
  const match = normalized.match(/([\d.]+)\s*([w万k千]?)/);
  if (!match) return '';

  const number = Number(match[1]);
  if (!Number.isFinite(number)) return '';

  const unit = match[2];
  if (unit === 'w' || unit === '万') return Math.round(number * 10000);
  if (unit === 'k' || unit === '千') return Math.round(number * 1000);
  return Math.round(number);
}

function parseMetrics(raw) {
  const dataLine = raw.match(/\*\*数据\*\*:\s*(.+)/);
  if (!dataLine) return {};

  const result = {};
  const metricMap = {
    点赞: '点赞数',
    评论: '评论数',
    收藏: '收藏数',
    转发: '转发数',
    播放: '播放量',
  };

  for (const part of dataLine[1].split('|')) {
    const trimmed = part.trim();
    for (const [label, fieldName] of Object.entries(metricMap)) {
      if (trimmed.startsWith(label)) {
        result[fieldName] = parseMetric(trimmed.slice(label.length));
      }
    }
  }

  return result;
}

function parseModel(raw) {
  const match = raw.match(/\*\*模型\*\*:\s*([^|\\n]+)/);
  return match?.[1]?.trim() || '';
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

function inferPlatform(filePath) {
  const base = path.basename(filePath);
  if (base.startsWith('小红书_')) return '小红书';
  return '抖音';
}

function getAccountName(filePath, root) {
  const relative = path.relative(root, filePath);
  return relative.split(path.sep)[0] || '';
}

function stableLocalVideoId(filePath, root) {
  const relative = path.relative(root, filePath);
  return `local-transcript-${createHash('sha1').update(relative).digest('hex').slice(0, 16)}`;
}

function makeSampleId(filePath, root) {
  const relative = path.relative(root, filePath);
  return `P1-${createHash('sha1').update(relative).digest('hex').slice(0, 12)}`;
}

function firstSentence(text) {
  return text
    .split(/[。！？!?\n]/)
    .map((item) => item.trim())
    .find(Boolean) || '';
}

async function parseTranscriptFile(filePath, root) {
  const raw = await readFile(filePath, 'utf8');
  const title = parseTitle(raw, filePath);
  const transcript = parseTranscript(raw);
  const metrics = parseMetrics(raw);
  const model = parseModel(raw);

  const fields = {
    样本ID: makeSampleId(filePath, root),
    平台: inferPlatform(filePath),
    账号名: getAccountName(filePath, root),
    视频链接: '',
    '视频标题/正文': title,
    抓取时间: '',
    转写文本: transcript,
    Hook文本: firstSentence(transcript),
    转写引擎: model,
    处理状态: '已转写',
    是否潜在重复: '否',
    备注: '由本地历史转写文件批量同步；后续幂等更新使用样本ID。',
    ...metrics,
  };

  return normalizeFieldsForWrite(fields);
}

async function createRecord({ token, config, fields }) {
  return requestJson(`${FEISHU_BASE}/bitable/v1/apps/${config.app_token}/tables/${config.table_id}/records`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ fields }),
  });
}

async function updateRecord({ token, config, recordId, fields }) {
  return requestJson(`${FEISHU_BASE}/bitable/v1/apps/${config.app_token}/tables/${config.table_id}/records/${recordId}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ fields }),
  });
}

function printHelp() {
  console.log(`
Usage:
  node sync-local-transcripts.mjs [--config feishu.config.json] [--root "/path/to/各博主资源"] [--manifest 本地转写同步清单.json] [--dry-run] [--limit 20]

Default root:
  ${DEFAULT_TRANSCRIPTS_ROOT}
`);
}

async function loadManifestFiles(manifestPath) {
  if (!manifestPath) return null;
  const manifest = JSON.parse(await readFile(path.resolve(manifestPath), 'utf8'));
  return new Set(
    (manifest.items || [])
      .filter((item) => item.should_sync)
      .map((item) => path.resolve(item.file)),
  );
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const config = await loadConfig(path.resolve(args.config || DEFAULT_CONFIG));
  const root = path.resolve(args.root || DEFAULT_TRANSCRIPTS_ROOT);
  const dryRun = Boolean(args['dry-run']);
  const limit = args.limit ? Number(args.limit) : Infinity;
  const manifestFiles = await loadManifestFiles(args.manifest);

  const files = [];
  for await (const filePath of glob('*/transcripts/*.md', { cwd: root })) {
    files.push(path.join(root, filePath));
  }
  files.sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));

  const manifestFilteredFiles = manifestFiles
    ? files.filter((file) => manifestFiles.has(path.resolve(file)))
    : files;
  const selectedFiles = manifestFilteredFiles.slice(0, Number.isFinite(limit) ? limit : manifestFilteredFiles.length);
  const token = await getTenantAccessToken(config);
  const records = await listRecords({ token, config });
  const index = indexRecords(records);

  let created = 0;
  let updated = 0;
  const failures = [];

  for (const [indexInBatch, filePath] of selectedFiles.entries()) {
    try {
      const fields = await parseTranscriptFile(filePath, root);
      const existing = index.bySampleId.get(fields['样本ID']);

      if (dryRun) {
        if (existing) updated += 1;
        else created += 1;
        continue;
      }

      if (existing) {
        await updateRecord({ token, config, recordId: existing.record_id, fields });
        updated += 1;
      } else {
        const result = await createRecord({ token, config, fields });
        const record = result.data?.record;
        if (record) {
          index.bySampleId.set(fields['样本ID'], record);
        }
        created += 1;
      }

      await new Promise((resolve) => setTimeout(resolve, 120));
    } catch (error) {
      failures.push({ file: filePath, error: error.message });
    }

    if (!dryRun && (indexInBatch + 1) % 25 === 0) {
      console.error(`progress ${indexInBatch + 1}/${selectedFiles.length}: created=${created}, updated=${updated}, failed=${failures.length}`);
    }
  }

  console.log(JSON.stringify({
    dry_run: dryRun,
    root,
    source_files: files.length,
    manifest_filtered_files: manifestFilteredFiles.length,
    processed_files: selectedFiles.length,
    existing_records_scanned: records.length,
    created,
    updated,
    failed: failures.length,
    failures: failures.slice(0, 20),
  }, null, 2));
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
