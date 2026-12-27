attempt1 at 2026-12-21T13:13:07+08:00: 01-capture.mjs 首次执行失败（等待 .login__captcha-image 30s 超时）
原因：登录页取验证码 GET /api/v1/acc/captcha 冷态 504，页面停留在 data-state skeleton；未关闭验证码/未用 test-answer。
--- log ---
file:///C:/soft/progrom/Livelihood-Platform/docs/qa/w156-8.3b-container-walk-20261221/walk/container-20261221/cdp-lib.mjs:58
    throw new Error('waitFor timeout: ' + expression + (lastErr ? ' / ' + lastErr : ''));
          ^

Error: waitFor timeout: !!document.querySelector('.login__captcha-image')
    at Object.waitFor (file:///C:/soft/progrom/Livelihood-Platform/docs/qa/w156-8.3b-container-walk-20261221/walk/container-20261221/cdp-lib.mjs:58:11)
    at async file:///C:/soft/progrom/Livelihood-Platform/docs/qa/w156-8.3b-container-walk-20261221/walk/container-20261221/h5/01-capture.mjs:67:1

Node.js v24.8.0
--- 当时 curl 探测 ---
18081 /api/v1/acc/captcha (diag时) -> 504 7.38s（见 .tmp/w156/diag-h5 输出，已保留在 h5/attempt1/diag-h5.log）
