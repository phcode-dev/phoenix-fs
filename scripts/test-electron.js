#!/usr/bin/env node
/* eslint-env node */
/* eslint no-console: 0 */
// Cross platform (linux/mac/windows) electron test runner.
// Starts http-server on the test port, runs the electron test shell, and cleans up the server on exit.
// Any extra args are passed on to the electron app. Eg: node scripts/test-electron.js --quit-when-done

const { spawn } = require('child_process');
const net = require('net');
const path = require('path');

const PORT = 8081;
const ROOT = path.resolve(__dirname, '..');
const SERVER_START_TIMEOUT_MS = 30000;
const CLOSE_AFTER_EXIT_TIMEOUT_MS = 5000;

let serverProcess = null;
let electronProcess = null;

function isPortOpen(port) {
    return new Promise(resolve => {
        const socket = net.connect({ port, host: '127.0.0.1' });
        socket.setTimeout(1000);
        socket.once('connect', () => { socket.destroy(); resolve(true); });
        socket.once('timeout', () => { socket.destroy(); resolve(false); });
        socket.once('error', () => { resolve(false); });
    });
}

async function waitForPort(port, timeoutMs) {
    const startTime = Date.now();
    while (Date.now() - startTime < timeoutMs) {
        if (await isPortOpen(port)) {
            return true;
        }
        await new Promise(resolve => setTimeout(resolve, 200));
    }
    return false;
}

function stopServer() {
    if (serverProcess && serverProcess.exitCode === null) {
        console.log(`Stopping http-server (PID: ${serverProcess.pid})...`);
        serverProcess.kill();
    }
    serverProcess = null;
}

async function startServer() {
    if (await isPortOpen(PORT)) {
        console.log(`Port ${PORT} is already in use, assuming a test server is already running there.`);
        return;
    }
    const httpServerBin = require.resolve('http-server/bin/http-server', { paths: [ROOT] });
    serverProcess = spawn(process.execPath, [httpServerBin, '.', '-p', `${PORT}`, '-c-1', '-s'], {
        cwd: ROOT,
        stdio: ['ignore', 'ignore', 'inherit']
    });
    serverProcess.on('error', err => console.error('Failed to start http-server:', err));
    console.log(`Started http-server on port ${PORT} (PID: ${serverProcess.pid})`);
    if (!await waitForPort(PORT, SERVER_START_TIMEOUT_MS)) {
        throw new Error(`http-server did not start on port ${PORT} in ${SERVER_START_TIMEOUT_MS}ms`);
    }
}

function runElectron(args) {
    // requiring the electron package from node returns the path to the electron executable for this platform.
    const electronBinary = require(path.join(ROOT, 'src-electron', 'node_modules', 'electron'));
    return new Promise((resolve, reject) => {
        electronProcess = spawn(electronBinary, [path.join('src-electron', 'main.js'), ...args], {
            cwd: ROOT,
            stdio: 'inherit'
        });
        electronProcess.on('error', reject);
        electronProcess.on('close', (code, signal) => {
            electronProcess = null;
            if (signal) {
                console.error(`Electron was terminated with signal ${signal}`);
            }
            resolve(code === null ? 1 : code);
        });
        // `close` comes only after the output streams of electron are closed, which does not happen if a process
        // that electron started is still alive and holds them. So we do not wait for long after electron exits.
        electronProcess.on('exit', (code) => {
            setTimeout(() => {
                if (electronProcess) {
                    console.error(`Electron exited with code ${code}, but its output streams are still open ` +
                        `after ${CLOSE_AFTER_EXIT_TIMEOUT_MS}ms. Not waiting for them.`);
                    resolve(code === null ? 1 : code);
                }
            }, CLOSE_AFTER_EXIT_TIMEOUT_MS);
        });
    });
}

function terminate() {
    if (electronProcess) {
        electronProcess.kill();
    }
    stopServer();
}

process.on('SIGINT', () => { terminate(); process.exit(130); });
process.on('SIGTERM', () => { terminate(); process.exit(143); });

(async function main() {
    let exitCode = 1;
    try {
        await startServer();
        exitCode = await runElectron(process.argv.slice(2));
    } catch (err) {
        console.error(err);
    } finally {
        stopServer();
    }
    process.exit(exitCode);
}());
