#!/usr/bin/env node
// Fail when the working tree has any uncommitted change, including untracked files that
// `git diff --exit-code` misses (F10 / OPT-04). Respects .gitignore and .git/info/exclude via
// `git status --porcelain --untracked-files=all`. Never modifies the repository.
import { spawnSync } from 'node:child_process'

const proc = spawnSync('git', ['status', '--porcelain', '--untracked-files=all'], {
  cwd: process.cwd(),
  encoding: 'utf8',
})
if (proc.error || proc.status !== 0) {
  console.error(`无法读取 git status：${proc.error?.message ?? proc.stderr}`)
  process.exit(1)
}
const lines = (proc.stdout ?? '')
  .split('\n')
  .map((line) => line.replace(/\r$/, ''))
  .filter((line) => line.length > 0)
if (lines.length > 0) {
  console.error(`工作区不干净：发现 ${lines.length} 项未提交/未跟踪改动（生成物未提交或构建改写已跟踪文件？）`)
  for (const line of lines.slice(0, 200)) console.error(line)
  process.exit(1)
}
console.log('working tree is clean')
