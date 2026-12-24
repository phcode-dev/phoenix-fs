const WebSocket = require('ws');
const fs = require("fs/promises");
const fsNormal = require("fs");
const path = require("path");
const os = require('os');
const { execFile } = require('child_process');
const chokidar = require('chokidar');
const ignore = require('ignore');
const crypto = require('crypto');

const IS_MACOS = os.platform() === 'darwin';
let debugMode = false;

/**
 * Converts a buffer to an `ArrayBuffer`.
 *
 * @param {Buffer} buf The buffer to convert
 * @return {ArrayBuffer} Converted buffer
 * @public
 */
function toArrayBuffer(buf) {
    if (buf.length === buf.buffer.byteLength) {
        return buf.buffer;
    }

    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length);
}

function generateRandomId(length = 20) {
    return crypto.randomBytes(Math.ceil(length / 2)).toString('hex').slice(0, length);
}

// ---- Windows drive letters ----
// fsutil reads the drive letters assigned in windows without touching the drives, so it cannot stall on a
// disconnected network drive or a sleeping disk. Probing the drive letters is only the fallback.
const WINDOWS_DRIVES_CACHE_MS = 5000;
// fsutil can be slow to start the first time in a slow or busy machine (Eg. at boot). So if it has not answered
// in the soft timeout, we start probing the drive letters and answer with whichever comes first. fsutil is not
// waited upon, but it is left running till the hard timeout and its response is cached for the next calls.
const FSUTIL_SOFT_TIMEOUT_MS = 2000;
const FSUTIL_HARD_TIMEOUT_MS = 20000;
// when probing, we answer with the drive letters that responded within this time. If none has responded by then,
// we wait for the first one that does, but never longer than the hard timeout.
const DRIVE_PROBE_TIMEOUT_MS = 2000;
const DRIVE_PROBE_HARD_TIMEOUT_MS = 20000;
let _windowsDrivesCache = null; // {drives: ['C', 'D'], time: <ms>} from the last successful fsutil call
let _fsutilInFlight = null; // promise of the fsutil call that is running now, if any

function _getWindowsDrivesWithFsutil() {
    return new Promise((resolve, reject) => {
        const fsutilPath = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'fsutil.exe');
        execFile(fsutilPath, ['fsinfo', 'drives'], {timeout: FSUTIL_HARD_TIMEOUT_MS, windowsHide: true}, (err, stdout) => {
            if (err) {
                reject(err);
                return;
            }
            // output is like `Drives: C:\ D:\ E:\`. The label is localized and some windows versions separate
            // the drives with null chars instead of spaces, so we just pick every `<letter>:\`
            const drives = [];
            for (const match of `${stdout}`.matchAll(/([A-Za-z]):\\/g)) {
                const letter = match[1].toUpperCase();
                if (!drives.includes(letter)) {
                    drives.push(letter);
                }
            }
            if (!drives.length) {
                reject(new Error(`Could not read drive letters from fsutil output: ${stdout}`));
                return;
            }
            resolve(drives.sort());
        });
    });
}

function _getWindowsDrivesByProbing() {
    return new Promise(resolve => {
        const found = [];
        let pending = 26, timedOut = false, done = false;
        function finish() {
            if (!done) {
                done = true;
                clearTimeout(timer);
                clearTimeout(hardTimer);
                resolve(found.slice().sort());
            }
        }
        const hardTimer = setTimeout(finish, DRIVE_PROBE_HARD_TIMEOUT_MS);
        // All letters are checked in parallel. A slow letter (Eg. a disconnected network drive) is left out.
        const timer = setTimeout(() => {
            timedOut = true;
            if (found.length) {
                finish();
            }
        }, DRIVE_PROBE_TIMEOUT_MS);
        for (let i = 65; i <= 90; i++) { // A-Z
            const letter = String.fromCharCode(i);
            fs.access(`${letter}:\\`).then(() => {
                if (!done) {
                    found.push(letter);
                }
            }, () => {
                // the drive doesn't exist or is not accessible
            }).then(() => {
                pending--;
                if (!pending || (timedOut && found.length)) {
                    finish();
                }
            });
        }
    });
}

// Runs fsutil and caches its response. Only one fsutil runs at a time, callers share the one in flight.
function _getWindowsDrivesWithFsutilCached() {
    if (!_fsutilInFlight) {
        _fsutilInFlight = _getWindowsDrivesWithFsutil().then(drives => {
            _windowsDrivesCache = {drives, time: Date.now()};
            return drives;
        }).finally(() => {
            _fsutilInFlight = null;
        });
        // it may fail after we stopped waiting for it at the soft timeout
        _fsutilInFlight.catch(() => {});
    }
    return _fsutilInFlight;
}

/**
 * Gets the windows drive letters as an array of upper case letters. Eg. ['C', 'D'].
 * The fsutil response is cached for up to 5 seconds.
 */
async function _getWindowsDriveLetters() {
    if (_windowsDrivesCache && (Date.now() - _windowsDrivesCache.time) < WINDOWS_DRIVES_CACHE_MS) {
        return [..._windowsDrivesCache.drives];
    }
    const fsutilPromise = _getWindowsDrivesWithFsutilCached();
    let softTimer, fsutilFailed = false;
    const softTimeout = new Promise(resolve => {
        softTimer = setTimeout(() => resolve(null), FSUTIL_SOFT_TIMEOUT_MS);
    });
    try {
        const drives = await Promise.race([fsutilPromise, softTimeout]);
        if (drives) {
            return [...drives];
        }
        console.error('fsutil is taking long to get windows drives, probing drive letters for now.');
    } catch (err) {
        fsutilFailed = true;
        console.error('Failed to get windows drives with fsutil, falling back to probing drive letters:', err);
    } finally {
        clearTimeout(softTimer);
    }
    const probePromise = _getWindowsDrivesByProbing();
    if (fsutilFailed) {
        return probePromise;
    }
    // fsutil is still running. Use its response if it lands before the probe is done.
    const drives = await Promise.race([probePromise, fsutilPromise.catch(() => probePromise)]);
    return [...drives];
}

const MOUNTVOL_TIMEOUT_MS = 10000;

/**
 * Lists the GUIDs of the volumes that have no drive letter and are not mounted into any folder, with
 * `mountvol`. Such volumes can only be reached with a volume GUID path: `\\?\Volume{GUID}\`.
 * mountvol prints each volume followed by its mount points, or by a (localized) message if it has none:
 *     \\?\Volume{5546ef49-64fd-4283-9665-20a241361d81}\
 *         C:\
 *     \\?\Volume{fec5e6ef-5d97-4c7f-bbd7-5e01dd707c28}\
 *         *** NO MOUNT POINTS ***
 * It works without elevation and took about 40ms.
 * @returns {Promise<string[]>} volume GUIDs without the braces
 */
function _getWindowsVolumesWithoutMountPoints() {
    return new Promise((resolve, reject) => {
        const mountvolPath = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'mountvol.exe');
        execFile(mountvolPath, [], {windowsHide: true, timeout: MOUNTVOL_TIMEOUT_MS}, (err, stdout) => {
            if (err) {
                reject(err);
                return;
            }
            const volumes = [];
            let currentVolume = null;
            for (const line of String(stdout).split(/\r?\n/)) {
                const volumeMatch = /^\s*\\\\\?\\Volume\{([0-9a-fA-F-]+)\}\\\s*$/.exec(line);
                if (volumeMatch) {
                    currentVolume = {guid: volumeMatch[1], hasMountPoint: false};
                    volumes.push(currentVolume);
                } else if (currentVolume && /^\s+[A-Za-z]:\\/.test(line)) {
                    currentVolume.hasMountPoint = true;
                }
            }
            resolve(volumes.filter(volume => !volume.hasMountPoint).map(volume => volume.guid));
        });
    });
}

function getWindowsDrives(callback) {
    _getWindowsDriveLetters()
        .then(drives => callback(null, drives))
        .catch(err => callback(err, null));
}

function isSubpath(parent, subPathToCheck) {
    const relative = path.relative(parent, subPathToCheck);
    const isSubdir = !!relative && !relative.startsWith('..') && !path.isAbsolute(relative);
    return isSubdir;
}

/**
 *
 * @param metadata {Object} Max size can be 4GB
 * @param bufferData {ArrayBuffer} [optional]
 * @return {ArrayBuffer}
 * @private
 */
function mergeMetadataAndArrayBuffer(metadata, bufferData) {
    bufferData = bufferData || new ArrayBuffer(0);
    if (typeof metadata !== 'object') {
        throw new Error("metadata should be an object, but was " + typeof metadata);
    }
    if (!(bufferData instanceof ArrayBuffer)) {
        throw new Error("Expected bufferData to be an instance of ArrayBuffer, but was " + typeof bufferData);
    }

    const metadataString = JSON.stringify(metadata);
    const metadataUint8Array = new TextEncoder().encode(metadataString);
    const metadataBuffer = metadataUint8Array.buffer;
    const sizePrefixLength = 4; // 4 bytes for a 32-bit integer

    if (metadataBuffer.byteLength > 4294000000) {
        throw new Error("metadata too large. Should be below 4,294MB, but was " + metadataBuffer.byteLength);
    }

    const concatenatedBuffer = new ArrayBuffer(sizePrefixLength + metadataBuffer.byteLength + bufferData.byteLength);
    const concatenatedUint8Array = new Uint8Array(concatenatedBuffer);

    // Write the length of metadataBuffer as a 32-bit integer
    new DataView(concatenatedBuffer).setUint32(0, metadataBuffer.byteLength, true);

    // Copy the metadataUint8Array and bufferData (if provided) to the concatenatedUint8Array
    concatenatedUint8Array.set(metadataUint8Array, sizePrefixLength);
    if (bufferData.byteLength > 0) {
        concatenatedUint8Array.set(new Uint8Array(bufferData), sizePrefixLength + metadataBuffer.byteLength);
    }

    return concatenatedBuffer;
}

function splitMetadataAndBuffer(concatenatedBuffer) {
    if(!(concatenatedBuffer instanceof ArrayBuffer)){
        throw new Error("Expected ArrayBuffer message from websocket");
    }
    const sizePrefixLength = 4;
    const buffer1Length = new DataView(concatenatedBuffer).getUint32(0, true); // Little endian

    const buffer1 = concatenatedBuffer.slice(sizePrefixLength, sizePrefixLength + buffer1Length);
    let buffer2;
    if (concatenatedBuffer.byteLength > sizePrefixLength + buffer1Length) {
        buffer2 = concatenatedBuffer.slice(sizePrefixLength + buffer1Length);
    }

    return {
        metadata: JSON.parse(new TextDecoder().decode(buffer1)),
        bufferData: buffer2
    };
}


const WS_COMMAND = {
    PING: "ping",
    RESPONSE: "response",
    EVENT: "event",
    LARGE_DATA_SOCKET_ANNOUNCE: "largeDataSock",
    CONTROL_SOCKET_ANNOUNCE: "controlSock",
    GET_WINDOWS_DRIVES: "getWinDrives",
    GET_WINDOWS_VOLUMES: "getWinVolumes",
    READ_DIR: "readDir",
    STAT: "stat",
    READ_BIN_FILE: "readBinFile",
    WRITE_BIN_FILE: "writeBinFile",
    MKDIR: "mkdir",
    RENAME: "rename",
    COPY: "copy",
    UNLINK: "unlink",
    WATCH: "watch",
    UNWATCH: "unwatch"
};

const LARGE_DATA_THRESHOLD = 2*1024*1024; // 2MB
// A map from socketGroupID to the actual data socket that is used for transporting large data only.
// binary data larger than 2MB is considered large data and we will try to send it through a large data web socket if present.
// a client typically makes 2 websockets, one for small data and another for large data transport.
// so large file transfers wont put pressure on the websocket.
const largeDataSocketMap = {},
    controlSocketMap = {};

function _getResponse(originalMetadata, data = null) {
    return {
        originalCommand: originalMetadata.commandCode,
        commandCode: WS_COMMAND.RESPONSE,
        commandId: originalMetadata.commandId,
        socketGroupID: originalMetadata.socketGroupID,
        error: originalMetadata.error,
        data
    }
}

/**
 *
 * @param ws
 * @param metadata
 * @param dataObjectToSend
 * @param dataBuffer {ArrayBuffer}
 * @private
 */
function _sendResponse(ws, metadata, dataObjectToSend = null, dataBuffer = new ArrayBuffer(0)) {
    const response = _getResponse(metadata, dataObjectToSend);
    let socketToUse = ws, largeDataSocket = largeDataSocketMap[metadata.socketGroupID];
    if(dataBuffer && dataBuffer.byteLength > LARGE_DATA_THRESHOLD && largeDataSocket) {
        socketToUse = largeDataSocket;
    }
    socketToUse.send(mergeMetadataAndArrayBuffer(response, dataBuffer));
}

function _sendEvent(defaultWS, socketGroupID, eventEmitterID, eventName, dataObjectToSend = null, dataBuffer = new ArrayBuffer(0)) {
    const response = {
        eventEmitterID,
        eventName,
        commandCode: WS_COMMAND.EVENT,
        socketGroupID,
        data: dataObjectToSend
    };
    let socketToUse = controlSocketMap[socketGroupID], largeDataSocket = largeDataSocketMap[socketGroupID];
    if(dataBuffer && dataBuffer.byteLength > LARGE_DATA_THRESHOLD && largeDataSocket) {
        socketToUse = largeDataSocket;
    }
    if(!socketToUse){
        socketToUse = defaultWS;
    }
    socketToUse.send(mergeMetadataAndArrayBuffer(response, dataBuffer));
}

function _getStat(fullPath) {
    return new Promise((resolve, reject) => {
        fs.stat(fullPath)
            .then((stat)=>{
                const isOwnerReadOnly = (stat.mode & fs.constants.S_IWUSR) === 0;
                resolve({
                    dev: stat.dev,
                    isFile: stat.isFile(),
                    isDirectory: stat.isDirectory(),
                    isSymbolicLink: stat.isSymbolicLink(),
                    size: stat.size,
                    nlink: stat.nlink,
                    // Unix timestamp MS Numbers
                    atimeMs: stat.atimeMs,
                    mtimeMs: stat.mtimeMs,
                    ctimeMs: stat.ctimeMs,
                    mode: stat.mode,
                    readonly: isOwnerReadOnly,
                    name: path.basename(fullPath)
                });
            })
            .catch(reject);
    });
}

/**
 * A stat that never rejects
 * @param fullPath
 * @return {Promise<unknown>}
 * @private
 */
function _resolvingStat(fullPath) {
    return new Promise((resolve, reject) => {
        fs.stat(fullPath)
            .then(resolve)
            .catch( (err) => {
                if(err && err.code === "ENOENT"){
                    resolve(null);
                    return;
                }
                reject(err);
            });
    });
}

async function _copyFile(srcFile, dst) {
    let dstStat = await _resolvingStat(dst);
    if(!dstStat){
        let parentDir= path.dirname(dst);
        let dstFileName= path.basename(dst);
        dstStat = await _resolvingStat(parentDir);
        if(dstStat && dstStat.isDirectory()){
            let dstFilePath = path.join(parentDir, dstFileName);
            await fs.copyFile(srcFile, dstFilePath);
            return dstFilePath;
        } else {
            const error = new Error(`_copyFile Cannot create file: ${dst} as parent dir ${parentDir} is file`);
            error.code = 'ENOTDIR';
            throw error;
        }
    }

    let srcFileName= path.basename(srcFile);
    if(dstStat && dstStat.isDirectory()){
        let dstFilePath = path.join(dst, srcFileName);
        await fs.copyFile(srcFile, dstFilePath);
        return dstFilePath;
    } else if(dstStat && dstStat.isFile()){
        const error = new Error(`_copyFile Destination file already exists: ${dst}`);
        error.code = 'EEXIST';
        throw error;
    } else {
        const error = new Error(`_copyFile Cannot copy file, unknown destination: ${srcFile} to ${dst}`);
        error.code = 'EIO';
        throw error;
    }
}

async function _copyFolder(srcFolder, dst) {
    let dstStat = await _resolvingStat(dst);
    if(dstStat && dstStat.isFile()){
        const error = new Error(`Destination file already exists: ${dst}`);
        error.code = 'EEXIST';
        throw error;
    } else if(dstStat && dstStat.isDirectory()){
        let destSubFolderPath= path.join(dst, path.basename(srcFolder));
        dstStat = await _resolvingStat(destSubFolderPath);
        if(dstStat){
            const error = new Error(`Destination folder already exists: ${destSubFolderPath}`);
            error.code = 'EEXIST';
            throw error;
        }
        await fs.cp(srcFolder, destSubFolderPath, { recursive: true });
        return destSubFolderPath;
    } else {
        await fs.cp(srcFolder, dst, { recursive: true });
        return dst;
    }
}

async function _copy(ws, metadata) {
    const src = metadata.data.src,
        dst = metadata.data.dst;
    try {
        let srcStat = await _resolvingStat(src);
        if(!srcStat){
            const error = new Error(`Failed to copy ${src} to ${dst}, src does not exist.`);
            error.code = 'ENOENT';
            _reportError(ws, metadata, error)
            return;
        }
        if (srcStat.isFile()) {
            let copiedPath = await _copyFile(src, dst);
            _sendResponse(ws, metadata, {copiedPath});
        } else if (srcStat.isDirectory()) {
            let copiedPath = await _copyFolder(src, dst);
            _sendResponse(ws, metadata, {copiedPath});
        }
    } catch (err) {
        _reportError(ws, metadata, err, `Failed to copy file at path ${src} to ${dst}`);
    }
}

function _reportError(ws, metadata, err= { }, defaultMessage = "Operation failed! ") {
    metadata.error = {
        message: err.message || defaultMessage,
        code: err.code || "EIO",
        nodeStack: err.stack
    };
    _sendResponse(ws, metadata);
}

/**
 * The name and type of a directory entry for `readdir` with `withFileTypes`. The type comes from the directory
 * listing itself, so nothing else is read for the entry. Only for a symbolic link, we read what it points to, so
 * that a link to a directory can be used as a directory. A link whose target cannot be read is neither.
 * @param {string} dirPath
 * @param {fs.Dirent} dirent
 * @returns {Promise<{name: string, isFile: boolean, isDirectory: boolean, isSymbolicLink: boolean}>}
 */
function _getDirentType(dirPath, dirent) {
    const entryType = {
        name: dirent.name,
        isFile: dirent.isFile(),
        isDirectory: dirent.isDirectory(),
        isSymbolicLink: dirent.isSymbolicLink()
    };
    if (!entryType.isSymbolicLink) {
        return Promise.resolve(entryType);
    }
    return fs.stat(path.join(dirPath, dirent.name))
        .then(targetStat => {
            entryType.isFile = targetStat.isFile();
            entryType.isDirectory = targetStat.isDirectory();
            return entryType;
        })
        .catch(() => entryType);
}

function _readDir(ws, metadata) {
    const fullPath = metadata.data.path,
        options = metadata.data.options || {};
    // withFileStats: full stats of each entry. withFileTypes: only the name and type of each entry, as given by the
    // directory listing itself(like node). Neither: only the names. withFileStats wins if both are given.
    const withFileStats = !!options.withFileStats;
    const withFileTypes = !withFileStats && !!options.withFileTypes;
    delete options.withFileStats;
    options.withFileTypes = withFileStats || withFileTypes;

    fs.readdir(fullPath, options)
        .then(contents=>{
            if(withFileTypes){
                Promise.all(contents.map(dirent => _getDirentType(fullPath, dirent)))
                    .then(contentTypes => {
                        _sendResponse(ws, metadata, {contentTypes});
                    })
                    .catch((err)=>_reportError(ws, metadata, err, `Cannot readdir ${fullPath}`));
            } else if(withFileStats){
                let statPromises = [];
                for(let dirent of contents) {
                    const contentPath = path.join(fullPath, dirent.name);
                    if(!IS_MACOS || (IS_MACOS && contentPath !== '/.VolumeIcon.icns')) { // in mac, this file in the root fs is not accessible.
                        // An entry that is listed, but cannot be read(Eg. `pagefile.sys` in windows, or no
                        // permission), should not fail the whole listing. It is listed with the type that the
                        // directory listing gave and no details.
                        statPromises.push(_getStat(contentPath).catch(() => {
                            return {
                                dev: 0,
                                isFile: !dirent.isDirectory(),
                                isDirectory: dirent.isDirectory(),
                                isSymbolicLink: false,
                                size: 0,
                                name: dirent.name
                            };
                        }));
                    }
                }
                Promise.all(statPromises)
                    .then(contentStats =>{
                        _sendResponse(ws, metadata, {contentStats});
                    })
                    .catch((err)=>_reportError(ws, metadata, err, `Cannot readdir ${fullPath}`));
            } else {
                _sendResponse(ws, metadata, {contents});
            }
        }).catch((err)=>_reportError(ws, metadata, err, `Cannot readdir ${fullPath}`));
}

function _stat(ws, metadata) {
    const fullPath = metadata.data.path;
    _getStat(fullPath)
        .then(stat=>{
            _sendResponse(ws, metadata, {stat});
        }).catch((err)=>_reportError(ws, metadata, err, `Failed to get stat for ${fullPath}`));
}

function _readBinaryFile(ws, metadata) {
    const fullPath = metadata.data.path;
    // fs.promises.readFile is 40% slower than fs.readFile Though we noted only minor variations is our test
    // but fsNormal.readFile was faster most of the time though only by 10's of MS.
    // Leaving no quick fix performance on the table, so we moved to this impl.
    // https://github.com/nodejs/node/issues/37583
    fsNormal.readFile(fullPath, (err, data)=>{
        if(err) {
            _reportError(ws, metadata, err, `Failed to read file at path ${fullPath}`);
            return;
        }
        _sendResponse(ws, metadata, {}, toArrayBuffer(data));
    });
}

/**
 *
 * @param ws
 * @param metadata
 * @param dataBuffer {ArrayBuffer}
 * @private
 */
function _writeBinaryFile(ws, metadata, dataBuffer) {
    const fullPath = metadata.data.path,
        mode = metadata.data.mode,
        flag = metadata.data.flag;
    dataBuffer = dataBuffer || new ArrayBuffer(0);
    fs.writeFile(fullPath, Buffer.from(dataBuffer), {mode, flag})
        .then( ()=> {
            _sendResponse(ws, metadata);
        }).catch((err)=>_reportError(ws, metadata, err, `Failed to write file at path ${fullPath}`));
}

function _mkdir(ws, metadata) {
    const fullPath = metadata.data.path,
        recursive = metadata.data.recursive,
        mode = metadata.data.mode;
    fs.mkdir(fullPath, {recursive, mode})
        .then( ()=> {
            _sendResponse(ws, metadata);
        }).catch((err)=>_reportError(ws, metadata, err, `Failed to mkdir at path ${fullPath}`));
}

function _rename(ws, metadata) {
    const oldPath = metadata.data.oldPath,
        newPath = metadata.data.newPath;
    fs.rename(oldPath, newPath)
        .then( ()=> {
            _sendResponse(ws, metadata);
        }).catch((err)=>_reportError(ws, metadata, err, `Failed to rename file at path ${oldPath} to ${newPath}`));
}

function _unlink(ws, metadata) {
    const fullPath = metadata.data.path;
    fs.rm(fullPath, {recursive: true})
        .then( ()=> {
            _sendResponse(ws, metadata);
        }).catch((err)=>_reportError(ws, metadata, err, `Failed to unlink path ${fullPath}`));
}

// eventEmitterID to watcher
const watchersMap = {};
// The chokidar backends to watch with, in the order they are tried. See `_watch`.
// The polling backend of chokidar reads the stats of every file at an interval, which is too costly for large
// folders. So it is never used on its own, only if the caller asks for it with the `usePolling` watch option.
const WATCH_BACKEND_DEFAULT = 'auto',
    WATCH_BACKEND_NATIVE = 'native',
    WATCH_BACKEND_POLLING = 'polling';
const WATCH_BACKENDS = [WATCH_BACKEND_DEFAULT, WATCH_BACKEND_NATIVE];
const WATCH_BACKENDS_POLLING = [WATCH_BACKEND_POLLING];
const WATCH_POLLING_INTERVAL_MS = 2000;

function _watch(ws, metadata) {
    const fullPathToWatch = metadata.data.path,
        // contents of a gitIgnore file as text. The given path is used as the base path for gitIgnore
        gitIgnorePaths = metadata.data.gitIgnorePaths,
        persistent = metadata.data.persistent || true,
        ignoreInitial = metadata.data.ignoreInitial || true,
        watchBackends = metadata.data.usePolling ? WATCH_BACKENDS_POLLING : WATCH_BACKENDS,
        pollingInterval = metadata.data.pollingInterval > 0 ? metadata.data.pollingInterval : WATCH_POLLING_INTERVAL_MS,
        socketGroupID = ws.socketGroupID;
    try{
        const gitignore = ignore().add(gitIgnorePaths);
        const isWatchingUNCPath = process.platform === 'win32' && fullPathToWatch.startsWith('\\\\');

        // Filter function to integrate with chokidar
        function isIgnored(pathToFilter) {
            pathToFilter = path.normalize(pathToFilter);
            if(isWatchingUNCPath && pathToFilter.startsWith('\\') && !pathToFilter.startsWith('\\\\')) {
                // chokidar drops one of the two leading slashes of windows network share(UNC) paths when it
                // calls the ignored function. Eg. `\\server\share\dir` comes in as `/server/share/dir`.
                pathToFilter = path.normalize(`\\${pathToFilter}`);
            }
            if(fullPathToWatch === pathToFilter) {
                // if we are watching a file directly given file name, we don't run it though gitignore.
                // also we cant get relative path of gitignore with respect to a file as root.
                return false;
            }
            if(!isSubpath(fullPathToWatch, pathToFilter)) {
                // Do not watch if the path given is not a subpath of our watched path.
                // if we are watching a file directly given file name, Then we get an isignored call for the parent
                // dir from chokidar.
                console.log(`PhoenixFS: Watching: ${fullPathToWatch} Filtered path: ${pathToFilter}`);
                return true;
            }
            const relativePath = path.relative(fullPathToWatch, pathToFilter);
            if(relativePath && gitignore.ignores(relativePath)){
                debugMode && console.log("PhoenixFS: gitignore ignored watch gitIgnore path: ", pathToFilter, "rel: ",relativePath);
                return true;
            } else {
                return false;
            }
        }

        let readySent = false;
        const eventEmitterID = generateRandomId();
        const watchEvents = ['add', 'change', 'unlink', 'addDir', 'unlinkDir'];
        // chokidar uses a single recursive watch for the whole tree in macOS and Windows if no `depth` limit is set,
        // so we do not set one. A recursive watch needs only one handle and, in Windows, it does not block the
        // rename of the folders inside the watched folder. Some file systems cannot be watched that way
        // (Eg. some windows network shares fail with an `UNKNOWN` error). If a watch fails to start, we try the
        // next backend in WATCH_BACKENDS: `native` watches each directory separately. If that fails too, the
        // watch fails with the error. The caller can then watch with the `usePolling` option.
        function _startWatcher(backendIndex) {
            const backend = watchBackends[backendIndex];
            const watchOptions = {
                persistent,
                ignoreInitial,
                ignorePermissionErrors: true,
                ignored: path => isIgnored(path)
            };
            if(backend !== WATCH_BACKEND_DEFAULT) {
                watchOptions.backend = backend;
            }
            if(backend === WATCH_BACKEND_POLLING) {
                watchOptions.pollingInterval = pollingInterval;
                watchOptions.pollingBinaryInterval = pollingInterval;
            }
            const watcher = chokidar.watch(fullPathToWatch, watchOptions);
            let retried = false;
            watcher.eventEmitterID = eventEmitterID;
            watchersMap[eventEmitterID] = watcher;
            watcher.on('ready', () => {
                if(readySent || retried){
                    return;
                }
                readySent = true;
                _sendResponse(ws, metadata, {eventEmitterID});
            });
            watcher.on('error', (err) => {
                if(readySent){
                    console.error(err);
                    return;
                }
                if(retried) {
                    return;
                }
                const nextBackend = watchBackends[backendIndex + 1];
                if(nextBackend) {
                    retried = true;
                    console.error("PhoenixFS: watch failed to start, trying the next watch backend:",
                        backend, nextBackend, fullPathToWatch, err);
                    watcher.close().catch(console.error).then(() => {
                        if(watchersMap[eventEmitterID] === watcher) {
                            _startWatcher(backendIndex + 1);
                        }
                    });
                    return;
                }
                readySent = true;
                delete watchersMap[eventEmitterID];
                watcher.close().catch(console.error);
                _reportError(ws, metadata, err, `Error while watching path ${fullPathToWatch}`);
            });
            for(let watchEvent of watchEvents){
                watcher.on(watchEvent, (path) => {
                    if(retried) {
                        return;
                    }
                    _sendEvent(ws, socketGroupID, eventEmitterID,watchEvent, {path});
                });
            }
        }
        _startWatcher(0);
    } catch (err) {
        _reportError(ws, metadata, err, `Failed to watch path ${fullPathToWatch}`);
    }
}

function _unwatch(ws, metadata) {
    const eventEmitterID = metadata.data.eventEmitterID;
    const watcher = watchersMap[eventEmitterID];
    if(!watcher) {
        _reportError(ws, metadata, new Error("Couldnt unwatch, no such watcher for eventEmitterID: "+ eventEmitterID));
        return;
    }
    delete watchersMap[eventEmitterID];
    watcher.close()
        .then(() => {
            _sendResponse(ws, metadata, {eventEmitterID});
        }).catch(err=>{
            _reportError(ws, metadata, err, `Failed to unwatch watcher for eventEmitterID ${eventEmitterID}`);
        });
}

function processWSCommand(ws, metadata, dataBuffer) {
    try{
        switch (metadata.commandCode) {
        case WS_COMMAND.PING: _sendResponse(ws, metadata, metadata.data, dataBuffer); return;
        case WS_COMMAND.GET_WINDOWS_DRIVES:
            getWindowsDrives((error, drives)=>{
                if(error) {
                    metadata.error = error.message || "Cannot read windows drive letters.";
                }
                _sendResponse(ws, metadata, {drives}, dataBuffer);
            });
            return;
        case WS_COMMAND.GET_WINDOWS_VOLUMES:
            (process.platform === 'win32' ? _getWindowsVolumesWithoutMountPoints() : Promise.resolve([]))
                .then(volumes => {
                    _sendResponse(ws, metadata, {volumes}, dataBuffer);
                })
                .catch(error => {
                    metadata.error = error.message || "Cannot read windows volumes.";
                    _sendResponse(ws, metadata, {volumes: []}, dataBuffer);
                });
            return;
        case WS_COMMAND.READ_DIR:
            _readDir(ws, metadata);
            return;
        case WS_COMMAND.STAT:
            _stat(ws, metadata);
            return;
        case WS_COMMAND.READ_BIN_FILE:
            _readBinaryFile(ws, metadata);
            return;
        case WS_COMMAND.WRITE_BIN_FILE:
            _writeBinaryFile(ws, metadata, dataBuffer);
            return;
        case WS_COMMAND.MKDIR:
            _mkdir(ws, metadata);
            return;
        case WS_COMMAND.RENAME:
            _rename(ws, metadata);
            return;
        case WS_COMMAND.COPY:
            _copy(ws, metadata);
            return;
        case WS_COMMAND.UNLINK:
            _unlink(ws, metadata);
            return;
        case WS_COMMAND.WATCH:
            _watch(ws, metadata);
            return;
        case WS_COMMAND.UNWATCH:
            _unwatch(ws, metadata);
            return;
        case WS_COMMAND.LARGE_DATA_SOCKET_ANNOUNCE:
            console.log("PhoenixFS: Large Data Transfer Socket established, socket Group: ", metadata.socketGroupID);
            ws.isLargeData = true;
            ws.socketGroupID = metadata.socketGroupID;
            largeDataSocketMap[metadata.socketGroupID] = ws;
            _sendResponse(ws, metadata, {}, dataBuffer);
            return;
        case WS_COMMAND.CONTROL_SOCKET_ANNOUNCE:
            console.log("PhoenixFS: Control Socket established, socket Group:", metadata.socketGroupID);
            ws.isLargeData = false;
            ws.socketGroupID = metadata.socketGroupID;
            controlSocketMap[metadata.socketGroupID] = ws;
            _sendResponse(ws, metadata, {}, dataBuffer);
            return;
        default: console.error("unknown command: "+ metadata);
        }
    } catch (e) {
        console.error(e);
    }
}

function processWebSocketMessage(ws, message) {
    const {metadata, bufferData} = splitMetadataAndBuffer(message);
    processWSCommand(ws, metadata, bufferData);
}

function CreatePhoenixFsServer(server, wssPath = "/phoenixFS") {
    // Create a WebSocket server by passing the HTTP server instance to WebSocket.Server
    const wss = new WebSocket.Server({
        noServer: true,
        perMessageDeflate: false, // dont compress to improve performance and since we are on localhost.
        maxPayload: 2048 * 1024 * 1024 // 2GB Max message payload size
    });

    server.on('upgrade', (request, socket, head) => {
        const pathname = new URL(request.url, `http://${request.headers.host}`).pathname;
        if (pathname === wssPath) {
            wss.handleUpgrade(request, socket, head, (ws) => {
                wss.emit('connection', ws, request);
            });
        } else {
            // Not handling the upgrade here. Let the next listener deal with it.
        }
    });

    // Set up a connection listener
    wss.on('connection', (ws) => {
        console.log('PhoenixFS: Websocket Client connected');
        ws.binaryType = 'arraybuffer';

        // Listen for messages from the client
        ws.on('message', (message) => {
            debugMode && console.log(`PhoenixFS: Received message ${message} of size: ${message.byteLength}, type: ${typeof message}, isArrayBuffer: ${message instanceof ArrayBuffer}, isBuffer: ${Buffer.isBuffer(message)}`);
            processWebSocketMessage(ws, message);
        });

        ws.on('error', console.error);

        // Handle disconnection
        ws.on('close', () => {
            if(ws.isLargeData && ws.socketGroupID && largeDataSocketMap[ws.socketGroupID] === ws){
                delete largeDataSocketMap[ws.socketGroupID];
                console.log('PhoenixFS: Websocket Client disconnected: Large data Socket');
            } else if(!ws.isLargeData && ws.socketGroupID && controlSocketMap[ws.socketGroupID] === ws){
                delete controlSocketMap[ws.socketGroupID];
                console.log('PhoenixFS: Websocket Client disconnected: control Socket');
            }
        });
    });
}

function setDebugMode(isDebug) {
    debugMode = isDebug;
}

exports.setDebugMode = setDebugMode;
exports.CreatePhoenixFsServer = CreatePhoenixFsServer;
