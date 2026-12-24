const { app, BrowserWindow } = require('electron');
const path = require('path');

const { registerAppIpcHandlers, terminateAllProcesses } = require('./main-app-ipc');
const { registerFsIpcHandlers } = require('./main-fs-ipc');
const { updateTrustStatus, cleanupTrust } = require('./ipc-security');

// Keep the test renderer running at full speed even if the window is hidden, occluded or not focused.
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-background-timer-throttling');

let mainWindow;

async function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            // tests are timing sensitive. Chromium throttles timers to 1/sec when the window is
            // in background/occluded (common in mac/windows CI and remote sessions), which times out tests.
            backgroundThrottling: false
        },
        icon: path.join(__dirname, 'icon.png')
    });

    const webContents = mainWindow.webContents;
    const webContentsId = webContents.id;

    // Set up trust tracking - evaluate on navigation
    webContents.on('did-navigate', () => {
        updateTrustStatus(webContents);
    });
    webContents.on('did-navigate-in-page', () => {
        updateTrustStatus(webContents);
    });

    mainWindow.on('closed', () => {
        cleanupTrust(webContentsId);
        mainWindow = null;
    });

    // Load the test page from the http-server
    await mainWindow.loadURL('http://localhost:8081/test/index.html');

    // Open DevTools for debugging
    mainWindow.webContents.openDevTools();
}

const SHUTDOWN_FORCE_EXIT_MS = 10000;

async function gracefulShutdown(exitCode = 0) {
    console.log('Initiating graceful shutdown...');
    // Failsafe: the shutdown once never finished in a CI windows runner after all the tests had passed, and the
    // job waited till its timeout. So we force the exit if the app is still alive after some time.
    setTimeout(() => {
        console.error(`Graceful shutdown did not finish in ${SHUTDOWN_FORCE_EXIT_MS}ms, forcing exit.`);
        process.exit(exitCode);
    }, SHUTDOWN_FORCE_EXIT_MS).unref();
    await terminateAllProcesses();
    app.exit(exitCode);
}

// Register all IPC handlers
registerAppIpcHandlers();
registerFsIpcHandlers();

// Handle quit request from renderer
app.on('quit-requested', (exitCode) => {
    gracefulShutdown(exitCode);
});

app.whenReady().then(async () => {
    await createWindow();
});

app.on('window-all-closed', () => {
    gracefulShutdown(0);
});

app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
    }
});

// Handle process termination signals
process.on('SIGINT', () => gracefulShutdown(0));
process.on('SIGTERM', () => gracefulShutdown(0));
