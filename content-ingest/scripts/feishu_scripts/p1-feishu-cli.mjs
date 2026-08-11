#!/usr/bin/env node

import { constants } from 'node:fs';
import { access, copyFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const FEISHU_BASE = 'https://open.feishu.cn/open-apis';
const execFileAsync = promisify(execFile);
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CONFIG = path.join(SCRIPT_DIR, 'feishu.config.json');
const EXAMPLE_CONFIG = path.join(SCRIPT_DIR, 'feishu.config.example.json');
const TOPIC_CATEGORY_FIELD = '选题库分类';
const TOPIC_PURPOSE_FIELD = '选题库目的';
const DEFAULT_DICTIONARY_NAME_FIELD = '名称';
const LINK_FIELD_TYPES = new Set([18, 21]);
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
const MATERIAL_INDEX_FIELD = '素材索引';
const SAMPLE_ID_FIELD = '样本ID';
const VIDEO_ID_FIELD = '视频ID';
const VIDEO_URL_FIELD = '视频链接';
const PLATFORM_FIELD = '平台';
const ACCOUNT_NAME_FIELD = '账号名';
const TITLE_FIELD = '视频标题';
const TITLE_FIELD_LEGACY = '视频标题/正文';
const SUMMARY_FIELD = '视频主要内容总结';
const HOOK_FIELD = 'Hook文本';
const VIDEO_DURATION_FIELD = '视频时长';
const LOCAL_VIDEO_PATH_FIELD = '本地视频路径';
const ENTER_TOPIC_POOL_FIELD = '是否进入选题池';
const ENTER_TOPIC_POOL_FIELD_LEGACY = '是否进入P2选题池';
const FEISHU_FIELDS = new Set([
  MATERIAL_INDEX_FIELD,
  PLATFORM_FIELD,
  ACCOUNT_NAME_FIELD,
  VIDEO_URL_FIELD,
  TITLE_FIELD,
  '点赞数',
  '评论数',
  '收藏数',
  '转发数',
  VIDEO_DURATION_FIELD,
  SUMMARY_FIELD,
  '转写文本',
  HOOK_FIELD,
  TOPIC_CATEGORY_FIELD,
  TOPIC_PURPOSE_FIELD,
  ENTER_TOPIC_POOL_FIELD,
]);
const SOP_TABLE_FIELDS = [
  { field_name: MATERIAL_INDEX_FIELD, type: 1 },
  { field_name: PLATFORM_FIELD, type: 1 },
  { field_name: ACCOUNT_NAME_FIELD, type: 1 },
  { field_name: VIDEO_URL_FIELD, type: 15 },
  { field_name: TITLE_FIELD, type: 1 },
  { field_name: '点赞数', type: 2, property: { formatter: '0' } },
  { field_name: '评论数', type: 2, property: { formatter: '0' } },
  { field_name: '收藏数', type: 2, property: { formatter: '0' } },
  { field_name: '转发数', type: 2, property: { formatter: '0' } },
  { field_name: VIDEO_DURATION_FIELD, type: 2, property: { formatter: '0.0' } },
  { field_name: SUMMARY_FIELD, type: 1 },
  { field_name: '转写文本', type: 1 },
  { field_name: HOOK_FIELD, type: 1 },
  { field_name: TOPIC_CATEGORY_FIELD, type: 18, property: { table_id: 'CATEGORY_TABLE_ID' } },
  { field_name: TOPIC_PURPOSE_FIELD, type: 18, property: { table_id: 'PURPOSE_TABLE_ID' } },
  { field_name: ENTER_TOPIC_POOL_FIELD, type: 1 },
];
const SOP_FIELD_NAMES = SOP_TABLE_FIELDS.map((field) => field.field_name);

function parseArgs(argv) {
  const positionals = [];
  const args = {};

  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i];
    if (!item.startsWith('--')) {
      positionals.push(item);
      continue;
    }

    const key = item.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) {
      args[key] = true;
    } else {
      args[key] = next;
      i += 1;
    }
  }

  return { command: positionals[0], args };
}

async function exists(filePath) {
  try {
    await access(filePath, constants.F_OK);
    return true;
  } catch {
    return false;
  }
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

async function loadConfig(configPath) {
  const fileConfig = await exists(configPath)
    ? JSON.parse(await readFile(configPath, 'utf8'))
    : {};

  const config = {
    app_id: process.env.FEISHU_APP_ID || fileConfig.app_id,
    app_secret: process.env.FEISHU_APP_SECRET || fileConfig.app_secret,
    app_token: process.env.FEISHU_APP_TOKEN || fileConfig.app_token,
    table_id: process.env.FEISHU_TABLE_ID || fileConfig.table_id,
    category_table_id: process.env.FEISHU_CATEGORY_TABLE_ID || fileConfig.category_table_id,
    purpose_table_id: process.env.FEISHU_PURPOSE_TABLE_ID || fileConfig.purpose_table_id,
    dictionary_name_field: process.env.FEISHU_DICTIONARY_NAME_FIELD || fileConfig.dictionary_name_field || DEFAULT_DICTIONARY_NAME_FIELD,
    ffprobe_path: process.env.FEISHU_FFPROBE_PATH || fileConfig.ffprobe_path || 'ffprobe',
    max_records: Number(process.env.FEISHU_MAX_RECORDS || fileConfig.max_records || 5000),
  };

  const missing = Object.entries(config)
    .filter(([key, value]) => !['max_records', 'category_table_id', 'purpose_table_id', 'dictionary_name_field', 'ffprobe_path'].includes(key) && !value)
    .map(([key]) => key);

  if (missing.length) {
    throw new Error(`Missing Feishu config: ${missing.join(', ')}. Run init or set env vars.`);
  }

  const placeholders = Object.entries(config)
    .filter(([key, value]) => key !== 'max_records' && String(value).includes('xxxxxxxx'))
    .map(([key]) => key);

  if (placeholders.length) {
    throw new Error(`Feishu config still contains placeholders: ${placeholders.join(', ')}`);
  }

  return config;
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

function shortHash(value) {
  return createHash('sha1').update(value).digest('hex').slice(0, 12);
}

function sanitizeIdPart(value) {
  return normalizeTextLikeValue(value)
    .replace(/^https?:\/\//i, '')
    .replace(/[｜|/\s]+/g, '-')
    .replace(/[^\p{L}\p{N}_-]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function compactWhitespace(value) {
  return normalizeTextLikeValue(value).replace(/\s+/g, ' ').trim();
}

function stripHashtags(value) {
  return compactWhitespace(value)
    .replace(/#[^\s#]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncateText(value, maxLength) {
  const text = compactWhitespace(value);
  if (text.length <= maxLength) return text;
  return text.slice(0, maxLength);
}

function normalizeDateForIndex(value) {
  const text = normalizeTextLikeValue(value);
  if (!text) return '';
  const match = text.match(/\d{4}[-/.]\d{1,2}[-/.]\d{1,2}/);
  if (match) return match[0].replace(/[/.]/g, '-');
  return text.slice(0, 10);
}

function deriveShortTitle(fields) {
  const candidates = [
    stripHashtags(fields[TITLE_FIELD] || fields[TITLE_FIELD_LEGACY]),
    stripHashtags(fields[HOOK_FIELD]),
    stripHashtags(fields[SUMMARY_FIELD]),
    stripHashtags(fields['转写文本']),
  ];
  const title = candidates.find((candidate) => candidate.length > 0);
  return title ? truncateText(title, 24) : '待补标题';
}

function deriveSampleId(fields) {
  const existing = normalizeTextLikeValue(fields[SAMPLE_ID_FIELD]);
  if (existing) return existing;

  const platform = sanitizeIdPart(fields[PLATFORM_FIELD]);
  const videoId = sanitizeIdPart(fields[VIDEO_ID_FIELD]);
  const videoUrl = normalizeTextLikeValue(fields[VIDEO_URL_FIELD]);

  if (platform && videoId) return `${platform}-${videoId}`;
  if (platform && videoUrl) return `${platform}-url-${shortHash(videoUrl)}`;
  if (videoUrl) return `url-${shortHash(videoUrl)}`;

  throw new Error(`Cannot derive ${SAMPLE_ID_FIELD}: missing ${PLATFORM_FIELD}/${VIDEO_ID_FIELD} and ${VIDEO_URL_FIELD}`);
}

function deriveMaterialIndex(fields) {
  const existing = normalizeTextLikeValue(fields[MATERIAL_INDEX_FIELD]);
  if (existing) return existing;

  const platform = compactWhitespace(fields[PLATFORM_FIELD]);
  const accountName = compactWhitespace(fields[ACCOUNT_NAME_FIELD]);
  const shortTitle = deriveShortTitle(fields);
  const parts = [platform, accountName, shortTitle].filter(Boolean);

  if (!parts.length) {
    throw new Error(`Cannot derive ${MATERIAL_INDEX_FIELD}: missing readable source fields`);
  }

  return parts.join('｜');
}

function normalizeTitle(fields) {
  if (fields[TITLE_FIELD]) return fields[TITLE_FIELD];
  if (fields[TITLE_FIELD_LEGACY]) return fields[TITLE_FIELD_LEGACY];
  return '';
}

function enrichDerivedFields(rawFields) {
  const fields = { ...rawFields };
  fields[MATERIAL_INDEX_FIELD] = deriveMaterialIndex(fields);
  if (!fields[TITLE_FIELD] && fields[TITLE_FIELD_LEGACY]) {
    fields[TITLE_FIELD] = fields[TITLE_FIELD_LEGACY];
  }
  if (!fields[ENTER_TOPIC_POOL_FIELD] && fields[ENTER_TOPIC_POOL_FIELD_LEGACY]) {
    fields[ENTER_TOPIC_POOL_FIELD] = fields[ENTER_TOPIC_POOL_FIELD_LEGACY];
  }
  return fields;
}

function pickFeishuFields(fields) {
  return Object.fromEntries(
    Object.entries(fields).filter(([key]) => FEISHU_FIELDS.has(key)),
  );
}

async function listFields({ token, config }) {
  const items = [];
  let pageToken = '';

  while (true) {
    const url = new URL(`${FEISHU_BASE}/bitable/v1/apps/${config.app_token}/tables/${config.table_id}/fields`);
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

async function listTables({ token, config }) {
  const body = await requestJson(`${FEISHU_BASE}/bitable/v1/apps/${config.app_token}/tables`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  return body.data?.items || [];
}

function resolveSopFieldSpecs(config) {
  return SOP_TABLE_FIELDS.map((field) => {
    if (field.field_name === TOPIC_CATEGORY_FIELD) {
      if (!config.category_table_id) {
        throw new Error(`Missing category_table_id for ${TOPIC_CATEGORY_FIELD} link field`);
      }
      return {
        ...field,
        property: { table_id: config.category_table_id },
      };
    }

    if (field.field_name === TOPIC_PURPOSE_FIELD) {
      if (!config.purpose_table_id) {
        throw new Error(`Missing purpose_table_id for ${TOPIC_PURPOSE_FIELD} link field`);
      }
      return {
        ...field,
        property: { table_id: config.purpose_table_id },
      };
    }

    return field;
  });
}

function linkTargetTableId(fieldMeta) {
  return normalizeTextLikeValue(fieldMeta?.property?.table_id);
}

function validateSopTableFields(fields, config) {
  const errors = [];
  const names = fields.map((field) => field.field_name);
  const nameSet = new Set(names);
  const fieldMetaMap = buildFieldMetaMap(fields);
  const expectedSet = new Set(SOP_FIELD_NAMES);
  const missing = SOP_FIELD_NAMES.filter((name) => !nameSet.has(name));
  const extra = names.filter((name) => !expectedSet.has(name));

  if (names[0] !== MATERIAL_INDEX_FIELD) {
    errors.push(`first field must be ${MATERIAL_INDEX_FIELD}, got ${names[0] || '(none)'}`);
  }
  if (missing.length) {
    errors.push(`missing fields: ${missing.join(', ')}`);
  }
  if (extra.length) {
    errors.push(`extra fields not allowed by P1 SOP: ${extra.join(', ')}`);
  }

  const categoryMeta = fieldMetaMap.get(TOPIC_CATEGORY_FIELD);
  const purposeMeta = fieldMetaMap.get(TOPIC_PURPOSE_FIELD);
  if (categoryMeta && !isLinkField(categoryMeta)) {
    errors.push(`${TOPIC_CATEGORY_FIELD} must be a link field`);
  }
  if (purposeMeta && !isLinkField(purposeMeta)) {
    errors.push(`${TOPIC_PURPOSE_FIELD} must be a link field`);
  }
  if (categoryMeta && config.category_table_id && linkTargetTableId(categoryMeta) !== config.category_table_id) {
    errors.push(`${TOPIC_CATEGORY_FIELD} must link to ${config.category_table_id}, got ${linkTargetTableId(categoryMeta) || '(empty)'}`);
  }
  if (purposeMeta && config.purpose_table_id && linkTargetTableId(purposeMeta) !== config.purpose_table_id) {
    errors.push(`${TOPIC_PURPOSE_FIELD} must link to ${config.purpose_table_id}, got ${linkTargetTableId(purposeMeta) || '(empty)'}`);
  }

  return {
    ok: errors.length === 0,
    errors,
    fields: names,
  };
}

function buildFieldMetaMap(fields) {
  return new Map(fields.map((field) => [field.field_name, field]));
}

function uiTypeOf(fieldMeta) {
  return String(fieldMeta?.ui_type || '').toLowerCase();
}

function isLinkField(fieldMeta) {
  const uiType = uiTypeOf(fieldMeta);
  return uiType.includes('link') || LINK_FIELD_TYPES.has(Number(fieldMeta?.type));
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

async function listAllRecords({ token, appToken, tableId, maxRecords = 5000 }) {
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

function buildDictionaryIndex(records, nameField) {
  const index = new Map();
  for (const record of records) {
    const name = getField(record, nameField);
    if (name) index.set(name, record.record_id);
  }
  return index;
}

async function resolveDictionaryRecordIds({ token, appToken, tableId, nameField, values, fieldName }) {
  if (!tableId) {
    throw new Error(`${fieldName} is a link field; missing dictionary table id`);
  }

  const records = await listAllRecords({ token, appToken, tableId });
  const index = buildDictionaryIndex(records, nameField);
  const missing = values.filter((value) => !index.has(value));
  if (missing.length) {
    throw new Error(`${fieldName} dictionary records not found by ${nameField}: ${missing.join(', ')}`);
  }

  return values.map((value) => index.get(value));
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

function parsePositiveDuration(value) {
  const text = normalizeTextLikeValue(value);
  if (!text) return null;
  const num = Number(text);
  if (!Number.isFinite(num) || num <= 0) return null;
  return num;
}


function findLocalVideoPath(fields) {
  const candidates = [
    fields[LOCAL_VIDEO_PATH_FIELD],
    fields['视频文件路径'],
    fields['视频路径'],
    fields.video_path,
    fields.local_video_path,
  ];
  return candidates.map((candidate) => normalizeTextLikeValue(candidate)).find(Boolean) || '';
}

function uniqueValues(values) {
  return [...new Set(values.filter(Boolean))];
}

function ffprobeCandidates(ffprobePath) {
  return uniqueValues([
    ffprobePath,
    process.env.HOME ? path.join(process.env.HOME, 'miniconda3/bin/ffprobe') : '',
    '/opt/homebrew/bin/ffprobe',
    '/usr/local/bin/ffprobe',
    'ffprobe',
  ]);
}

async function extractVideoDurationSeconds(videoPath, ffprobePath) {
  const errors = [];
  for (const candidate of ffprobeCandidates(ffprobePath)) {
    try {
      const { stdout } = await execFileAsync(candidate, [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        videoPath,
      ], { timeout: 30000 });
      const duration = Number(String(stdout).trim());
      if (!Number.isFinite(duration) || duration <= 0) {
        throw new Error(`invalid duration output: ${String(stdout).trim()}`);
      }
      return Number(duration.toFixed(3));
    } catch (error) {
      errors.push(`${candidate}: ${error.message}`);
    }
  }
  throw new Error(errors.join(' | '));
}

function secondsToMinutes(seconds) {
  return Number((seconds / 60).toFixed(1));
}

async function ensureVideoDuration(fields, context) {
  const duration = parsePositiveDuration(fields[VIDEO_DURATION_FIELD]);
  if (duration != null) {
    // If value looks like seconds (> 10), convert to minutes; otherwise assume already minutes
    const minutes = duration > 10 ? secondsToMinutes(duration) : Number(duration.toFixed(1));
    return { ...fields, [VIDEO_DURATION_FIELD]: minutes };
  }

  const rawVideoPath = findLocalVideoPath(fields);
  if (!rawVideoPath) return fields;

  const videoPath = path.isAbsolute(rawVideoPath)
    ? rawVideoPath
    : path.resolve(context.inputBaseDir || process.cwd(), rawVideoPath);
  if (!(await exists(videoPath))) return fields;

  try {
    const extractedSeconds = await extractVideoDurationSeconds(videoPath, context.ffprobePath || 'ffprobe');
    return {
      ...fields,
      [VIDEO_DURATION_FIELD]: secondsToMinutes(extractedSeconds),
    };
  } catch {
    return fields;
  }
}

async function coerceFieldByMeta(name, value, fieldMeta, dictionaryContext) {
  if (value == null) return '';

  const uiType = uiTypeOf(fieldMeta);
  if (name === TOPIC_CATEGORY_FIELD) {
    const normalized = normalizeTextLikeValue(value);
    if (!normalized) return isLinkField(fieldMeta) ? [] : '';
    if (isLinkField(fieldMeta)) {
      return resolveDictionaryRecordIds({
        token: dictionaryContext.token,
        appToken: dictionaryContext.appToken,
        tableId: dictionaryContext.categoryTableId,
        nameField: dictionaryContext.dictionaryNameField,
        values: [normalized],
        fieldName: name,
      });
    }
    if (uiType === 'singleselect' || uiType === 'select') return normalized;
    return normalized;
  }

  if (name === TOPIC_PURPOSE_FIELD) {
    const normalized = normalizeStringArray(value);
    if (!normalized.length) return (isLinkField(fieldMeta) || uiType === 'multipleselect') ? [] : '';
    if (isLinkField(fieldMeta)) {
      return resolveDictionaryRecordIds({
        token: dictionaryContext.token,
        appToken: dictionaryContext.appToken,
        tableId: dictionaryContext.purposeTableId,
        nameField: dictionaryContext.dictionaryNameField,
        values: normalized,
        fieldName: name,
      });
    }
    if (uiType === 'multipleselect') return normalized;
    if (uiType === 'singleselect' || uiType === 'select') return normalized[0];
    return normalized.join(' / ');
  }

  return normalizeFieldValue(value);
}

async function prepareFieldsForWrite(rawFields, fieldMetaMap, dictionaryContext) {
  const enrichedFields = await ensureVideoDuration(enrichDerivedFields(rawFields), dictionaryContext);
  validateFieldEnums(enrichedFields);
  const feishuFields = pickFeishuFields(enrichedFields);
  const entries = [];
  for (const [key, value] of Object.entries(feishuFields)) {
    entries.push([key, await coerceFieldByMeta(key, value, fieldMetaMap.get(key), dictionaryContext)]);
  }
  return Object.fromEntries(entries);
}

async function listRecords({ token, config }) {
  return listAllRecords({
    token,
    appToken: config.app_token,
    tableId: config.table_id,
    maxRecords: config.max_records,
  });
}

function findExistingRecord(records, fields) {
  const platform = normalizeFieldValue(fields[PLATFORM_FIELD]).trim();
  const videoUrl = normalizeFieldValue(fields[VIDEO_URL_FIELD]).trim();

  if (!videoUrl) {
    throw new Error(`Input fields must include ${VIDEO_URL_FIELD}`);
  }

  if (platform && videoUrl) {
    const exact = records.find((record) => (
      getField(record, PLATFORM_FIELD) === platform &&
      getField(record, VIDEO_URL_FIELD) === videoUrl
    ));
    if (exact) return exact;
  }

  return records.find((record) => getField(record, VIDEO_URL_FIELD) === videoUrl) || null;
}

async function readInput(filePath) {
  const json = JSON.parse(await readFile(filePath, 'utf8'));
  return json.fields || json;
}

async function createRecord({ token, config, fields }) {
  return requestJson(`${FEISHU_BASE}/bitable/v1/apps/${config.app_token}/tables/${config.table_id}/records`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ fields }),
  });
}

async function updateRecord({ token, config, recordId, fields }) {
  return requestJson(`${FEISHU_BASE}/bitable/v1/apps/${config.app_token}/tables/${config.table_id}/records/${recordId}`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ fields }),
  });
}

function printHelp() {
  console.log(`
Usage:
  node scripts/feishu_scripts/p1-feishu-cli.mjs init [--config feishu.config.json]
  node scripts/feishu_scripts/p1-feishu-cli.mjs check [--config feishu.config.json]
  node scripts/feishu_scripts/p1-feishu-cli.mjs schema-check [--config feishu.config.json]
  node scripts/feishu_scripts/p1-feishu-cli.mjs create-sop-table [--name 原始素材-P1结构化-SOP] [--config feishu.config.json]
  node scripts/feishu_scripts/p1-feishu-cli.mjs upsert --input sample.json [--config feishu.config.json] [--dry-run]

Config resolution:
  1. Environment variables override config file.
  2. Default config path is ./feishu.config.json.

Required config keys:
  app_id, app_secret, app_token, table_id
  category_table_id when 选题库分类 is a link field
  purpose_table_id when 选题库目的 is a link field

Equivalent env vars:
  FEISHU_APP_ID, FEISHU_APP_SECRET, FEISHU_APP_TOKEN, FEISHU_TABLE_ID
  FEISHU_CATEGORY_TABLE_ID, FEISHU_PURPOSE_TABLE_ID, FEISHU_DICTIONARY_NAME_FIELD
  FEISHU_FFPROBE_PATH

Derived fields on upsert:
  素材索引: 平台｜账号名｜内容短标题
  视频时长: converted to minutes (extracted from 本地视频路径 with ffprobe when missing)
  Feishu only receives 16 fields; all other fields stay in local JSON

Safety checks:
  schema-check and upsert require the target table to match the P1 SOP:
  first field 素材索引, exactly 16 Feishu fields, category/purpose as dictionary links
`);
}

async function runInit(configPath) {
  if (await exists(configPath)) {
    console.log(`Config already exists: ${configPath}`);
    return;
  }

  await copyFile(EXAMPLE_CONFIG, configPath, constants.COPYFILE_EXCL);
  console.log(`Created config template: ${configPath}`);
  console.log('Fill in app_id, app_secret, app_token, and table_id before running check.');
}

async function runCheck(configPath) {
  const config = await loadConfig(configPath);
  const token = await getTenantAccessToken(config);
  const records = await listRecords({ token, config });
  const fields = await listFields({ token, config });
  console.log(JSON.stringify({
    ok: true,
    app_token: config.app_token,
    table_id: config.table_id,
    scanned_fields: fields.length,
    scanned_records: records.length,
  }, null, 2));
}

async function runSchemaCheck(configPath) {
  const config = await loadConfig(configPath);
  const token = await getTenantAccessToken(config);
  const fields = await listFields({ token, config });
  const result = validateSopTableFields(fields, config);
  console.log(JSON.stringify({
    ok: result.ok,
    app_token: config.app_token,
    table_id: config.table_id,
    errors: result.errors,
    fields: result.fields,
  }, null, 2));
  if (!result.ok) {
    process.exitCode = 1;
  }
}

async function runCreateSopTable(configPath, tableName) {
  const config = await loadConfig(configPath);
  const token = await getTenantAccessToken(config);
  const name = tableName || '原始素材-P1结构化-SOP';
  const existing = (await listTables({ token, config })).find((table) => table.name === name);
  if (existing) {
    console.log(JSON.stringify({
      action: 'exists',
      app_token: config.app_token,
      table_id: existing.table_id,
      name: existing.name,
    }, null, 2));
    return;
  }

  const body = {
    table: {
      name,
      default_view_name: '默认视图',
      fields: resolveSopFieldSpecs(config),
    },
  };
  const result = await requestJson(`${FEISHU_BASE}/bitable/v1/apps/${config.app_token}/tables`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  console.log(JSON.stringify({
    action: 'create',
    app_token: config.app_token,
    table_id: result.data?.table_id || result.data?.table?.table_id || null,
    name,
    result: result.data,
  }, null, 2));
}

async function runUpsert(configPath, inputPath, dryRun) {
  if (!inputPath) {
    throw new Error('Missing --input');
  }

  const config = await loadConfig(configPath);
  const token = await getTenantAccessToken(config);
  const fieldsMeta = await listFields({ token, config });
  const schema = validateSopTableFields(fieldsMeta, config);
  if (!schema.ok) {
    throw new Error(`Target table does not match P1 SOP: ${schema.errors.join(' | ')}`);
  }
  const fieldMetaMap = buildFieldMetaMap(fieldsMeta);
  const fields = await prepareFieldsForWrite(await readInput(inputPath), fieldMetaMap, {
    token,
    appToken: config.app_token,
    categoryTableId: config.category_table_id,
    purposeTableId: config.purpose_table_id,
    dictionaryNameField: config.dictionary_name_field,
    ffprobePath: config.ffprobe_path,
    inputBaseDir: path.dirname(path.resolve(inputPath)),
  });
  const records = await listRecords({ token, config });
  const existing = findExistingRecord(records, fields);

  if (dryRun) {
    console.log(JSON.stringify({
      action: existing ? 'update' : 'create',
      record_id: existing?.record_id || null,
      scanned_records: records.length,
      fields,
    }, null, 2));
    return;
  }

  if (existing) {
    const result = await updateRecord({ token, config, recordId: existing.record_id, fields });
    console.log(JSON.stringify({
      action: 'update',
      record_id: existing.record_id,
      result: result.data,
    }, null, 2));
    return;
  }

  const result = await createRecord({ token, config, fields });
  console.log(JSON.stringify({
    action: 'create',
    record_id: result.data?.record?.record_id || null,
    result: result.data,
  }, null, 2));
}

async function main() {
  const { command, args } = parseArgs(process.argv.slice(2));
  const configPath = path.resolve(args.config || DEFAULT_CONFIG);

  if (!command || args.help) {
    printHelp();
    return;
  }

  if (command === 'init') {
    await runInit(configPath);
    return;
  }

  if (command === 'check') {
    await runCheck(configPath);
    return;
  }

  if (command === 'schema-check') {
    await runSchemaCheck(configPath);
    return;
  }

  if (command === 'create-sop-table') {
    await runCreateSopTable(configPath, args.name);
    return;
  }

  if (command === 'upsert') {
    await runUpsert(configPath, args.input, Boolean(args['dry-run']));
    return;
  }

  throw new Error(`Unknown command: ${command}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
