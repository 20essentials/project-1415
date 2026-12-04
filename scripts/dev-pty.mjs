import { spawn } from 'node-pty';

const command = process.platform === 'win32' ? 'cmd.exe' : 'bash';
const args = process.platform === 'win32'
  ? ['/c', 'npx wix dev --port 4321']
  : ['-lc', 'npx wix dev --port 4321'];

const child = spawn(command, args, {
  name: 'xterm-256color',
  cols: 120,
  rows: 30,
  cwd: process.cwd(),
  env: { ...process.env, TERM: 'xterm-256color' },
});

child.onData((data) => process.stdout.write(data));
child.onExit(({ exitCode }) => process.exit(exitCode));

process.stdin.on('data', (data) => child.write(data.toString()));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    child.kill(signal);
    process.exit(0);
  });
}
