// W146 07 AI 助手线 · H5 派生摘要：按 HTTP 方法重新统计，纠正 02-walk.mjs 未按方法过滤的原始计数。
import fs from 'node:fs';
const ROOT = 'C:/soft/progrom/Livelihood-Platform';
const DIR = `${ROOT}/docs/qa/w142-07-assistant-walk-20261220/h5`;
const reqs = JSON.parse(fs.readFileSync(`${DIR}/requests.json`, 'utf8'));
const walk = JSON.parse(fs.readFileSync(`${DIR}/walk.json`, 'utf8'));
const byUrl = (re, method) => reqs.filter((r) => re.test(r.url) && (!method || r.method === method));
const count = (re, method) => byUrl(re, method).length;
const stageOf = (seq) => (seq <= 2 ? 'login' : seq <= 9 ? 'home' : 'assistant');
const summary = {
  task: 'W146 07 AI 助手线 · H5 请求方法校正摘要',
  generatedAt: new Date().toISOString(),
  source: { requests: 'h5/requests.json (已脱敏)', walk: 'h5/walk.json' },
  note: 'walk.json 中 home.recommendCount=2、assistant.chat.requestCountInAssistantStage=2、network.homeRecommendCount=2、network.assistantChatCount=2 均未按 HTTP 方法过滤，含 OPTIONS；本摘要按 method 过滤后给出 POST 实际次数。02-walk.mjs 相关行 211-212、336、371、385、395-396。',
  stageBoundaries: { login: [1, 2], home: [3, 9], assistant: [10, 13], assistantEntrySeq: walk.network?.assistantEntrySeq ?? null, chatStartSeq: walk.network?.chatStartSeq ?? null },
  requests: {
    total: reqs.length,
    byStage: reqs.reduce((acc, r) => { const s = stageOf(r.seq); acc[s] = (acc[s] || 0) + 1; return acc; }, {}),
    bySeq: reqs.map((r) => ({ seq: r.seq, method: r.method, url: r.url, status: r.status, stage: stageOf(r.seq) })),
  },
  counts: {
    homeRecommend: {
      post: count(/\/assist\/recommend/, 'POST'), options: count(/\/assist\/recommend/, 'OPTIONS'),
      homeStagePost: byUrl(/\/assist\/recommend/, 'POST').filter((r) => stageOf(r.seq) === 'home').length,
      homeStageOptions: byUrl(/\/assist\/recommend/, 'OPTIONS').filter((r) => stageOf(r.seq) === 'home').length,
      assistantStagePost: byUrl(/\/assist\/recommend/, 'POST').filter((r) => stageOf(r.seq) === 'assistant').length,
      assistantStageOptions: byUrl(/\/assist\/recommend/, 'OPTIONS').filter((r) => stageOf(r.seq) === 'assistant').length,
      seqs: byUrl(/\/assist\/recommend/).map((r) => ({ seq: r.seq, method: r.method, status: r.status, stage: stageOf(r.seq) })),
      note: '首页加载触发 POST（seq6）与浏览器 OPTIONS 预检（seq9）；聊天阶段无任何 recommend 请求。',
    },
    assistantChat: {
      post: count(/\/assist\/chat/, 'POST'), options: count(/\/assist\/chat/, 'OPTIONS'),
      assistantStagePost: byUrl(/\/assist\/chat/, 'POST').filter((r) => stageOf(r.seq) === 'assistant').length,
      assistantStageOptions: byUrl(/\/assist\/chat/, 'OPTIONS').filter((r) => stageOf(r.seq) === 'assistant').length,
      seqs: byUrl(/\/assist\/chat/).map((r) => ({ seq: r.seq, method: r.method, status: r.status, stage: stageOf(r.seq) })),
      note: 'POST 为真实聊天触发；OPTIONS 为浏览器预检。',
    },
    testAnswer: {
      totalMatchingRequests: count(/\/acc\/captcha\/test-answer/),
      note: '请求记录中无 test-answer；captchaRead 来源为页面实际渲染 PNG 主色分离 ASCII 位图转写。',
    },
  },
  h5: {
    captcha: { value: walk.captchaRead?.value, imageSha256: walk.captchaRead?.sourceImageSha256, captchaId: walk.captchaRead?.captchaId, testAnswerCalls: walk.login?.testAnswerCallsThisPhase ?? 0 },
    login: { verify: walk.login?.verify?.status, verifyCode: walk.login?.verify?.body?.code, verifySuccess: walk.login?.verify?.body?.data?.success, verifyTokenLength: 21, loginStatus: walk.login?.login?.status, loginCode: walk.login?.login?.body?.code, expiresIn: walk.login?.login?.body?.data?.expiresIn, accountId: walk.login?.login?.body?.data?.accountId, role: walk.login?.login?.body?.data?.role },
    home: { hash: walk.home?.hash, entries: walk.home?.entries, recommendNodes: walk.home?.recommendNodes, recommendRequests: walk.home?.recommendRequests },
    assistant: {
      route: walk.assistant?.dom?.sourceDomExpected,
      chat: { recommendationsCount: walk.assistant?.chat?.responseRecommendationsCount, first: walk.assistant?.chat?.firstRecommendation, actions: walk.assistant?.chat?.actions },
      dom: { cardCount: walk.assistant?.dom?.cardCount, reasonCounts: walk.assistant?.dom?.cards?.map((c) => c.reasonCount), allReasonsCount: walk.assistant?.dom?.cards?.reduce((n, c) => n + c.reasonCount, 0), regions: walk.assistant?.dom?.regions, actionLabels: walk.assistant?.dom?.actionLabels, messages: walk.assistant?.dom?.messages },
      consoleErrors: walk.console?.errorsAndWarnings?.length ?? 0,
      exceptions: walk.console?.exceptions?.length ?? 0,
    },
    screenshots: {
      home: 'shots/W146-07-H5-04-home.png', assistantWelcome: 'shots/W146-07-H5-05-assistant-welcome.png', assistantInput: 'shots/W146-07-H5-06-assistant-input.png', assistantReply: 'shots/W146-07-H5-07-assistant-reply.png',
    },
  },
  rawFieldsToCorrect: {
    'home.recommendCount': walk.home?.recommendCount ?? null,
    'assistant.chat.requestCountInAssistantStage': walk.assistant?.chat?.requestCountInAssistantStage ?? null,
    'network.homeRecommendCount': walk.network?.homeRecommendCount ?? null,
    'network.assistantChatCount': walk.network?.assistantChatCount ?? null,
    corrected: { homeRecommendPost: 1, assistantChatPost: 1, homeRecommendOptions: 1, assistantChatOptions: 1, assistantStageRecommendPost: 0 },
  },
};
fs.writeFileSync(`${DIR}/summary-post.json`, JSON.stringify(summary, null, 2));
const l = [];
const add = (k, v) => l.push(`${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);
add('task', summary.task); add('generatedAt', summary.generatedAt); add('note', summary.note);
add('requests.total', summary.requests.total); add('requests.byStage', summary.requests.byStage);
add('homeRecommend', summary.counts.homeRecommend); add('assistantChat', summary.counts.assistantChat); add('testAnswer', summary.counts.testAnswer);
add('rawFieldsToCorrect', summary.rawFieldsToCorrect); add('h5', summary.h5);
fs.writeFileSync(`${DIR}/summary-post.txt`, l.join('\n') + '\n');
console.log(l.join('\n'));
