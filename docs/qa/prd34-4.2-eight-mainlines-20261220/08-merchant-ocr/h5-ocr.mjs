import fs from 'node:fs'
import path from 'node:path'
import { connectPage } from './cdp.mjs'
const root = 'docs/qa/prd34-4.2-eight-mainlines-20261220'
const g = '08-merchant-ocr'
const shotDir = '成果/03-测试截图'
const c = await connectPage()
await c.send('Network.enable'); await c.send('Page.enable'); await c.send('Runtime.enable'); await c.send('DOM.enable')
await c.send('Page.setInterceptFileChooserDialog', { enabled: true })
const requests = new Map(); const logs = []
let lastChooser = null
const redactHeaders = (h = {}) => Object.fromEntries(Object.entries(h).map(([k, v]) => /^(authorization|cookie|set-cookie)$/i.test(k) ? [k, '[REDACTED]'] : [k, v]))
const redactText = (s) => typeof s !== 'string' ? s : s.replace(/("(?:accessToken|refreshToken|access_token|refresh_token|token)"\s*:\s*")[^"]*(")/g, '$1[REDACTED]$2').replace(/Bearer\s+[A-Za-z0-9._~+\/=-]{10,}/g, 'Bearer [REDACTED]')
const staticRe = /\.(js|css|png|jpg|jpeg|gif|svg|woff2?|ttf|ico|map)(\?|$)/i
const pending = []
c.on((msg) => {
  const p = msg.params
  if (msg.method === 'Network.requestWillBeSent') {
    const r = p.request
    if (staticRe.test(r.url) && /^http:\/\/127\.0\.0\.1:5173\//.test(r.url)) return
    requests.set(p.requestId, { requestId: p.requestId, url: r.url, method: r.method, headers: redactHeaders(r.headers), postData: redactText(r.postData ?? null), startedAt: new Date().toISOString() })
  } else if (msg.method === 'Network.responseReceived') {
    const rec = requests.get(p.requestId); if (rec) { rec.status = p.response.status; rec.mimeType = p.response.mimeType }
  } else if (msg.method === 'Network.loadingFinished') {
    const rec = requests.get(p.requestId)
    if (rec && !rec.done) { rec.done = true; pending.push(c.send('Network.getResponseBody', { requestId: p.requestId }).then(b => { rec.responseBody = redactText(b.body) }).catch(e => { rec.responseBodyError = String(e) })) }
  } else if (msg.method === 'Network.loadingFailed') { const rec = requests.get(p.requestId); if (rec) rec.failed = p.errorText }
  else if (msg.method === 'Page.fileChooserOpened') { lastChooser = p }
  else if (msg.method === 'Runtime.consoleAPICalled') logs.push({ type: p.type, text: p.args?.map(a => a.value ?? a.description).join(' ') })
})
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const flush = async () => { await Promise.allSettled(pending); pending.length = 0 }
const shot = async (name) => { const f = path.join(shotDir, `PRD34-4.2-${name}-H5.png`); await c.screenshot(f); return f }
const textOf = (sel) => c.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});return e?e.innerText:null})()`)
const setInput = (sel, value) => c.evaluate(`(()=>{let e=document.querySelector(${JSON.stringify(sel)});if(!e)return 'missing';if(e.tagName!=='INPUT'&&e.tagName!=='TEXTAREA'){e=e.querySelector('input,textarea')}if(!e)return 'no-inner';const proto=e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;const s=Object.getOwnPropertyDescriptor(proto,'value').set;s.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return e.value})()`)
const click = (sel) => c.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return 'missing';e.click();return 'clicked'})()`)
const notes = []
const note = (step, data) => { notes.push({ at: new Date().toISOString(), step, ...data }); console.log(step, JSON.stringify(data).slice(0, 600)) }

// login merchant
await c.evaluate(`(()=>{localStorage.clear();location.href='http://127.0.0.1:5173/#/pages/login/index';location.reload()})()`)
await c.waitFor("!!document.querySelector('.login__ghost')", 15000); await sleep(800)
const knownCap = new Set([...requests.values()].filter(r => /\/acc\/captcha\?/.test(r.url)).map(r => r.requestId))
await click('.login__ghost')
let cap
for (let i = 0; i < 60; i++) {
  const m = [...requests.values()].filter(r => /\/acc\/captcha\?/.test(r.url) && r.responseBody && !knownCap.has(r.requestId))
  if (m.length) { try { const j = JSON.parse(m[m.length - 1].responseBody); if (j?.data?.captchaId) { cap = j; break } } catch {} }
  await sleep(250)
}
if (!cap) throw new Error('captcha not captured')
const ans = await (await fetch(`http://127.0.0.1:8081/api/v1/acc/captcha/test-answer?captchaId=${encodeURIComponent(cap.data.captchaId)}`)).json()
const answer = ans?.data?.answer
note('captcha-merchant', { captchaId: cap.data.captchaId, testAnswerEndpointUsed: true, answerLength: String(answer ?? '').length })
await setInput('.login__input input.uni-input-input', '13800002222')
for (let i = 0; i < 20; i++) { const n = await c.evaluate("document.querySelectorAll('.login__input input.uni-input-input').length"); if (n >= 2) break; await sleep(200) }
const captchaFilled = await c.evaluate(`(()=>{const e=document.querySelectorAll('.login__input input.uni-input-input')[1];if(!e)return 'missing-captcha-input';const s=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;s.call(e,${JSON.stringify(answer)});e.dispatchEvent(new Event('input',{bubbles:true}));return e.value})()`)
if (captchaFilled === 'missing-captcha-input') throw new Error('captcha input missing after waiting')
await sleep(300); await click('.login__submit')
await c.waitFor("!!document.querySelector('.home-entry[data-entry=shops]')", 20000); await sleep(1800)
note('login-merchant', { hash: await c.evaluate('location.hash') })

await c.evaluate("location.hash='#/pages/mine/index'")
await c.waitFor("!!document.querySelector('[data-entry=\"orders\"]')", 15000); await sleep(2200)
const mineShot = await shot('08-merchant-mine')
const hasEntry = await c.evaluate("!!document.querySelector('[data-entry=\"merchant-ocr\"]')")
const mineText = await textOf('body')
fs.writeFileSync(path.join(root, g, 'mine-merchant-dom.txt'), mineText)
note('mine-merchant', { mineShot, hasEntry, excerpt: mineText?.slice(0, 500) })
await click('[data-entry="merchant-ocr"]')
await c.waitFor("!!document.querySelector('.ocr-page__pick')", 15000); await sleep(1800)
const ocrInitShot = await shot('08-ocr-upload-idle')
const initText = await textOf('body')
fs.writeFileSync(path.join(root, g, 'ocr-idle-dom.txt'), initText)
note('ocr-page', { ocrInitShot, excerpt: initText })

// pick image via file chooser
lastChooser = null
await click('.ocr-page__pick')
for (let i = 0; i < 20 && !lastChooser; i++) await sleep(200)
let method = 'fileChooser'
if (lastChooser) {
  const file = path.resolve('docs/qa/prd34-4.2-eight-mainlines-20261220/08-merchant-ocr/w138-license-sample.png')
  await c.send('DOM.setFileInputFiles', { files: [file], backendNodeId: lastChooser.backendNodeId })
} else {
  const inp = await c.evaluate("!!document.querySelector('input[type=file]')")
  if (!inp) { note('choose-image-blocked', { chooserEvent: false, fileInput: false }); throw new Error('no file chooser or input') }
  method = 'fileInput'
  const doc = await c.send('DOM.getDocument', { depth: -1 })
  const node = await c.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: 'input[type=file]' })
  await c.send('DOM.setFileInputFiles', { files: [path.resolve('docs/qa/prd34-4.2-eight-mainlines-20261220/08-merchant-ocr/w138-license-sample.png')], nodeId: node.nodeId })
}
note('file-selected', { method })
// wait for upload request completion or error
for (let i = 0; i < 40; i++) {
  const done = [...requests.values()].some(r => r.url.includes('/aicore/ocr/uploads') && r.done)
  const can = await c.evaluate("document.querySelector('.ocr-page__submit') && !document.querySelector('.ocr-page__submit').disabled")
  const hint = await c.evaluate("document.querySelector('.ocr-page__hint')?.innerText")
  if (done && (can || (hint && !/选择证照图片并提交/.test(hint || '')))) break
  await sleep(300)
}
await sleep(1200); await flush()
const afterPickShot = await shot('08-ocr-after-upload')
const afterPickText = await textOf('body')
fs.writeFileSync(path.join(root, g, 'ocr-after-upload-dom.txt'), afterPickText)
const canSubmit = await c.evaluate("!document.querySelector('.ocr-page__submit')?.disabled")
const uploadReqs = [...requests.values()].filter(r => /\/aicore\/ocr\/uploads/.test(r.url)).map(r => ({ method: r.method, url: r.url, status: r.status, postData: r.postData, responseBody: r.responseBody }))
const uploadUrlReq = [...requests.values()].filter(r => r.method === 'POST' && !/\/api\/v1\//.test(r.url)).map(r => ({ method: r.method, url: r.url, status: r.status }))
note('after-upload', { afterPickShot, canSubmit, uploadReqs, uploadUrlReq, excerpt: afterPickText?.slice(0, 700), externalReqs: [...requests.values()].filter(r => !/^http:\/\/127\.0\.0\.1/.test(r.url)).map(r => ({ method: r.method, url: r.url, status: r.status, failed: r.failed, requestId: r.requestId })) })

if (canSubmit) {
  await click('.ocr-page__submit')
  await sleep(3000); await flush()
}
const resultShot = await shot('08-ocr-submit-result')
const resultText = await textOf('body')
fs.writeFileSync(path.join(root, g, 'ocr-submit-dom.txt'), resultText)
const ocrReqs = [...requests.values()].filter(r => /\/aicore\/ocr(\?|$)|aicore\/tasks/.test(r.url)).map(r => ({ method: r.method, url: r.url, status: r.status, postData: r.postData, responseBody: r.responseBody?.slice(0, 3000) }))
const all = [...requests.values()]
fs.writeFileSync(path.join(root, g, 'requests-H5.json'), JSON.stringify(all, null, 2))
fs.writeFileSync(path.join(root, g, 'h5-ocr.json'), JSON.stringify({ generatedAt: new Date().toISOString(), notes, ocrReqs, console: logs, order: all.map(r => `${r.method} ${r.url.replace('http://127.0.0.1:8081','')} ${r.status}`) }, null, 2))
note('result', { resultShot, excerpt: resultText?.slice(0, 1000), ocrReqs: ocrReqs.map(r => ({ method: r.method, url: r.url.replace('http://127.0.0.1:8081',''), status: r.status })), uploadCount: all.filter(r => /uploads/.test(r.url)).length })
fs.writeFileSync(path.join(root, g, 'console.txt'), logs.map(l => `[${l.type}] ${l.text}`).join('\n'))
console.log('DONE')
c.close()
