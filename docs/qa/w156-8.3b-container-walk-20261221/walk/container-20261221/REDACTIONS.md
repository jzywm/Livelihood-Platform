# 事后脱敏记录（REDACTIONS）

生成时间：2026-12-21T10:27Z 左右（UTC）。本目录的全部证据在走查结束、收尾完成后做了一次统一密钥扫描。
扫描正则：`Signature=[0-9a-fA-F]{16,}`、JWT 形态 `eyJ...`、token/密码/密钥关键词。

发现并脱敏的对象（替换文本 `Signature=[REDACTED:signature]`，其余字节不变）：

| 文件 | 命中数 | 脱敏前 sha256 | 脱敏后 sha256 |
|---|---|---|---|
| `08/h5/ocr-result-9846.json` | 1 | `d60417b451c3ced9f7d5cd11d6b6bbd07d22ac040b27ad9b12c374bd1737da91` | `a31af6ade1207cab54c9b59a38b117c6b60988ab1e2ad32fb5aeb915545e3037` |
| `08/host-aicore-window-20261221.json` | 2 | `4bc88c0045d46263563f720e3603ccc4c66a18126580fce4d11df5af408a0ac0` | `a716c2c5dccfa639dd02d81d855c95b852867cb93e83a0d8f628161a192d02d4` |

说明：
- 两处 `Signature` 均为 mock 对象存储的签名查询串（本地 HMAC，非生产密钥），按 W160 要求对签名脱敏。
- 脱敏发生在清单（SHA256SUMS.txt）生成之前，因此清单中的 sha256 与当前文件一致。
- `08/host-aicore-window-20261221.json` 是 09:03Z 取的宿主 aicore 日志窗口（旧基线 1560 行），其中的 mock-oss 行来自更早的基线流量，不是走查窗口新增；脱敏不改变行数、行号与计数。
- 全目录复查见 `SECRET-SCAN.txt`；`oss.example.com`/`test-answer` 仅出现在说明文字或扫描计数中，实际请求 URL 与日志 0 次。
