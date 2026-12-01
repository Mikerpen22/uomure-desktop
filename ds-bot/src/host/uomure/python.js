// The Python that runs the uomure sidecar: the CPython the packaged app ships, else in
// development a `python3` of 3.11 or newer on PATH (the vendored protocol needs 3.11).
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

const MIN_VERSION = 311

export function bundledPython(runtimeDir, platform = process.platform) {
  return join(runtimeDir, 'primary-runtime', 'dependencies', 'python', ...(platform === 'win32' ? ['python.exe'] : ['bin', 'python3']))
}

export function findPython({ env = process.env, platform = process.platform, exists = existsSync, run = spawnSync } = {}) {
  const runtimeDir = env.DS_BOT_RUNTIME_DIR
  if (typeof runtimeDir === 'string' && runtimeDir !== '' && exists(bundledPython(runtimeDir, platform))) {
    return bundledPython(runtimeDir, platform)
  }
  const name = platform === 'win32' ? 'python' : 'python3'
  const probe = run(name, ['-c', 'import sys; print(sys.version_info[0] * 100 + sys.version_info[1])'], { encoding: 'utf8', timeout: 5000, windowsHide: true })
  return probe.status === 0 && Number(String(probe.stdout).trim()) >= MIN_VERSION ? name : undefined
}
