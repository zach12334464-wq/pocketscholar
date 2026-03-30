const { spawn } = require('child_process');
const os = require('os');

const useTunnel = process.argv.includes('--tunnel');
const hostMode = useTunnel ? 'tunnel' : 'lan';

function getLanAddress() {
  const interfaces = os.networkInterfaces();

  for (const entries of Object.values(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal) {
        return entry.address;
      }
    }
  }

  return null;
}

const lanAddress = getLanAddress();

if (!useTunnel && !lanAddress) {
  console.error('Could not find a LAN IPv4 address. Make sure Wi-Fi is connected, then try again.');
  process.exit(1);
}

if (useTunnel) {
  console.log('Using Expo tunnel mode for Expo Go.');
} else {
  console.log(`Using LAN IP ${lanAddress} for Expo Go.`);
}

const env = Object.fromEntries(Object.entries(process.env).filter(([, value]) => value != null));

const child = spawn(
  process.platform === 'win32' ? 'cmd.exe' : 'npx',
  process.platform === 'win32'
    ? ['/d', '/s', '/c', `npx expo start --host ${hostMode}`]
    : ['expo', 'start', '--host', hostMode],
  {
    stdio: 'inherit',
    shell: false,
    env: {
      ...env,
      EXPO_NO_DEPENDENCY_VALIDATION: '1',
      ...(useTunnel ? {} : { REACT_NATIVE_PACKAGER_HOSTNAME: lanAddress }),
    },
  }
);

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }

  process.exit(code ?? 0);
});
