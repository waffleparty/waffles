import { expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'

const MODES = { plugin: 'waffles', component: 'SessionMode' } as const
const PANE = { plugin: 'waffles', component: 'Pane', surface: 'terminal', requestId: 'dev-servers' } as const
const paneProps = { title: 'Dev servers', isFocused: true, bodyColumns: 60, placement: 'inline' } as never

const SERVERS = ['http://localhost:4000', 'http://localhost:8080']

function seedServers(on: On) {
  on('state.get', ($, e, next) =>
    e.key === 'urls' ? { value: { value: SERVERS, version: 1 } } : next(e),
  )
}

const MARK = ['●', ' production', ' · ']

test('running dev servers show as a menu ahead of the effort', async ($, on) => {
  seedServers(on)

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...MODES, surface, props: { modes: [] } })

    expect((await ui.findAll({ type: 'Text' })).map(t => t.text)).toEqual([...MARK, '⎔', ' 2', ' · ', 'effort: auto'])
    await ui.unmount()
  }
})

test('with no dev server the footer has no menu', async ($, on) => {
  const ui = await $.ui.mount({ ...MODES, surface: 'terminal', props: { modes: [] } })

  expect(await ui.find({ type: 'Button' })).toBeFalsy()
  await ui.unmount()
})

for (const [os, opener] of [['Darwin', 'open'], ['Linux', 'xdg-open']] as const) {
test(`the dev servers menu opens the picked URL with ${opener} on ${os} and closes`, async ($, on) => {
  seedServers(on)
  const ran: string[][] = []
  const opened: unknown[] = []
  const closed: string[] = []
  on('ui.open', ($, e) => (opened.push(e), { value: { isPlaced: true } }) as never)
  on('process.run', ($, e) => (ran.push([...e.argv]), { value: { exitCode: 0, stdout: e.argv[0] === 'uname' ? `${os}\n` : '', stderr: '' } }) as never)
  on('ui.close', ($, e) => (closed.push(e.id), { value: undefined }) as never)

  const footer = await $.ui.mount({ ...MODES, surface: 'terminal', props: { modes: [] } })
  await footer.press({ key: 'servers' })
  await footer.unmount()
  expect(opened).toEqual([expect.objectContaining({ id: 'dev-servers', focus: true, closeOnEscape: true })])

  const pane = await $.ui.mount({ ...PANE, props: paneProps })
  expect((await pane.findAll({ type: 'Button' })).map(b => b.text)).toEqual(SERVERS)
  await pane.press({ key: 'http://localhost:8080' })
  await pane.unmount()

  expect(ran).toContainEqual([opener, 'http://localhost:8080'])
  expect(closed).toEqual(['dev-servers'])
})
}

// lsof's answers for 3 listeners: 2 run from the project at /repo, 1 from another folder.
const LISTENERS = 'p100\ncnode\nf20\nn*:3000\np200\ncpython3\nf5\nn127.0.0.1:8000\np300\ncnode\nf6\nn*:9999\n'
const CWDS = 'p100\nfcwd\nn/repo/apps/web\np200\nfcwd\nn/repo\np300\nfcwd\nn/elsewhere\n'

// The project at /repo, with lsof answering `listeners` and `cwds`, or failing when they are null.
function seedProject(on: On, listeners: string | null, cwds = '') {
  on('fs.stat', ($, e) => ({ value: { kind: 'dir', size: 0, mtimeMs: 0, isLink: false, realPath: e.path } }) as never)
  on('process.run', ($, e) => {
    const [cmd, ...args] = e.argv
    if (cmd === 'git') return { value: { exitCode: 0, stdout: '/repo\n', stderr: '' } } as never
    if (cmd !== 'lsof') return { value: { exitCode: 127, stdout: '', stderr: '' } } as never
    if (listeners === null) throw new Error('lsof: not found')
    return { value: { exitCode: 0, stdout: args.includes('cwd') ? cwds : listeners, stderr: '' } } as never
  })
}

function seedSkill(on: On) {
  const runs: string[] = []
  on('command.run', ($, e) => (runs.push(e.args), { text: 'skill' }))
  return runs
}

test('/waffles:dev-server list answers with a table of the project\'s servers, without the skill', async ($, on) => {
  seedProject(on, LISTENERS, CWDS)
  const runs = seedSkill(on)

  const r = await $.command.run({ command: 'waffles:dev-server', args: 'list' })

  expect(r.text).toBe([
    'Dev servers running for this project:',
    'App       URL                    Process',
    'apps/web  http://localhost:3000  node',
    '.         http://localhost:8000  python3',
  ].join('\n'))
  expect(runs).toEqual([])
})

test('/waffles:dev-server list says so when no server runs', async ($, on) => {
  seedProject(on, '')
  const runs = seedSkill(on)

  expect((await $.command.run({ command: 'waffles:dev-server', args: ' list ' })).text).toBe('No dev servers are running for this project.')
  expect(runs).toEqual([])
})

test('/waffles:dev-server list runs the skill when lsof cannot run', async ($, on) => {
  seedProject(on, null)
  const runs = seedSkill(on)

  expect((await $.command.run({ command: 'waffles:dev-server', args: 'list' })).text).toBe('skill')
  expect(runs).toEqual(['list'])
})

for (const args of ['', 'start', 'web', 'start web api']) {
  test(`/waffles:dev-server ${args || 'with no arguments'} runs the skill while servers run`, async ($, on) => {
    seedServers(on)
    seedProject(on, LISTENERS, CWDS)
    const runs = seedSkill(on)

    expect((await $.command.run({ command: 'waffles:dev-server', args })).text).toBe('skill')
    expect(runs).toEqual([args])
  })
}
