const LOOPBACK = new Set(['127.0.0.1', '[::1]'])

export function managedServer(status) {
  const url = URL.parse(status.trim())
  if (!url || !['http:', 'https:'].includes(url.protocol) || !LOOPBACK.has(url.hostname)
    || url.username || url.password || url.pathname !== '/' || url.search || url.hash) return undefined
  return url.origin
}

export function worktreeLaunchArgs(branch, revision, node, launcher) {
  return ['switch', '--create', '--base', revision, '--execute', node, branch, '--', launcher, 'connect']
}
