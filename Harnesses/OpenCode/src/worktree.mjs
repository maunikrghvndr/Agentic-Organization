import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, readlink, realpath } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const MAX_OUTPUT = 8 * 1024 * 1024
export const REVIEW_PATHS = ['.', ':(exclude,glob)**/.env', ':(exclude,glob)**/.env.*']

export function run(program, args, directory, options = {}) {
  return exec(program, args, {
    cwd: directory,
    encoding: 'utf8',
    maxBuffer: MAX_OUTPUT,
    ...options,
  })
}

export async function git(directory, args, options) {
  const result = await run('git', ['--no-pager', '-c', 'core.fsmonitor=false', ...args], directory, options)
  return result.stdout
}

export function within(root, file) {
  const offset = relative(root, resolve(root, file))
  return offset !== '..' && !offset.startsWith(`..${sep}`) && !isAbsolute(offset)
}

export async function worktree(directory) {
  const root = await realpath((await git(directory, ['rev-parse', '--show-toplevel'])).trimEnd())
  const common = (await git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir'])).trimEnd()
  return { root, common: await realpath(common) }
}

export async function fingerprint(directory) {
  const head = await git(directory, ['rev-parse', 'HEAD'])
  const index = await git(directory, ['ls-files', '--stage', '-z'])
  const changed = await git(directory, ['ls-files', '--modified', '--others', '--exclude-standard', '-z'])
  const hash = createHash('sha256')
  hash.update(head).update(index)
  for (const name of [...new Set(changed.split('\0').filter(Boolean))].sort()) {
    if (!within(directory, name)) throw new Error('Git returned a path outside the worktree.')
    const filename = resolve(directory, name)
    hash.update(JSON.stringify(name))
    const info = await lstat(filename).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    if (!info) {
      hash.update('missing')
    } else if (info.isSymbolicLink()) {
      hash.update('symlink').update(JSON.stringify(await readlink(filename)))
    } else if (info.isFile()) {
      const parent = await realpath(resolve(filename, '..'))
      if (!within(directory, parent)) throw new Error('A changed path resolves outside the worktree.')
      hash.update(info.mode & 0o111 ? 'executable' : 'file')
      const content = createHash('sha256')
      for await (const chunk of createReadStream(filename)) content.update(chunk)
      hash.update(content.digest())
    } else {
      throw new Error('A changed path is a submodule or another unsupported file type.')
    }
  }
  return hash.digest('hex')
}

export async function workingDiff(directory) {
  const args = ['diff', '--no-ext-diff', '--no-textconv', '--no-color', 'HEAD', '--', ...REVIEW_PATHS]
  const [patch, untracked] = await Promise.all([
    git(directory, args),
    git(directory, ['ls-files', '--others', '--exclude-standard', '-z']),
  ])
  const files = untracked.split('\0').filter(Boolean)
  const sections = [patch.trimEnd()]
  for (const file of files) {
    if (!within(directory, file)) throw new Error('An untracked path is outside the worktree.')
    // Keep local environment files out of review prompts.
    if (/(^|\/)\.env(\.|$)/.test(file)) continue
    const args = ['diff', '--no-index', '--no-ext-diff', '--no-textconv', '--no-color', '--', '/dev/null', file]
    try {
      sections.push(await git(directory, args))
    } catch (error) {
      if (error.code !== 1 || !error.stdout) throw error
      sections.push(error.stdout.trimEnd())
    }
  }
  return sections.filter(Boolean).join('\n\n')
}

export function displayText(value) {
  return String(value).replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '')
}

export function redact(value) {
  let result = String(value)
  for (const [name, secret] of Object.entries(process.env)) {
    if (/token|password|secret|credential|api.?key/i.test(name) && secret?.length >= 8) {
      result = result.replaceAll(secret, '[redacted]')
    }
  }
  return result
}
