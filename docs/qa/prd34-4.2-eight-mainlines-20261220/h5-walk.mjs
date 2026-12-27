import fs from 'node:fs'
import path from 'node:path'
import { connectPage } from './cdp.mjs'

const root = 'docs/qa/prd34-4.2-eight-mainlines-20261220'
const shotDir = '成果/03-测试截图'
fs.mkdirSync(shotDir, { recursive: true })
const c = await connectPage()
await c.send('Network.enable')
await c.send('Page.enable')
await c.send('Runtime.enable')
await c.send('DOM.enable')
await c.send('Page.setInterceptFileChooserDialog', { enabled: true }).catch(() => {})

const requests = new Map()
const groups = {}
let group = '00-boot'
const logs = []
const setGroup = (g) => { if (!groups[g]) groups[g] = []; group = g }
const redactHeaders = (h = {}) => Object.fromEntries(Object.entries(h).map(([k, v]) => {
  if (/^(authorization|cookie|set-cookie)$/i.test(k)) return [k, '[REDACTED]']
  return [k, v]
}))
const redactText = (s) => typeof s !== 'string' ? s : s
  .replace(/("(?:accessToken|refreshToken|access_token|refresh_token|token)"\s*:\s*")[^"]*(")/g, '$1[REDACTED]$2')
  .replace(/Bearer\s+[A-Za-z0-9._~+\/=-]{10,}/g, 'Bearer [REDACTED]')

const pendingBodies = []
c.on((msg) => {
  const p = msg.params
  if (msg.method === 'Network.requestWillBeSent') {
    const r = p.request
    if (!/\/api\/v1\//.test(r.url)) return
    const rec = { group, requestId: p.requestId, url: r.url, method: r.method, headers: redactHeaders(r.headers), postData: redactText(r.postData ?? null), startedAt: new Date().toISOString() }
    requests.set(p.requestId, rec)
  } else if (msg.method === 'Network.responseReceived') {
    const rec = requests.get(p.requestId)
    if (rec) { rec.status = p.response.status; rec.mimeType = p.response.mimeType; rec.finished = false }
  } else if (msg.method === 'Network.loadingFinished') {
    const rec = requests.get(p.requestId)
    if (rec && rec.finished !== true) {
      rec.finished = true
      const job = c.send('Network.getResponseBody', { requestId: p.requestId }).then((b) => {
        rec.responseBody = redactText(b.body)
        rec.responseBodyBase64 = b.base64Encoded
      }).catch((e) => { rec.responseBodyError = String(e) })
      pendingBodies.push(job)
    }
  } else if (msg.method === 'Network.loadingFailed') {
    const rec = requests.get(p.requestId)
    if (rec) { rec.failed = p.errorText; rec.finished = true }
  } else if (msg.method === 'Runtime.consoleAPICalled') {
    logs.push({ at: new Date().toISOString(), type: p.type, text: p.args?.map(a => a.value ?? a.description).join(' ') })
  } else if (msg.method === 'Page.fileChooserOpened') {
    lastChooser = p
  }
})
let lastChooser = null
const on = (msg) => {} // noop

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const flush = async () => { await Promise.allSettled(pendingBodies); pendingBodies.length = 0 }
const shot = async (name) => {
  const file = path.join(shotDir, `PRD34-4.2-${name}-H5.png`)
  await c.screenshot(file)
  return file
}
const textOf = (sel) => c.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});return e?e.innerText:null})()`)
const exists = (sel) => c.evaluate(`!!document.querySelector(${JSON.stringify(sel)})`)
const click = (sel) => c.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return 'missing';e.click();return 'clicked'})()`)
const setInput = (sel, value) => c.evaluate(`(()=>{let e=document.querySelector(${JSON.stringify(sel)});if(!e)return 'missing';if(e.tagName!=='INPUT'&&e.tagName!=='TEXTAREA'){e=e.querySelector('input,textarea');if(!e)return 'no-inner-input'};const proto=e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;const s=Object.getOwnPropertyDescriptor(proto,'value').set;s.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return e.value})()`)
const goto = async (hash, waitSel, timeout = 15000) => {
  await c.evaluate(`location.hash = ${JSON.stringify(hash)}`)
  if (waitSel) await c.waitFor(`!!document.querySelector(${JSON.stringify(waitSel)})`, timeout)
  await sleep(1200)
}
const snapshotHtml = async (name, file) => {
  const html = await c.evaluate('document.documentElement.outerHTML')
  if (file) fs.writeFileSync(file, html)
}
const saveGroup = async (g) => {
  await flush()
  const list = [...requests.values()].filter(r => r.group === g)
  fs.mkdirSync(path.join(root, g), { recursive: true })
  fs.writeFileSync(path.join(root, g, 'requests-H5.json'), JSON.stringify(list, null, 2))
  return list
}
const findings = { generatedAt: new Date().toISOString(), steps: [] }
const note = (step, data) => { findings.steps.push({ at: new Date().toISOString(), step, ...data }); console.log(step, JSON.stringify(data).slice(0, 400)) }
const waitCaptchaResponse = async (sinceCount) => {
  for (let i = 0; i < 60; i++) {
    const matches = [...requests.values()].filter(r => /\/acc\/captcha\?/.test(r.url) && r.responseBody && [...requests.values()].indexOf(r) >= sinceCount)
    if (matches.length) {
      const r = matches[matches.length - 1]
      try { return { rec: r, json: JSON.parse(r.responseBody) } } catch {}
    }
    await sleep(250)
  }
  throw new Error('captcha response not captured')
}
const login = async (phone, groupName, label) => {
  setGroup(groupName)
  await c.evaluate(`(()=>{localStorage.clear();location.href=${JSON.stringify('http://127.0.0.1:5173/#/pages/login/index')};location.reload()})()`)
  await c.waitFor("!!document.querySelector('.login__ghost')", 15000)
  await sleep(800)
  const beforeCount = [...requests.values()].length
  await click('.login__ghost')
  const { rec, json } = await waitCaptchaResponse(beforeCount)
  const captchaId = json?.data?.captchaId
  if (!captchaId) throw new Error('no captchaId')
  const ans = await (await fetch(`http://127.0.0.1:8081/api/v1/acc/captcha/test-answer?captchaId=${encodeURIComponent(captchaId)}`)).json()
  const answer = ans?.data?.answer
  note('captcha', { phone, group: groupName, captchaRequestStatus: rec.status, captchaId, testAnswerEndpointUsed: true, answerLength: String(answer ?? '').length })
  if (!answer) throw new Error('no captcha answer')
  await setInput('.login__input input.uni-input-input', phone)
  await c.evaluate(`(()=>{const ins=[...document.querySelectorAll('input')];const e=ins.find(i=>i.type==='text')||ins[1];const s=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;s.call(e,${JSON.stringify(answer)});e.dispatchEvent(new Event('input',{bubbles:true}));return e.value})()`)
  await sleep(300)
  const s1 = await shot(`01-login-${label}`)
  await click('.login__submit')
  await c.waitFor("!!document.querySelector('.home-entry[data-entry=shops]')", 20000)
  await sleep(2000)
  note('login-success', { phone, group: groupName, hash: await c.evaluate('location.hash'), screenshot: s1, storageKeys: await c.evaluate('Object.keys(localStorage)') })
}

// ---------- 01 login + 02 home ----------
await login('13800001111', '01-login', 'consumer')
const loginReqs = await saveGroup('01-login')
note('login-requests', { count: loginReqs.length, urls: loginReqs.map(r => `${r.method} ${r.url.replace('http://127.0.0.1:8081','')} ${r.status}`) })

setGroup('02-home')
await c.send('Page.reload')
await c.waitFor("!!document.querySelector('.home-entry[data-entry=shops]')", 20000)
await sleep(2500)
const homeShot = await shot('02-home')
await fs.writeFileSync(path.join(root, '02-home', 'dom.txt'), await textOf('body'))
await snapshotHtml('home', path.join(root, '02-home', 'dom.html'))
const homeReqs = await saveGroup('02-home')
note('home', { screenshot: homeShot, requests: homeReqs.map(r => `${r.method} ${r.url.replace('http://127.0.0.1:8081','')} ${r.status}`), entries: await c.evaluate("[...document.querySelectorAll('.home-entry')].map(e=>e.dataset.entry||e.dataset.goodsEntry)"), recommendCards: await c.evaluate("document.querySelectorAll('[data-recommend-item]').length") })

// ---------- 03 shops + shop profile ----------
setGroup('03-shop-profile')
await click('.home-entry[data-entry=shops]')
await c.waitFor("!!document.querySelector('.shop-card')", 15000)
await sleep(1800)
const shopsShot = await shot('03-shops-list')
const shopsText = await textOf('body')
await fs.writeFileSync(path.join(root, '03-shop-profile', 'shops-list-dom.txt'), shopsText)
const shopIds = await c.evaluate("[...document.querySelectorAll('.shop-card')].map(e=>e.dataset.merchantId)")
await click('.shop-card[data-merchant-id="m_2001"]')
await c.waitFor("document.body.innerText.includes('店铺编号')", 15000)
await sleep(1800)
const detailShot = await shot('03-shop-profile')
const detailText = await textOf('body')
await fs.writeFileSync(path.join(root, '03-shop-profile', 'profile-dom.txt'), detailText)
await snapshotHtml('profile', path.join(root, '03-shop-profile', 'profile-dom.html'))
const shopReqs = await saveGroup('03-shop-profile')
note('shop-profile', { shopsShot, detailShot, shopIdsTop: shopIds.slice(0, 10), excerpt: detailText?.slice(0, 700), requests: shopReqs.map(r => `${r.method} ${r.url.replace('http://127.0.0.1:8081','')} ${r.status}`) })

// ---------- 05 rankings (part) ----------
setGroup('05-orders-rankings')
await goto('#/pages/rankings/index', '.rankings__item')
await sleep(1200)
const rankShot = await shot('05-rankings')
const rankText = await textOf('body')
await fs.writeFileSync(path.join(root, '05-orders-rankings', 'rankings-dom.txt'), rankText)
const rankItems = await c.evaluate("[...document.querySelectorAll('.rankings__item')].slice(0,10).map(e=>({id:e.dataset.subjectId,clickable:e.dataset.clickable,text:e.innerText.replace(/\\n/g,' | ')}))")
note('rankings', { rankShot, total: (await textOf('.rankings__summary')), items: rankItems, requests: (await saveGroup('05-orders-rankings')).map(r => `${r.method} ${r.url.replace('http://127.0.0.1:8081','')} ${r.status}`) })

// ---------- 04 order create ----------
setGroup('04-order')
await goto('#/pages/item/detail?itemId=item_9001', '[data-action=purchase]')
await sleep(1500)
const itemShot = await shot('04-item-detail')
const itemText = await textOf('body')
await fs.writeFileSync(path.join(root, '04-order', 'item-detail-dom.txt'), itemText)
const purchaseDisabled = await c.evaluate("document.querySelector('[data-action=purchase]')?.disabled")
note('item-detail', { itemShot, purchaseDisabled, excerpt: itemText?.slice(0, 500) })
await click('[data-action=purchase]')
await c.waitFor("!!document.querySelector('.confirm-page__submit')", 15000)
await sleep(1800)
const confirmShot1 = await shot('04-order-confirm-empty')
const confirmText1 = await textOf('body')
await fs.writeFileSync(path.join(root, '04-order', 'confirm-before-dom.txt'), confirmText1)
const receiverSel = async (field) => {
  const sel = `[data-field="${field}"] input, input[data-field="${field}"]`
  return sel
}
for (const [field, value] of [['receiver-name', '测试收货人'], ['receiver-phone', '13900001111'], ['receiver-address', '北京市海淀区中关村大街1号测试大厦101室']]) {
  const sel = await receiverSel(field)
  const r = await setInput(sel, value)
  if (r === 'missing') {
    // try wrapper itself
    await c.evaluate(`(()=>{const w=document.querySelector('[data-field="${field}"]');const e=w?.querySelector('input')||w;if(!e)return;const s=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;s.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`)
  }
}
await sleep(500)
const confirmShot2 = await shot('04-order-confirm-filled')
note('confirm-filled', { confirmShot1, confirmShot2, inputs: await c.evaluate("[...document.querySelectorAll('.receiver-form__input input, input.receiver-form__input, input')].map(i=>({v:i.value,ph:i.placeholder}))") })
await click('[data-action="submit"]')
await c.waitFor("!!document.querySelector('[data-field=\"order-id\"]')", 20000)
await sleep(2500)
const orderIdText = await textOf('[data-field="order-id"]')
const orderId = orderIdText?.replace(/^订单号：/, '').trim()
const escrowText = await textOf('[data-field="escrow-status"]')
const createdShot = await shot('04-order-created')
await snapshotHtml('order-created', path.join(root, '04-order', 'order-created-dom.html'))
note('order-created', { orderId, escrowText, createdShot, submitError: await textOf('[data-field="submit-error"]') })
await click('[data-action="pay"]')
await c.waitFor("!!document.querySelector('[data-field=\"pay-result\"]') || !!document.querySelector('[data-field=\"pay-error\"]')", 15000)
await sleep(1200)
const paidShot = await shot('04-order-paid')
const payResult = await textOf('[data-field="pay-result"]')
const payError = await textOf('[data-field="pay-error"]')
note('order-paid', { payResult, payError, paidShot, requests: (await saveGroup('04-order')).map(r => `${r.method} ${r.url.replace('http://127.0.0.1:8081','')} ${r.status}`) })
await flush()

// ---------- 05 orders list ----------
setGroup('05-orders-rankings')
await goto('#/pages/order/list', '.order-card', 20000)
await sleep(2000)
const listShot = await shot('05-orders-list')
const listText = await textOf('body')
await fs.writeFileSync(path.join(root, '05-orders-rankings', 'orders-list-dom.txt'), listText)
const cardCount = await c.evaluate("document.querySelectorAll('.order-card').length")
const hasOrder = orderId ? await c.evaluate(`!!document.querySelector('.order-card[data-order-id="${orderId}"]')`) : false
if (hasOrder) {
  await click(`.order-card[data-order-id="${orderId}"] [data-action="detail"]`)
  await c.waitFor(`!!document.querySelector('.order-card[data-order-id="${orderId}"] [data-region="detail-body"]')`, 15000)
  await sleep(2500)
}
const orderDetailShot = await shot('05-order-detail')
const detailRegion = await textOf(`.order-card[data-order-id="${orderId}"] [data-region="detail"]`)
if (detailRegion) fs.writeFileSync(path.join(root, '05-orders-rankings', 'order-detail-dom.txt'), detailRegion)
const escrowRegion = await textOf(`.order-card[data-order-id="${orderId}"] [data-region="escrow"]`)
const timelineRegion = await textOf(`.order-card[data-order-id="${orderId}"] [data-region="timeline"]`)
const hasNewFlow = listText?.includes(orderId)
note('orders-list', { listShot, cardCount, hasOrder, orderDetailShot, hasNewOrderInList: hasNewFlow, escrowRegion, timelineRegion, detailExcerpt: detailRegion?.slice(0, 1200), requests: (await saveGroup('05-orders-rankings')).filter(r => /trade/.test(r.url)).map(r => `${r.method} ${r.url.replace('http://127.0.0.1:8081','')} ${r.status}`) })

// ---------- 06 mine ----------
setGroup('06-mine')
await goto('#/pages/mine/index', '[data-entry="orders"]', 15000)
await sleep(2500)
const mineShot = await shot('06-mine')
const mineText = await textOf('body')
await fs.writeFileSync(path.join(root, '06-mine', 'mine-dom.txt'), mineText)
await snapshotHtml('mine', path.join(root, '06-mine', 'mine-dom.html'))
const flowIds = await c.evaluate("[...document.querySelectorAll('[data-flow-id]')].map(e=>e.dataset.flowId)")
note('mine', { mineShot, flowCount: flowIds.length, flowIdsSample: flowIds.slice(0, 10), hasMerchantEntry: await exists('[data-entry="merchant-ocr"]'), textExcerpt: mineText?.slice(0, 900), requests: (await saveGroup('06-mine')).map(r => `${r.method} ${r.url.replace('http://127.0.0.1:8081','')} ${r.status}`) })

// ---------- 07 assistant ----------
setGroup('07-assistant')
await goto('#/pages/home/index', '.home-entry[data-entry=assistant]')
await sleep(1000)
await click('.home-entry[data-entry=assistant]')
await c.waitFor("!!document.querySelector('.assistant__input')", 15000)
await sleep(2500)
const assistantWelcome = await shot('07-assistant-welcome')
const welcomeText = await textOf('body')
await fs.writeFileSync(path.join(root, '07-assistant', 'assistant-welcome-dom.txt'), welcomeText)
const quickCount = await c.evaluate("document.querySelectorAll('.assistant__quick-action').length")
const qReqsBefore = [...requests.values()].length
await setInput('.assistant__input', '推荐大米，预算50元以内')
await sleep(300)
await click('.assistant__send')
await c.waitFor("!document.querySelector('.assistant__typing') && document.querySelectorAll('.assistant__message').length >= 2", 30000)
await sleep(3000)
const assistantReply = await shot('07-assistant-reply')
const replyText = await textOf('body')
await fs.writeFileSync(path.join(root, '07-assistant', 'assistant-reply-dom.txt'), replyText)
await snapshotHtml('assistant', path.join(root, '07-assistant', 'assistant-dom.html'))
const chatReqs = [...requests.values()].filter(r => r.url.includes('/assist/chat'))
const recReqs = [...requests.values()].filter(r => r.url.includes('/assist/recommend'))
const replyActions = await c.evaluate("[...document.querySelectorAll('.assistant__action-label')].map(e=>e.innerText)")
const recommendCards = await c.evaluate("document.querySelectorAll('.assistant__recommend-card').length")
note('assistant', { assistantWelcome, assistantReply, quickCount, replyActions, recommendCards, chat: chatReqs.map(r => ({ method: r.method, url: r.url.replace('http://127.0.0.1:8081',''), status: r.status, body: r.responseBody?.slice(0, 1500) })), recommendTotal: recReqs.map(r => ({ method: r.method, url: r.url.replace('http://127.0.0.1:8081',''), status: r.status, group: r.group })), excerpt: replyText?.slice(0, 1200), requests: (await saveGroup('07-assistant')).map(r => `${r.method} ${r.url.replace('http://127.0.0.1:8081','')} ${r.status}`) })

// save interim findings
fs.writeFileSync(path.join(root, 'h5-walk.json'), JSON.stringify({ generatedAt: new Date().toISOString(), orderId, findings, console: logs }, null, 2))
fs.writeFileSync(path.join(root, 'h5-requests-all.json'), JSON.stringify([...requests.values()], null, 2))
console.log('DONE orderId=' + orderId)
c.close()
