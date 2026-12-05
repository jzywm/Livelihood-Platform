/**
 * JTL（JMeter CSV）解析与基础统计（G6 / tasks 4.3、4.5）。
 *
 * 只依赖 Node 标准库：JMeter 的 CSV 可能把 failureMessage 写成带引号且内含逗号/换行的字段，
 * 因此这里实现一个最小 RFC4180 解析器，而不是 split(',')。
 */
import { existsSync, readFileSync } from 'node:fs';

/** 解析 CSV 文本为二维数组（支持双引号、转义双引号、单元格内换行）。 */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      row.push(cell);
      cell = '';
    } else if (char === '\n') {
      row.push(cell.replace(/\r$/, ''));
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += char;
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell.replace(/\r$/, ''));
    rows.push(row);
  }
  return rows.filter((line) => line.length > 0 && line.some((value) => value !== ''));
}

const DEFAULT_COLUMNS = [
  'timeStamp', 'elapsed', 'label', 'responseCode', 'responseMessage', 'threadName',
  'dataType', 'success', 'failureMessage', 'bytes', 'sentBytes', 'grpThreads',
  'allThreads', 'URL', 'Latency', 'IdleTime', 'Connect',
];

/**
 * 读取 JTL，返回 { columns, samples }；samples 统一转成数字/布尔字段。
 * @param {string} file
 */
export function readJtl(file) {
  if (!existsSync(file)) {
    throw new Error(`JTL 不存在：${file}`);
  }
  const rows = parseCsv(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  if (rows.length === 0) {
    return { columns: DEFAULT_COLUMNS, samples: [] };
  }
  const first = rows[0];
  const hasHeader = first.includes('timeStamp') && first.includes('label');
  const columns = hasHeader ? first : DEFAULT_COLUMNS;
  const dataRows = hasHeader ? rows.slice(1) : rows;
  const samples = dataRows.map((cells) => {
    const record = {};
    columns.forEach((column, index) => {
      record[column] = cells[index] ?? '';
    });
    return {
      timeStamp: Number(record.timeStamp) || 0,
      elapsed: Number(record.elapsed) || 0,
      label: record.label ?? '',
      responseCode: record.responseCode ?? '',
      success: String(record.success).toLowerCase() === 'true',
      failureMessage: record.failureMessage ?? '',
      threadName: record.threadName ?? '',
    };
  });
  samples.sort((a, b) => a.timeStamp - b.timeStamp);
  return { columns, samples };
}

export function groupByPrefix(samples, prefix) {
  return samples.filter((sample) => sample.label.startsWith(prefix));
}

export function percentile(values, percent) {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((percent / 100) * sorted.length) - 1));
  return sorted[index];
}

export function formatNumber(value, digits = 2) {
  return Number(value).toFixed(digits);
}

/** 按固定秒宽分桶；返回 [{ start, end, samples }]（以第一条样本时间戳为 0 点）。 */
export function bucketize(samples, bucketSeconds) {
  if (samples.length === 0) {
    return [];
  }
  const origin = samples[0].timeStamp;
  const width = bucketSeconds * 1000;
  const buckets = new Map();
  for (const sample of samples) {
    const index = Math.floor((sample.timeStamp - origin) / width);
    if (!buckets.has(index)) {
      buckets.set(index, []);
    }
    buckets.get(index).push(sample);
  }
  const maxIndex = Math.max(...buckets.keys());
  const result = [];
  for (let index = 0; index <= maxIndex; index += 1) {
    result.push({
      start: origin + index * width,
      end: origin + (index + 1) * width,
      samples: buckets.get(index) ?? [],
    });
  }
  return result;
}