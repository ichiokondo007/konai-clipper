export function parseArgs(argv: string[]): { toggle: boolean; hidden: boolean } {
  return { toggle: argv.includes('--toggle'), hidden: argv.includes('--hidden') }
}

export const X11_FLAG = '--ozone-platform=x11'

/** GNOME Wayland: clipboard capture only works under XWayland, and only with a real CLI flag (see docs/notes/linux-clipboard-capture.md). */
export function needsX11Relaunch(platform: NodeJS.Platform, env: NodeJS.ProcessEnv, argv: string[]): boolean {
  return platform === 'linux' && env.XDG_SESSION_TYPE === 'wayland' && !argv.includes(X11_FLAG)
}

/** Arguments for app.relaunch. Inside an AppImage process.execPath lives in a /tmp/.mount_* FUSE mount that vanishes
 *  when this process exits, so relaunch the AppImage file itself (argv[1..] are user args in both cases). */
export function relaunchSpec(argv: string[], env: NodeJS.ProcessEnv, execPath: string): { execPath: string; args: string[] } {
  return { execPath: env.APPIMAGE ?? execPath, args: [...argv.slice(1), X11_FLAG] }
}
