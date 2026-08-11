#!/usr/bin/env node

import { readFile } from 'node:fs/promises';
import process from 'node:process';

const FEISHU_BASE = 'https://open.feishu.cn/open-apis';
const TOPIC_CATEGORY_FIELD = '选题库分类';
const TOPIC_PURPOSE_FIELD = '选题库目的';
const TOPIC_CATEGORY_VALUES = new Set([
  'A-婚恋干货',
  'B-创业幕后',
  'C-AI数据洞察',
  'D-个人价值观',
  '混合',
]);
const TOPIC_PURPOSE_VALUES = new Set([
  '🎯获客-C端用户',
  '🎯获客-红娘合作',
  '💪专业背书',
  '❤️情感共鸣',
  '🧲人才吸引',
  '🔄咨询引流',
]);
const PRELIM_LOW_FOLLOWER_FIELD = '低粉爆款候选';
const FINAL_LOW_FOLLOWER_FIELD = '是否低粉爆款';
const PRELIM_REASON_FIELD = '低粉爆款原因';
const ENGAGEMENT_SCORE_FIELD = '综合互动分';
const ENGAGEMENT_MEDIAN_FIELD = '近30条综合互动分中位数';
const RELATIVE_HIT_FIELD = '相对倍数命中';
const PRELIM_LOW_FOLLOWER_VALUES = new Set(['是', '否']);
const RELATIVE_HIT_VALUES = new Set(['是', '否']);
const PRELIM_REASON_VALUES = new Set([
  '小号高互动',
  '单篇显著超常',
  '粉丝体量小但评论密度高',
  '粉丝体量小但转发表现高',
  '粉丝体量小但收藏表现高',
]);
const FINAL_LOW_FOLLOWER_REQUIRED_STATES = new Set(['已结构化', '已入飞书']);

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

function requireEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing env var: ${name}`);
  }
  return value;
}

async function requestJson(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...(options.headers || {}),
    },
  });

  const text = await res.text();
  let body;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`Invalid JSON response (${res.status}): ${text.slice(0, 500)}`);
  }

  if (!res.ok || body.code !== 0) {
    throw new Error(`Feishu API error (${res.status}): ${JSON.stringify(body)}`);
  }

  return body;
}

async function getTenantAccessToken(appId, appSecret) {
  const body = await requestJson(`${FEISHU_BASE}/auth/v3/tenant_access_token/internal`, {
    method: 'POST',
    body: JSON.stringify({
      app_id: appId,
      app_secret: appSecret,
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

function normalizeTextLikeValue(value) {
  return normalizeFieldValue(value).trim();
}

function normalizeStringArray(value) {
  if (value == null) return [];
  if (Array.isArray(value)) {
    return value.map((item) => normalizeTextLikeValue(item)).filter(Boolean);
  }
  const text = normalizeTextLikeValue(value);
  return text ? [text] : [];
}

function getField(record, name) {
  return normalizeFieldValue(record?.fields?.[name]).trim();
}

function normalizeFieldsForWrite(fields) {
  return Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [key, normalizeFieldValue(value)]),
  );
}

async function listFields({ token, appToken, tableId }) {
  const items = [];
  let pageToken = '';

  while (true) {
    const url = new URL(`${FEISHU_BASE}/bitable/v1/apps/${appToken}/tables/${tableId}/fields`);
    url.searchParams.set('page_size', '500');
    if (pageToken) url.searchParams.set('page_token', pageToken);

    const body = await requestJson(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    items.push(...(body.data?.items || []));
    if (!body.data?.has_more || !body.data?.page_token) break;
    pageToken = body.data.page_token;
  }

  return items;
}

function buildFieldMetaMap(fields) {
  return new Map(fields.map((field) => [field.field_name, field]));
}

function uiTypeOf(fieldMeta) {
  return String(fieldMeta?.ui_type || '').toLowerCase();
}

function validateFieldEnums(fields) {
  const category = fields[TOPIC_CATEGORY_FIELD];
  if (category != null && category !== '') {
    const value = normalizeTextLikeValue(category);
    if (value && !TOPIC_CATEGORY_VALUES.has(value)) {
      throw new Error(`Invalid ${TOPIC_CATEGORY_FIELD}: ${value}`);
    }
  }

  const purposes = fields[TOPIC_PURPOSE_FIELD];
  if (purposes != null && purposes !== '') {
    const values = normalizeStringArray(purposes);
    const invalid = values.filter((value) => !TOPIC_PURPOSE_VALUES.has(value));
    if (invalid.length) {
      throw new Error(`Invalid ${TOPIC_PURPOSE_FIELD}: ${invalid.join(', ')}`);
    }
  }
}

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function parseFiniteNumber(value, name) {
  const text = normalizeTextLikeValue(value);
  if (!text) return null;
  const num = Number(text);
  if (!Number.isFinite(num)) {
    throw new Error(`${name} must be a finite number`);
  }
  return num;
}

function validateLowScoreFields(fields) {
  const followerCount = parseFiniteNumber(fields['博主粉丝量'], '博主粉丝量');
  const like = parseFiniteNumber(fields['点赞数'], '点赞数');
  const hasEngagementMetric = ['点赞数', '评论数', '收藏数', '转发数'].some((key) => hasOwn(fields, key));
  const engagementScorePresent = hasOwn(fields, ENGAGEMENT_SCORE_FIELD);
  const engagementMedianPresent = hasOwn(fields, ENGAGEMENT_MEDIAN_FIELD);

  if (hasEngagementMetric || engagementScorePresent) {
    if (!engagementScorePresent) {
      throw new Error(`Missing ${ENGAGEMENT_SCORE_FIELD}`);
    }
    const score = parseFiniteNumber(fields[ENGAGEMENT_SCORE_FIELD], ENGAGEMENT_SCORE_FIELD);
    if (score == null) {
      throw new Error(`${ENGAGEMENT_SCORE_FIELD} cannot be empty`);
    }
    if (score < 0) {
      throw new Error(`${ENGAGEMENT_SCORE_FIELD} cannot be negative`);
    }
  }

  const comment = parseFiniteNumber(fields['评论数'], '评论数');
  const favorite = parseFiniteNumber(fields['收藏数'], '收藏数');
  const repost = parseFiniteNumber(fields['转发数'], '转发数');
  const score = parseFiniteNumber(fields[ENGAGEMENT_SCORE_FIELD], ENGAGEMENT_SCORE_FIELD);
  const median = parseFiniteNumber(fields[ENGAGEMENT_MEDIAN_FIELD], ENGAGEMENT_MEDIAN_FIELD);
  if ([like, comment, favorite, repost, score].every((value) => value != null)) {
    const expected = like + 3 * comment + 2 * favorite + 4 * repost;
    if (score !== expected) {
      throw new Error(`${ENGAGEMENT_SCORE_FIELD} mismatch: expected ${expected}, got ${score}`);
    }
  }

  const relativeHit = normalizeTextLikeValue(fields[RELATIVE_HIT_FIELD]);
  if (engagementMedianPresent || relativeHit) {
    if (median == null) {
      throw new Error(`${ENGAGEMENT_MEDIAN_FIELD} cannot be empty`);
    }
    if (median < 0) {
      throw new Error(`${ENGAGEMENT_MEDIAN_FIELD} cannot be negative`);
    }
    if (!relativeHit) {
      throw new Error(`Missing ${RELATIVE_HIT_FIELD}`);
    }
    if (!RELATIVE_HIT_VALUES.has(relativeHit)) {
      throw new Error(`Invalid ${RELATIVE_HIT_FIELD}: ${relativeHit}`);
    }
    if (score == null) {
      throw new Error(`${ENGAGEMENT_SCORE_FIELD} is required when ${ENGAGEMENT_MEDIAN_FIELD} is provided`);
    }
    if (like == null) {
      throw new Error(`点赞数 is required when ${ENGAGEMENT_MEDIAN_FIELD} is provided`);
    }

    const shouldHitRelativeRule = score >= median * 2 && like > 200;
    if (relativeHit === '是' && !shouldHitRelativeRule) {
      throw new Error(`${RELATIVE_HIT_FIELD}=是 does not match median/like thresholds`);
    }
    if (relativeHit === '否' && shouldHitRelativeRule) {
      throw new Error(`${RELATIVE_HIT_FIELD}=否 does not match median/like thresholds`);
    }
  }

  const preliminary = normalizeTextLikeValue(fields[PRELIM_LOW_FOLLOWER_FIELD]);
  if (followerCount != null || hasEngagementMetric || engagementScorePresent || preliminary) {
    if (!preliminary) {
      throw new Error(`Missing ${PRELIM_LOW_FOLLOWER_FIELD}`);
    }
    if (!PRELIM_LOW_FOLLOWER_VALUES.has(preliminary)) {
      throw new Error(`Invalid ${PRELIM_LOW_FOLLOWER_FIELD}: ${preliminary}`);
    }
  }

  const reasons = normalizeStringArray(fields[PRELIM_REASON_FIELD]);
  const invalidReasons = reasons.filter((value) => !PRELIM_REASON_VALUES.has(value));
  if (invalidReasons.length) {
    throw new Error(`Invalid ${PRELIM_REASON_FIELD}: ${invalidReasons.join(', ')}`);
  }

  if (preliminary === '是' && reasons.length === 0) {
    throw new Error(`${PRELIM_REASON_FIELD} is required when ${PRELIM_LOW_FOLLOWER_FIELD}=是`);
  }
  if (preliminary === '否' && reasons.length > 0) {
    throw new Error(`${PRELIM_REASON_FIELD} must be empty when ${PRELIM_LOW_FOLLOWER_FIELD}=否`);
  }

  if (preliminary === '是') {
    if (followerCount == null) {
      throw new Error(`博主粉丝量 is required when ${PRELIM_LOW_FOLLOWER_FIELD}=是`);
    }
    if (followerCount >= 100000) {
      throw new Error(`${PRELIM_LOW_FOLLOWER_FIELD}=是 requires 博主粉丝量 < 100000`);
    }
    if (score == null) {
      throw new Error(`${ENGAGEMENT_SCORE_FIELD} is required when ${PRELIM_LOW_FOLLOWER_FIELD}=是`);
    }

    const meetsAbsoluteThreshold = (
      (followerCount < 10000 && score >= 5000) ||
      (followerCount < 50000 && score >= 15000) ||
      (followerCount < 100000 && score >= 30000)
    );
    const meetsRelativeThreshold = relativeHit === '是';

    if (!meetsAbsoluteThreshold && !meetsRelativeThreshold) {
      throw new Error(`${PRELIM_LOW_FOLLOWER_FIELD}=是 does not meet default follower/engagement thresholds`);
    }
  }

  const final = normalizeTextLikeValue(fields[FINAL_LOW_FOLLOWER_FIELD]);
  const status = normalizeTextLikeValue(fields['处理状态']);
  if (FINAL_LOW_FOLLOWER_REQUIRED_STATES.has(status) && !final) {
    throw new Error(`Missing ${FINAL_LOW_FOLLOWER_FIELD} when 处理状态=${status}`);
  }
  if (final && !PRELIM_LOW_FOLLOWER_VALUES.has(final)) {
    throw new Error(`Invalid ${FINAL_LOW_FOLLOWER_FIELD}: ${final}`);
  }
}

function coerceFieldByMeta(name, value, fieldMeta) {
  if (value == null) return '';

  const uiType = uiTypeOf(fieldMeta);
  if (name === TOPIC_CATEGORY_FIELD) {
    const normalized = normalizeTextLikeValue(value);
    if (!normalized) return '';
    if (uiType === 'singleselect' || uiType === 'select') return normalized;
    return normalized;
  }

  if (name === TOPIC_PURPOSE_FIELD) {
    const normalized = normalizeStringArray(value);
    if (!normalized.length) return uiType === 'multipleselect' ? [] : '';
    if (uiType === 'multipleselect') return normalized;
    if (uiType === 'singleselect' || uiType === 'select') return normalized[0];
    return normalized.join(' / ');
  }

  return normalizeFieldValue(value);
}

function prepareFieldsForWrite(rawFields, fieldMetaMap) {
  validateFieldEnums(rawFields);
  validateLowScoreFields(rawFields);
  return Object.fromEntries(
    Object.entries(rawFields).map(([key, value]) => [key, coerceFieldByMeta(key, value, fieldMetaMap.get(key))]),
  );
}

async function listRecords({ token, appToken, tableId, maxRecords }) {
  const records = [];
  let pageToken = '';

  while (records.length < maxRecords) {
    const url = new URL(`${FEISHU_BASE}/bitable/v1/apps/${appToken}/tables/${tableId}/records`);
    url.searchParams.set('page_size', '500');
    if (pageToken) url.searchParams.set('page_token', pageToken);

    const body = await requestJson(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    const items = body.data?.items || [];
    records.push(...items);

    if (!body.data?.has_more || !body.data?.page_token) break;
    pageToken = body.data.page_token;
  }

  return records.slice(0, maxRecords);
}

function findExistingRecord(records, fields) {
  const sampleId = normalizeFieldValue(fields['样本ID']).trim();
  const platform = normalizeFieldValue(fields['平台']).trim();
  const videoUrl = normalizeFieldValue(fields['视频链接']).trim();

  if (!sampleId && !videoUrl) {
    throw new Error('Input fields must include 样本ID or 视频链接');
  }

  if (sampleId) {
    const exact = records.find((record) => getField(record, '样本ID') === sampleId);
    if (exact) return exact;
  }

  if (videoUrl && platform) {
    const exact = records.find((record) => (
      getField(record, '平台') === platform &&
      getField(record, '视频链接') === videoUrl
    ));
    if (exact) return exact;
  }

  if (videoUrl) {
    return records.find((record) => getField(record, '视频链接') === videoUrl);
  }

  return null;
}

async function createRecord({ token, appToken, tableId, fields }) {
  return requestJson(`${FEISHU_BASE}/bitable/v1/apps/${appToken}/tables/${tableId}/records`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ fields }),
  });
}

async function updateRecord({ token, appToken, tableId, recordId, fields }) {
  return requestJson(`${FEISHU_BASE}/bitable/v1/apps/${appToken}/tables/${tableId}/records/${recordId}`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ fields }),
  });
}

async function readInput(filePath) {
  const raw = await readFile(filePath, 'utf8');
  const json = JSON.parse(raw);
  return json.fields || json;
}

function printHelp() {
  console.log(`
Usage:
  node p1-feishu-upsert.mjs --input sample.json [--dry-run]

Required env vars:
  FEISHU_APP_ID
  FEISHU_APP_SECRET
  FEISHU_APP_TOKEN
  FEISHU_TABLE_ID

Input JSON can be either:
  { "样本ID": "P1-abc123", "平台": "抖音", ... }
or:
  { "fields": { "样本ID": "P1-abc123", "平台": "抖音", ... } }
`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.input) {
    printHelp();
    process.exit(args.help ? 0 : 1);
  }

  const appId = requireEnv('FEISHU_APP_ID');
  const appSecret = requireEnv('FEISHU_APP_SECRET');
  const appToken = requireEnv('FEISHU_APP_TOKEN');
  const tableId = requireEnv('FEISHU_TABLE_ID');
  const maxRecords = Number(args['max-records'] || 5000);

  const token = await getTenantAccessToken(appId, appSecret);
  const fieldMetaMap = buildFieldMetaMap(await listFields({ token, appToken, tableId }));
  const fields = prepareFieldsForWrite(await readInput(args.input), fieldMetaMap);
  const records = await listRecords({ token, appToken, tableId, maxRecords });
  const existing = findExistingRecord(records, fields);

  if (args['dry-run']) {
    console.log(JSON.stringify({
      action: existing ? 'update' : 'create',
      record_id: existing?.record_id || null,
      matched_records_scanned: records.length,
      fields,
    }, null, 2));
    return;
  }

  if (existing) {
    const result = await updateRecord({
      token,
      appToken,
      tableId,
      recordId: existing.record_id,
      fields,
    });
    console.log(JSON.stringify({
      action: 'update',
      record_id: existing.record_id,
      result: result.data,
    }, null, 2));
    return;
  }

  const result = await createRecord({
    token,
    appToken,
    tableId,
    fields,
  });
  console.log(JSON.stringify({
    action: 'create',
    record_id: result.data?.record?.record_id || null,
    result: result.data,
  }, null, 2));
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
