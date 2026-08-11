#!/usr/bin/env node

import { constants } from 'node:fs';
import { access, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { glob } from 'node:fs/promises';

const FEISHU_BASE = 'https://open.feishu.cn/open-apis';
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CONFIG = path.join(SCRIPT_DIR, 'feishu.config.json');
const DEFAULT_ROOT = process.env.RESOURCES_ROOT || path.join(SCRIPT_DIR, '../../media_resources');
const DEFAULT_REPORT = process.env.REPORT_PATH || path.join(SCRIPT_DIR, '../../reports/飞书旧内容隔离报告.json');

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

  return {
    app_id: process.env.FEISHU_APP_ID || fileConfig.app_id,
    app_secret: process.env.FEISHU_APP_SECRET || fileConfig.app_secret,
    app_token: process.env.FEISHU_APP_TOKEN || fileConfig.app_token,
    table_id: process.env.FEISHU_TABLE_ID || fileConfig.table_id,
    max_records: Number(process.env.FEISHU_MAX_RECORDS || fileConfig.max_records || 5000),
  };
}

async function requestJson(url, options = {}) {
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

function fieldText(record, name) {
  const value = record?.fields?.[name];
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map((item) => fieldText({ fields: { value: item } }, 'value')).join(' ');
  if (typeof value === 'object') return String(value.text || value.link || value.name || '');
  return String(value);
}

function makeSampleId(filePath, root) {
  const relative = path.relative(root, filePath);
  return `P1-${createHash('sha1').update(relative).digest('hex').slice(0, 12)}`;
}

async function activeTranscriptIndex(root) {
  const paths = new Set();
  const sampleIds = new Set();
  for await (const file of glob('*/transcripts/*.md', { cwd: root })) {
    const filePath = path.join(root, file);
    paths.add(filePath);
    sampleIds.add(makeSampleId(filePath, root));
  }
  return { paths, sampleIds };
}

async function updateRecord({ token, config, recordId, fields }) {
  return requestJson(`${FEISHU_BASE}/bitable/v1/apps/${config.app_token}/tables/${config.table_id}/records/${recordId}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ fields }),
  });
}

function shouldArchive(record, active) {
  const sampleId = fieldText(record, '样本ID').trim();
  const transcriptPath = fieldText(record, '本地转写路径').trim();
  const status = fieldText(record, '处理状态').trim();

  if (status === '已关闭') return false;
  if (sampleId) return !active.sampleIds.has(sampleId);
  if (transcriptPath) return !active.paths.has(transcriptPath);
  return true;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const config = await loadConfig(path.resolve(args.config || DEFAULT_CONFIG));
  const root = path.resolve(args.root || DEFAULT_ROOT);
  const reportPath = path.resolve(args.report || DEFAULT_REPORT);
  const dryRun = Boolean(args['dry-run']);

  const active = await activeTranscriptIndex(root);
  const token = await getTenantAccessToken(config);
  const records = await listRecords({ token, config });
  const candidates = records.filter((record) => shouldArchive(record, active));
  const updated = [];
  const failed = [];

  for (const record of candidates) {
    const fields = {
      处理状态: '已关闭',
      是否潜在重复: fieldText(record, '是否潜在重复') || '否',
      备注: [
        fieldText(record, '备注'),
        '筛选后未纳入当前主样本池：可能属于旧样例、潜在重复、弱咨询相关，或样本ID已不在活跃目录。',
      ].filter(Boolean).join('\n'),
    };

    try {
      if (!dryRun) {
        await updateRecord({ token, config, recordId: record.record_id, fields });
        await new Promise((resolve) => setTimeout(resolve, 120));
      }
      updated.push({
        record_id: record.record_id,
        account: fieldText(record, '账号名'),
        title: fieldText(record, '视频标题/正文'),
        sample_id: fieldText(record, '样本ID'),
      });
    } catch (error) {
      failed.push({ record_id: record.record_id, error: error.message });
    }
  }

  const report = {
    dry_run: dryRun,
    scanned_records: records.length,
    active_transcripts: active.paths.size,
    archive_candidates: candidates.length,
    updated_count: updated.length,
    failed_count: failed.length,
    updated,
    failed,
  };

  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({
    dry_run: dryRun,
    scanned_records: report.scanned_records,
    active_transcripts: report.active_transcripts,
    archive_candidates: report.archive_candidates,
    updated_count: report.updated_count,
    failed_count: report.failed_count,
    report: reportPath,
  }, null, 2));
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
