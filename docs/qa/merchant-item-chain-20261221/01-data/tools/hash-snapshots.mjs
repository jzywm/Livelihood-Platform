import crypto from 'node:crypto'
import fs from 'node:fs'
const D = 'docs/qa/merchant-item-chain-20261221/01-data'
const files = [
  'pre-acc-account.tsv','pre-supplier-binding.tsv','pre-cred-merchant.tsv',
  'post-acc-account.tsv','post-acc-account-existing.tsv',
  'post-supplier-binding.tsv','post-supplier-binding-existing.tsv',
  'post-cred-merchant.tsv','post-target-rows.tsv','post-counts.tsv',
]
const info = {}
for (const f of files) {
  const buf = fs.readFileSync(`${D}/${f}`)
  info[f] = {
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    bytes: buf.length,
    dataRows: buf.toString('utf8').split(/\r?\n/).filter((l) => l.length > 0).length - 1,
  }
}
const eq = (a, b) => info[a].sha256 === info[b].sha256
const result = {
  generatedAt: new Date().toISOString(),
  algorithm: 'sha256 (node:crypto)',
  files: info,
  checks: {
    existingAccounts1001_1003_unchanged: eq('pre-acc-account.tsv', 'post-acc-account-existing.tsv'),
    existingBindings4Rows_unchanged: eq('pre-supplier-binding.tsv', 'post-supplier-binding-existing.tsv'),
    existingMerchants8Rows_unchanged: eq('pre-cred-merchant.tsv', 'post-cred-merchant.tsv'),
    account1005Added: info['post-acc-account.tsv'].dataRows === info['pre-acc-account.tsv'].dataRows + 1,
    bindingAdded: info['post-supplier-binding.tsv'].dataRows === info['pre-supplier-binding.tsv'].dataRows + 1,
  },
}
fs.writeFileSync(`${D}/snapshot-hashes.json`, JSON.stringify(result, null, 2) + '\n')
console.log(JSON.stringify(result, null, 2))
