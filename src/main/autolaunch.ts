import { app } from 'electron'

/**
 * Wrapper around Electron's built-in `setLoginItemSettings`/`getLoginItemSettings`.
 * Per ARCHITECTURE.md, launching at login should start the app hidden
 * (tray-only) and pass `--hidden` so `src/main/index.ts` knows to skip
 * showing the window on startup.
 */

export function getAutoLaunch(): boolean {
  return app.getLoginItemSettings().openAtLogin
}

export function setAutoLaunch(enabled: boolean): void {
  app.setLoginItemSettings({
    openAtLogin: enabled,
    openAsHidden: true,
    args: enabled ? ['--hidden'] : []
  })
}
