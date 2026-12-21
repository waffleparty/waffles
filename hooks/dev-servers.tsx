import { atom, read, update } from 'claude-code'
import type { EngineInterface, On, RenderInput } from 'claude-code'

import { notStarted } from '../core/commands.ts'
import { findDevServers, formatDevServers, listDevServers, openUrl, POLL_MS, projectRoot } from '../core/dev-servers.ts'
import { hostOf } from './host'

// Claude Code itself listens on a port from the project dir; lsof names its
// binary by version (`2.1.310`), ps by `claude`.
const SELF = /^(claude|\d+\.\d+\.\d+)$/
const SERVERS = 'dev-servers'

const urls = atom({ plugin: 'waffles', key: 'urls' } as const, [])

function openServers($: EngineInterface, count: number) {
  return $.ui.open({ id: SERVERS, title: 'Dev servers', focus: true, closeOnEscape: true, rows: count + 2 })
}

// The module's one session.start hook calls this: the poll for servers listening from the project.
export async function startDevServers($: EngineInterface) {
  const root = await projectRoot(hostOf($))
  let isPolling = false
  // lsof could not start: the session has no dev servers' menu, says so once in the debug log, and asks no more.
  let isOff = false
  const poll = async () => {
    if (isPolling || isOff) return
    isPolling = true
    try {
      const found = await findDevServers(hostOf($), root, command => SELF.test(command))
      const prev = await read($, urls)
      if (found.join() !== prev.join()) await update($, urls, () => found)
    } catch (error) {
      isOff = true
      $.ui.log(`waffles: no dev servers' menu in this session: ${notStarted('lsof', error)}`, { to: 'debug' })
    } finally {
      isPolling = false
    }
  }

  void poll()
  $.clock.every(POLL_MS, () => void poll())
}

/** The footer's dev servers' menu, with its text for the plan outline item to measure; null with none running. */
export async function devServersItem($: EngineInterface, e: RenderInput<'SessionMode'>) {
  const list = await read($, urls)
  if (list.length === 0) return null
  const { Button, Text } = $.ui.resolve(e)
  return {
    text: `⎔ ${list.length}`,
    part: (
      <Button key="servers" label={`Dev servers: ${list.length}`} plain onPress={() => openServers($, list.length)}>
        <Text color="success">⎔</Text>
        <Text dimColor> {list.length}</Text>
      </Button>
    ),
  }
}

export function registerDevServers(on: On) {
  // The dev servers' menu: pressing one opens it in the browser.
  on('ui.render', { component: 'Pane', requestId: SERVERS }, async ($, e) => {
    const list = await read($, urls)
    const { Box, Button, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {list.length === 0 ? <Text dimColor>No dev servers are running.</Text> : null}
        {list.map((url, i) => (
          <Button
            key={url}
            label={url}
            plain
            hotkey={i < 9 ? String(i + 1) : undefined}
            autoFocus={i === 0 ? true : undefined}
            onPress={async () => {
              await openUrl(hostOf($), url)
              await $.ui.close({ id: SERVERS })
            }}
          />
        ))}
      </Box>
    )
  })

  // `/waffles:dev-server list` answers with a fresh look at the project's servers, with no model turn. Any
  // other arguments, or none, run the skill, which finds the apps and asks which to start. Where lsof can't
  // run, the skill answers `list` itself.
  on('command.run', { command: /(^|:)dev-server$/ }, async ($, e, next) => {
    if (e.args.trim().toLowerCase() !== 'list') return next(e)
    const servers = await projectRoot(hostOf($))
      .then(root => listDevServers(hostOf($), root, command => SELF.test(command)))
      .catch(() => null)
    return servers === null ? next(e) : { text: formatDevServers(servers) }
  })
}
