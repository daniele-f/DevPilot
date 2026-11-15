// Raw console input prevents cmd.exe from receiving Ctrl+C and displaying its
// own batch-job prompt, whose default answer cannot be configured.
export function installShutdownPrompt({ input = process.stdin, output = process.stdout, onConfirm }) {
  if (!input.isTTY || typeof input.setRawMode !== 'function') return () => {};
  const wasRaw = !!input.isRaw, wasPaused = input.isPaused();
  let asking = false, confirmed = false;
  const prompt = () => output.write('\r\nClose DevPilot and this window? [Y/n] ');
  const receive = chunk => {
    for (const key of chunk.toString()) {
      if (confirmed) return;
      if (key === '\x03') {
        asking = true;
        prompt();
      } else if (asking && /[yY\r\n]/.test(key)) {
        confirmed = true;
        output.write('\r\nStopping DevPilot...\r\n');
        onConfirm();
      } else if (asking && /[nN]/.test(key)) {
        asking = false;
        output.write('N\r\nDevPilot is still running.\r\n');
      } else if (asking) {
        prompt();
      }
    }
  };
  input.setRawMode(true);
  input.on('data', receive);
  input.resume();
  return () => {
    input.off('data', receive);
    input.setRawMode(wasRaw);
    if (wasPaused) input.pause();
  };
}
