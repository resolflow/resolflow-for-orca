// SPDX-License-Identifier: Apache-2.0
// Secret scan over the tracked files (and, with --history, every committed version).
// No dependencies, so it runs the same in CI and locally. Fixture tokens used by the tests are
// allowed by name; anything else that looks like a credential fails the check.
import { execFileSync } from 'node:child_process'

const PATTERNS = [
  ['Resolflow token', /\brf_[A-Za-z0-9_-]{16,}/g],
  ['Anthropic/OpenAI-style key', /\bsk-[A-Za-z0-9_-]{20,}/g],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{20,}/g],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/g],
  ['Private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
  ['Slack token', /\bxox[baprs]-[A-Za-z0-9-]{10,}/g],
  ['JWT', /\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g],
  ['Bearer value', /Bearer [A-Za-z0-9._-]{24,}/g]
]
/** Synthetic values the tests use on purpose. */
const ALLOWED = /^rf_(test_token|wrong_token|fixture_token|secret_value|other)_?[a-z0-9_]*$/
const SKIP = new Set(['package-lock.json'])

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
const history = process.argv.includes('--history')
const revs = history ? git('rev-list', '--all').split('\n').filter(Boolean) : [null]

const findings = new Set()
for (const rev of revs) {
  const files = (rev ? git('ls-tree', '-r', '--name-only', rev) : git('ls-files')).split('\n').filter((f) => f && !SKIP.has(f))
  for (const file of files) {
    if (/\.(png|jpe?g|gif|ico|woff2?)$/i.test(file)) continue
    let text
    try {
      text = rev ? git('show', `${rev}:${file}`) : git('show', `:${file}`)
    } catch {
      continue
    }
    for (const [label, pattern] of PATTERNS) {
      for (const match of text.matchAll(pattern)) {
        if (ALLOWED.test(match[0])) continue
        // Report where, never the value itself.
        findings.add(`${label} in ${file}${rev ? ` @ ${rev.slice(0, 7)}` : ''}`)
      }
    }
  }
}

if (findings.size) {
  console.error(`Secret scan: ${findings.size} finding(s)`)
  for (const f of findings) console.error(`- ${f}`)
  process.exit(1)
}
console.log(`Secret scan: clean (${history ? `${revs.length} commits` : 'tracked files'})`)
