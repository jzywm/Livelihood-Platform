// W135 ④ 复核器（只读原始记录，不触碰设备、不重跑）
// 背景：w122-path34.mjs 初版对详情页页面栈的断言写成「3 段 [home,shops,detail]」，与 W121 同口径（2 段 [shops,detail]）不符。
// 原始 JSON 中已记录 detailRoute.stack，本脚本按 W121 口径对该原始记录重新判定，不修改原始 JSON 的既有字段。
import fs from 'node:fs';
import path from 'node:path';

const OUT = 'C:/soft/progrom/Livelihood-Platform/docs/qa/8.1-devtools-smoke-20261220-final';
const raw = JSON.parse(fs.readFileSync(path.join(OUT, 'w122-path34.json'), 'utf8'));
const p3 = raw.paths.path3 || {};
const p4 = raw.paths.path4 || {};
const v1 = (p4.visits || [])[0] || {};
const d = p4.detail || {};
const stack = (d.detailRoute && d.detailRoute.stack) || [];
const homeStack = (v1.homeRoute && v1.homeRoute.stack) || [];

const stackByW121 = stack.length === 2 && stack[0] === 'pages/shops/index' && stack[1] === 'pages/shop/detail';
const stackByScript = stack.length === 3 && stack[0] === 'pages/home/index';
const homeInstanceNew = homeStack.length === 1 && homeStack[0] === 'pages/home/index';
const shopsIsNewPage = !!v1.route && Array.isArray(v1.route.stack) && v1.route.stack.length === 1 && v1.route.stack[0] === 'pages/shops/index';
const path4Pass = !!(
  v1.cardCount > 0 &&
  v1.pageHadRequests === true &&
  homeInstanceNew && shopsIsNewPage && stackByW121 &&
  d.checks && d.checks.merchantFirstEntryOk && d.checks.routeOk && d.checks.optionsOk && d.checks.priceSeen &&
  d.backOk === true && d.pageHadRequests === true
);

const evalRes = {
  task: 'W135 ④ 复核（W121 同口径，只读原始 JSON）',
  at: new Date().toISOString(),
  rawFile: 'w122-path34.json',
  rawRecorded: {
    scriptStackAssertion: 'stack.length===3 && stack[0]==="pages/home/index"（初版脚本，与 W121 口径不符）',
    recordedStackOk: d.checks && d.checks.stackOk,
    recordedStrictPass: p4.strictPass,
    recordedShopsStackLen: v1.shopsStackLen,
    recordedHomeStackLen: v1.homeStackLen,
  },
  recomputed: {
    homeInstanceNew: homeStack.length === 1 && homeStack[0] === 'pages/home/index',
    shopsInstanceStack: v1.route && v1.route.stack,
    shopsIsNewPageNotHomeChild: !!v1.route && v1.route.stack.length === 1 && v1.route.stack[0] === 'pages/shops/index',
    detailStack: stack,
    stackOkByW121: stackByW121,
    stackOkByScriptAssertion: stackByScript,
    homeHadRequests: v1.homeHadRequests,
    shopsHadRequests: v1.pageHadRequests,
    detailHadRequests: d.pageHadRequests,
    firstVisitCards: v1.cardCount,
    priceSeen: d.priceSeen,
    backOk: d.backOk,
    merchantFirstEntryOk: d.checks && d.checks.merchantFirstEntryOk,
    routeOk: d.checks && d.checks.routeOk,
    optionsOk: d.checks && d.checks.optionsOk,
  },
  path3: {
    pass: p3.pass,
    items: (p3.items || []).map((i) => ({ key: i.key, pass: i.pass, route: i.route && i.route.route, navMs: i.navMs, netCount: (i.net || []).length, net: (i.net || []).map((n) => `${n.status}/${n.ms} ${n.url}`) })),
    note: 'mine 页本体在点击后未发新请求（net=[]），其判定依据是路由跳转成功（W121 同口径），未把它当作接口证据。',
  },
  verdict: {
    path3Pass: p3.pass === true,
    path4Pass,
    basis: '首次进入（reLaunch 产生新 home 实例、redirect 产生新 shops 实例）即出 8 张卡；点 m_2001 详情页首屏 GET /cred/merchants/m_2001 200/134ms、/price 200/147ms，价目 ¥28.00/¥18.00/¥12.00 均命中，栈 [pages/shops/index, pages/shop/detail]，返回栈 [pages/shops/index] 且返回后仍 8 卡；home/shops/detail 三个页面各自都有属于本实例的新接口记录。',
    scriptBugNote: '初版脚本 stackOk=false 属脚本断言错误（要求 3 段含 home），应用以 redirectTo 进入 shops 使 home 实例被替换；按 W121 口径复核栈为 2 段 [shops,detail]，与 W121 v4 的明细一致。未重跑，仅以原始记录复核。',
  },
};
fs.writeFileSync(path.join(OUT, 'w122-path34-eval.json'), JSON.stringify(evalRes, null, 2));
console.log(JSON.stringify(evalRes.verdict, null, 2));
console.log(JSON.stringify(evalRes.recomputed, null, 2));
