// W141 最小 CDP 连接器：连接 127.0.0.1:5415 上已有的 H5 page target。
import fs from 'node:fs';
import crypto from 'node:crypto';

export async function connectH5Page() {
  const list = await (await fetch('http://127.0.0.1:5415/json/list')).json();
  const page = list.find((t) => t.type === 'page' && t.url.startsWith('http://127.0.0.1:5173'));
  if (!page) throw new Error('no H5 page target at 5415');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });
  let seq = 0;
  const pending = new Map();
  const listeners = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id !== undefined) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      if (!p) return;
      if (msg.error) p.reject(new Error(JSON.stringify(msg.error)));
      else p.resolve(msg.result);
    } else for (const l of listeners) l(msg);
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const on = (fn) => listeners.push(fn);
  const evaluate = async (expression, awaitPromise = true) => {
    const r = await send('Runtime.evaluate', {
      expression,
      awaitPromise,
      returnByValue: true,
      userGesture: true,
    });
    if (r.exceptionDetails) {
      throw new Error('eval: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    }
    return r.result?.value;
  };
  const waitFor = async (expression, timeoutMs = 15000, interval = 250) => {
    const start = Date.now();
    let lastErr = null;
    while (Date.now() - start < timeoutMs) {
      try {
        const v = await evaluate(expression);
        if (v) return v;
      } catch (e) {
        lastErr = String((e && e.message) || e);
      }
      await new Promise((r) => setTimeout(r, interval));
    }
    throw new Error('waitFor timeout: ' + expression + (lastErr ? ' / ' + lastErr : ''));
  };
  const screenshot = async (file, params = {}) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png', ...params });
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
  };
  const rectOf = async (selector) => {
    const r = await evaluate(`(() => {
      const e = document.querySelector(${JSON.stringify(selector)});
      if (!e) return null;
      e.scrollIntoView({ block: 'center', inline: 'center' });
      const r = e.getBoundingClientRect();
      return { x: r.left, y: r.top, width: r.width, height: r.height };
    })()`);
    if (!r) throw new Error('element not found: ' + selector);
    return r;
  };
  const clickElement = async (selector) => {
    const r = await rectOf(selector);
    const x = r.x + r.width / 2;
    const y = r.y + r.height / 2;
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  };
  const typeInto = async (elementExpression, text) => {
    const focused = await evaluate(`(() => {
      const e = ${elementExpression};
      if (!e) return null;
      e.focus();
      if (typeof e.select === 'function') e.select();
      return { tag: e.tagName, value: e.value ?? null };
    })()`);
    if (!focused) throw new Error('input not found');
    await send('Input.insertText', { text });
    return focused;
  };
  return { page, send, on, evaluate, waitFor, screenshot, rectOf, clickElement, typeInto, close: () => ws.close() };
}

export function redactHeaders(headers = {}) {
  return Object.fromEntries(
    Object.entries(headers).map(([k, v]) => {
      if (/^(authorization|cookie|set-cookie)$/i.test(k)) return [k, '[REDACTED]'];
      return [k, v];
    }),
  );
}

export function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}
