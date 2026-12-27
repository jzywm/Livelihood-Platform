const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cp = require('child_process');

const EVIDENCE_DIR = path.resolve(__dirname, '..');
const ROOT = path.resolve(__dirname, '../../../..');
const sha = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex');
const out = [];
const print = (...parts) => out.push(...parts);

print('W152 final-check', new Date().toISOString());

const dist = {
  'pages/assistant/index.js': {
    size: 3917,
    sha: 'c383983eca2aba04d15456a3a8f1334d9bb16d9a5045e5885e16071bce115948',
  },
  'pages/assistant/index.wxml': {
    size: 3655,
    sha: '4e05dae6f7261dfc064faee6761f112deab7c568797541db5719e60b811098cb',
  },
  'app.js': {
    size: 583,
    sha: '0a04826c2f98f84a60ed9102bf36748fd48c29852011965324e31556e74e58e3',
  },
};
for (const [file, expected] of Object.entries(dist)) {
  const filePath = path.resolve(ROOT, 'apps/miniprogram/dist/build/mp-weixin', file);
  const buffer = fs.readFileSync(filePath);
  const stat = fs.statSync(filePath);
  print(
    `dist ${file} size=${buffer.length} sha=${sha(buffer)} mtime=${stat.mtime.toISOString()} match=${
      buffer.length === expected.size && sha(buffer) === expected.sha
    }`,
  );
}

const h5Path = path.resolve(ROOT, '成果/06-启动包/h5/index.html');
const h5Buffer = fs.readFileSync(h5Path);
print(
  `h5 file size=${h5Buffer.length} sha=${sha(h5Buffer)} mtime=${fs
    .statSync(h5Path)
    .mtime.toISOString()}`,
);

const capture = JSON.parse(fs.readFileSync(path.join(EVIDENCE_DIR, 'mp/01-capture.json'), 'utf8'));
print(
  `01 requests=${capture.requests.length} captchaGet200=${capture.captcha.allCaptchaGet200.length} testAnswerCalls=${capture.testAnswerCalls} consoleErrors=${capture.consoleErrors.length} screenshots=${capture.screenshots.length}`,
);

const walk = JSON.parse(fs.readFileSync(path.join(EVIDENCE_DIR, 'mp/02-walk.json'), 'utf8'));
const walkText = fs.readFileSync(path.join(EVIDENCE_DIR, 'mp/02-walk.txt'), 'utf8');
const resultLine = walkText.split(/\r?\n/).find((line) => line.startsWith('result:')) || 'result: (missing)';
print(
  `02 ${resultLine} failure=${walk.failure} testAnswerCalls=${walk.testAnswerCalls} chatPhaseRecommendPost=${walk.assistant.chatPhaseRecommendPost} chatPhaseRecommendOptions=${walk.assistant.chatPhaseRecommendOptions} consoleErrors=${walk.consoleErrorsCount} logRecords=${walk.logRecordCount} screenshots=${walk.screenshots.length}`,
);
print(
  `02 screenshots allHumanFlagFalse=${walk.screenshots.every(
    (shot) => shot.inspectedByHuman === false && shot.note === '未经人工目视核对',
  )}`,
);

const chat = JSON.parse(fs.readFileSync(path.join(EVIDENCE_DIR, 'mp/02-chat.redacted.json'), 'utf8'));
const recommendations = chat.resBody.data.recommendations;
print(
  `chat recommendations=${recommendations.length} first=${recommendations[0].itemId}/${
    recommendations[0].name
  }/price=${recommendations[0].price} reasons=${recommendations[0].reasons.length} reasonTraceIds=${
    recommendations[0].reasonTraceIds.length
  } topActions=${chat.resBody.data.actions.length}`,
);
print(
  `all recs map=${recommendations
    .map((item) => `${item.itemId}:reasons=${item.reasons.length}:trace=${item.reasonTraceIds.length}`)
    .join('|')}`,
);

const dom = JSON.parse(fs.readFileSync(path.join(EVIDENCE_DIR, 'mp/02-dom.json'), 'utf8'));
print(
  `dom regions=${JSON.stringify(dom.assistant.recommendRegions)} cards=${
    dom.assistant.cardCount
  } reasonCounts=${JSON.stringify(dom.assistant.reasonCounts)} allReasons=${dom.assistant.allReasonsCount}`,
);

const all = JSON.parse(fs.readFileSync(path.join(EVIDENCE_DIR, 'mp/02-all-requests.redacted.json'), 'utf8'));
print(
  `02 all records=${all.length} OPTIONS=${
    all.filter((record) => record.method === 'OPTIONS').length
  } test-answer=${all.filter((record) => /test-answer/.test(record.url)).length}`,
);
print(
  `02 recommend=${all
    .filter((record) => /assist\/recommend/.test(record.url))
    .map((record) => `${record.method}:${record.status}:${record.phase}`)
    .join(',')}`,
);
print(
  `02 chat=${all
    .filter((record) => /assist\/chat/.test(record.url))
    .map((record) => `${record.method}:${record.status}:${record.phase}`)
    .join(',')}`,
);

const before = JSON.parse(fs.readFileSync(path.join(EVIDENCE_DIR, 'env/env-before.json'), 'utf8'));
const after = JSON.parse(
  fs.readFileSync(path.join(EVIDENCE_DIR, 'env/env-after-devtools.json'), 'utf8'),
);
const backendSignature = (snapshot) =>
  JSON.stringify(
    snapshot.backend.map((service) => ({
      svc: service.svc,
      pid: service.pid,
      startTime: service.startTime,
      listening: service.listening,
      listenerPids: service.listenerPids,
    })),
  );
print(
  `env backend_same=${backendSignature(before) === backendSignature(after)} h5_same=${
    JSON.stringify(before.h5) === JSON.stringify(after.h5)
  } h5Pid_same=${JSON.stringify(before.h5Pid1436) === JSON.stringify(after.h5Pid1436)}`,
);
print(
  `env devtools_before=${before.devtoolsProcesses.count} after=${
    after.devtoolsProcesses.count
  } port9420_before=${before.port9420.length} port18888_before=${
    before.port18888.length
  } port9420_after=${after.port9420.length} port18888_after=${
    after.port18888.length
  } port5415_before=${JSON.stringify(
    before.listeners.filter((listener) => listener.port === 5415),
  )} port5415_after=${JSON.stringify(
    after.listeners.filter((listener) => listener.port === 5415),
  )}`,
);
print(
  `repo head=${after.repo.head} porcelainLines=${after.repo.porcelainLines} before=${
    before.repo.porcelainLines
  }`,
);

const head = cp.execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
const statusLines = cp
  .execFileSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' })
  .split(/\r?\n/)
  .filter(Boolean).length;
print(`git now head=${head} porcelainLines=${statusLines}`);

const taskLine = fs
  .readFileSync(
    path.resolve(ROOT, 'openspec/changes/add-handover-package-and-perf-dashboard/tasks.md'),
    'utf8',
  )
  .split(/\r?\n/)
  .find((line) => /^- \[[ x]\] 4\.2 /.test(line));
print(`tasks 4.2=${taskLine}`);

let tokenHits = 0;
let scannedFiles = 0;
function walkTextFiles(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      walkTextFiles(entryPath);
    } else if (/\.(json|txt|log|md)$/.test(entry.name)) {
      scannedFiles += 1;
      const text = fs.readFileSync(entryPath, 'utf8');
      for (const pattern of [
        /ct_[A-Za-z0-9]{6,}/g,
        /eyJ[A-Za-z0-9_-]{8,}/g,
        /Bearer (?!\[REDACTED\])[A-Za-z0-9._~+/-]{10,}/g,
      ]) {
        const matches = text.match(pattern);
        if (matches) {
          tokenHits += matches.length;
        }
      }
    }
  }
}
walkTextFiles(EVIDENCE_DIR);
print(`scanned text/log/json/md files=${scannedFiles} tokenPatternHits=${tokenHits}`);

process.stdout.write(`${out.join('\n')}\n`);
