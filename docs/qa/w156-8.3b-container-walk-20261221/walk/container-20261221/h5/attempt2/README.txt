attempt2 at 2026-12-21T13:20:11+08:00: 02-walk.mjs LARV 首次执行失败
现象：填手机号+验证码后点击 .login__submit，30s 内未落到 .home-entry[data-entry=shops]；随后 finally 阶段连接 5415 失败（ECONNREFUSED）——自起测试 Chrome 在 13:16 左右自行退出（无 crashpad dump、Windows 事件日志无记录）。
说明：本目录为原样留存的失败轮，不删除；未关闭验证码/未用 test-answer。
--- log ---
FATAL 登录后未落到首页入口（见 90-login-not-landed 截图与 01-login 请求）
node:internal/deps/undici/undici:15445
      Error.captureStackTrace(err);
            ^

TypeError: fetch failed
    at node:internal/deps/undici/undici:15445:13
    at process.processTicksAndRejections (node:internal/process/task_queues:105:5)
    at async listTargets (file:///C:/soft/progrom/Livelihood-Platform/docs/qa/w156-8.3b-container-walk-20261221/walk/container-20261221/cdp-lib.mjs:9:17)
    at async file:///C:/soft/progrom/Livelihood-Platform/docs/qa/w156-8.3b-container-walk-20261221/walk/container-20261221/h5/02-walk.mjs:467:27 {
  [cause]: Error: connect ECONNREFUSED 127.0.0.1:5415
      at TCPConnectWrap.afterConnect [as oncomplete] (node:net:1637:16) {
    errno: -4078,
    code: 'ECONNREFUSED',
    syscall: 'connect',
    address: '127.0.0.1',
    port: 5415
  }
}

Node.js v24.8.0
