#!/usr/bin/env node
/**
 * Cross-platform helper for the Python CNN-LSTM service (Windows / macOS / Linux).
 *
 *   node scripts/ml.js setup              create ml_service/.venv and install requirements
 *   node scripts/ml.js train [--mode real] train the model (default: synthetic demo data)
 *   node scripts/ml.js serve              start the FastAPI inference service on :8000
 *   node scripts/ml.js test               run the Python test-suite
 *
 * The interpreter is taken from ML_PYTHON, else ml_service/.venv, else python3 / python / py.
 */
const { spawnSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const ML_DIR = path.join(ROOT, 'ml_service');
const IS_WIN = process.platform === 'win32';
const VENV_PY = IS_WIN
  ? path.join(ML_DIR, '.venv', 'Scripts', 'python.exe')
  : path.join(ML_DIR, '.venv', 'bin', 'python');

function works(cmd, args = []) {
  const r = spawnSync(cmd, [...args, '--version'], { encoding: 'utf8' });
  return r.status === 0;
}

function systemPython() {
  if (process.env.ML_PYTHON) return { cmd: process.env.ML_PYTHON, args: [] };
  for (const c of IS_WIN ? [['py', ['-3']], ['python', []], ['python3', []]] : [['python3', []], ['python', []]]) {
    if (works(c[0], c[1])) return { cmd: c[0], args: c[1] };
  }
  console.error('Python 3.10-3.12 was not found. Install it from https://www.python.org/downloads/ and retry.');
  process.exit(1);
}

function resolvePython() {
  if (process.env.ML_PYTHON) return { cmd: process.env.ML_PYTHON, args: [] };
  if (fs.existsSync(VENV_PY)) return { cmd: VENV_PY, args: [] };
  return systemPython();
}

function run(py, args, opts = {}) {
  const r = spawnSync(py.cmd, [...py.args, ...args], { cwd: ML_DIR, stdio: 'inherit', ...opts });
  if (r.status !== 0) process.exit(r.status || 1);
}

function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  switch (cmd) {
    case 'setup': {
      if (!fs.existsSync(VENV_PY)) {
        const sys = systemPython();
        console.log('Creating virtual environment ml_service/.venv ...');
        run(sys, ['-m', 'venv', '.venv']);
      }
      const py = { cmd: VENV_PY, args: [] };
      run(py, ['-m', 'pip', 'install', '--upgrade', 'pip']);
      run(py, ['-m', 'pip', 'install', '-r', 'requirements.txt']);
      console.log('ML environment ready. Next: npm run ml:train');
      break;
    }
    case 'train':
      run(resolvePython(), ['-m', 'ml_service.train', ...rest]);
      break;
    case 'serve': {
      const py = resolvePython();
      const child = spawn(py.cmd, [...py.args, '-m', 'ml_service.server', ...rest], { cwd: ML_DIR, stdio: 'inherit' });
      const stop = () => child.kill();
      process.on('SIGINT', stop);
      process.on('SIGTERM', stop);
      child.on('exit', (code) => process.exit(code || 0));
      break;
    }
    case 'test':
      run(resolvePython(), ['-m', 'pytest', '-q', ...rest]);
      break;
    default:
      console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(2, 11).join('\n'));
      process.exit(cmd ? 1 : 0);
  }
}

if (require.main === module) main();

module.exports = { resolvePython, ML_DIR };
