export function parseArgs(argv: string[]): { toggle: boolean; hidden: boolean } {
  return { toggle: argv.includes('--toggle'), hidden: argv.includes('--hidden') }
}

export const X11_FLAG = '--ozone-platform=x11'

/** GNOME Wayland: clipboard capture only works under XWayland, and only with a real CLI flag (see docs/notes/linux-clipboard-capture.md). */
export function needsX11Relaunch(platform: NodeJS.Platform, env: NodeJS.ProcessEnv, argv: string[]): boolean {
  return platform === 'linux' && env.XDG_SESSION_TYPE === 'wayland' && !argv.includes(X11_FLAG)
}
