// Modified for uomure: the product name and app id are uomure's, and uomure never reuses an installed
// DeepSeek Bot's shell data.
// Compatibility identifiers are kept here so released installs can upgrade in place.
import { mkdirSync } from 'node:fs'

export const PRODUCT_NAME = 'uomure'
export const APP_ID = 'app.uomure.desktop'
export const LEGACY_PRODUCT_NAME = 'DeepSeek Bot'
export const LEGACY_ENGINE = 'deepseek-bot-engine'
export const LEGACY_ARTIFACT_PREFIX = 'DeepSeek-Bot'

/** CLI flags that keep throwaway Electron runs off the macOS login keychain. */
export const mockKeychainArgs = (platform = process.platform) => (platform === 'darwin' ? ['--use-mock-keychain'] : [])

/** Use uomure's own shell data folder; an installed DeepSeek Bot's folder is left alone. */
export function configureIdentity(app, { env = process.env, platform = process.platform, mkdir = mkdirSync } = {}) {
  const explicit = env.DS_BOT_SHELL_DATA
  const userData = explicit || app.getPath('userData')
  mkdir(userData, { recursive: true })
  app.setPath('userData', userData)
  app.setPath('sessionData', userData)
  // On macOS, an unpackaged run with an isolated shell directory (DS_BOT_SHELL_DATA) uses
  // the generic Electron binary against throwaway shell storage. Enabling Chromium's mock
  // keychain avoids SecurityAgent prompts against an installed DS Bot.app and never writes
  // a stale ACL entry to the login keychain, while keeping packaged installs and default
  // persistent shell directories on the real login keychain.
  if (platform === 'darwin' && !app.isPackaged && Boolean(explicit)) {
    if (!app.commandLine?.hasSwitch?.('use-mock-keychain')) app.commandLine?.appendSwitch('use-mock-keychain')
  }
  if (platform === 'win32') app.setAppUserModelId(APP_ID)
  return { userData }
}
