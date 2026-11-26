// Development tools (the Lab log, the Lab tab and the developer web trigger) run only where the
// environment variable IL_DEV_TOOLS is "1". It is set on the development environment only
// (`forge variables set -e development IL_DEV_TOOLS 1`), so production stores nothing about unflagged items.

export const devToolsEnabled = (): boolean => process.env.IL_DEV_TOOLS === '1';
