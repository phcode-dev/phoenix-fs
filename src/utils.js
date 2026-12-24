/*
 * GNU AGPL-3.0 License
 *
 * Copyright (c) 2021 - present core.ai . All rights reserved.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU Affero General Public License as published by the Free
 * Software Foundation, either version 3 of the License, or (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY;
 * without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.
 * See the GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License along
 * with this program. If not, see https://opensource.org/licenses/AGPL-3.0.
 *
 */
/*global globalObject*/
// jshint ignore: start
/*eslint no-console: 0*/
/*eslint strict: ["error", "global"]*/

import {Errors} from "./errno";

const {Constants} = require('./constants');
import * as iconv from 'iconv-lite';

const TAURI_PATH_PREFIX = Constants.TAURI_ROOT+ '/';
const IS_WINDOWS = navigator.userAgent.includes('Windows');
const WINDOWS_VOLUME_GUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function _dateFromMs(ms) {
    if(ms === null || ms === undefined){
        return null;
    }
    return new Date(Number(ms));
}

function Stats(path, fileNode, devName) {
    this.dev = devName;
    this.node = fileNode.id;
    this.type = fileNode.type;
    this.size = fileNode.size;
    this.nlinks = fileNode.nlinks;
    this.nlink = fileNode.nlinks;
    // Date objects
    this.atime = _dateFromMs(fileNode.atime);
    this.mtime = _dateFromMs(fileNode.mtime);
    this.ctime = _dateFromMs(fileNode.ctime);
    // Unix timestamp MS Numbers
    this.atimeMs = fileNode.atime;
    this.mtimeMs = fileNode.mtime;
    this.ctimeMs = fileNode.ctime;
    this.version = fileNode.version;
    this.mode = fileNode.mode;
    this.readonly = fileNode.readonly;
    this.name = globalObject.path.basename(path);
}

Stats.prototype.isFile = function() {
    return this.type === Constants.NODE_TYPE_FILE;
};

Stats.prototype.isDirectory = function() {
    return this.type === Constants.NODE_TYPE_DIRECTORY;
};

Stats.prototype.isSymbolicLink = function() {
    return this.type === Constants.NODE_TYPE_SYMBOLIC_LINK;
};

// These will always be false in Filer.
Stats.prototype.isSocket          =
    Stats.prototype.isFIFO            =
        Stats.prototype.isCharacterDevice =
            Stats.prototype.isBlockDevice     =
                function() {
                    return false;
                };

/**
 * A directory entry, as returned by `fs.readdir` with the `withFileTypes` option. Like the node `fs.Dirent`, it has
 * only the name and the type of the entry. Use the `withFileStats` option of `fs.readdir` to get the full stats.
 *
 * Unlike node, a symbolic link also tells what it points to: `isSymbolicLink()` is true and one of `isFile()` or
 * `isDirectory()` is true as well, so that a link to a directory can be used as a directory without another call.
 * Both are false for a link whose target cannot be read(Eg. a broken link).
 * @param {string} parentPath - the virtual path of the directory that has this entry
 * @param {string} name - the name of the entry
 * @param {string} type - one of Constants.NODE_TYPE_FILE or NODE_TYPE_DIRECTORY. For a symbolic link, the type of
 *   what it points to, or NODE_TYPE_SYMBOLIC_LINK if that is not known.
 * @param {boolean} [isSymbolicLink] - true if the entry is a symbolic link
 * @constructor
 */
function Dirent(parentPath, name, type, isSymbolicLink) {
    this.name = name;
    this.parentPath = parentPath;
    this.type = type;
    this.symbolicLink = !!isSymbolicLink || type === Constants.NODE_TYPE_SYMBOLIC_LINK;
}

Dirent.prototype.isFile = Stats.prototype.isFile;
Dirent.prototype.isDirectory = Stats.prototype.isDirectory;
Dirent.prototype.isSymbolicLink = function() {
    return this.symbolicLink;
};
Dirent.prototype.isSocket = Dirent.prototype.isFIFO = Dirent.prototype.isCharacterDevice =
    Dirent.prototype.isBlockDevice = Stats.prototype.isSocket;

const createDirent = function (parentPath, name, type, isSymbolicLink) {
    return new Dirent(parentPath, name, type, isSymbolicLink);
};

// Creates a directory entry from an object with the `isDirectory`, `isFile` and `isSymbolicLink` boolean fields. For
// a symbolic link, `isDirectory` and `isFile` are of what the link points to.
const createDirentFromFlags = function (parentPath, name, flags) {
    let type = Constants.NODE_TYPE_FILE;
    if(flags.isDirectory){
        type = Constants.NODE_TYPE_DIRECTORY;
    } else if(flags.isFile === false){
        // neither a file nor a directory: a link whose target cannot be read, or a special file like a socket
        type = flags.isSymbolicLink ? Constants.NODE_TYPE_SYMBOLIC_LINK : null;
    }
    return new Dirent(parentPath, name, type, flags.isSymbolicLink);
};

// creates a directory entry for a browser fs access api handle
const createDirentFromHandle = function (parentPath, name, handle) {
    return new Dirent(parentPath, name, _getType(handle));
};

/**
 * What `fs.readdir` should return for the given options.
 * @returns {{withFileStats: boolean, withFileTypes: boolean}} withFileStats: a full stat object for each entry.
 * withFileTypes: a directory entry with only the name and type for each entry. Both false: only the names.
 * If both options are given, stats are returned.
 */
const getReaddirMode = function (options) {
    const withFileStats = !!(options && options.withFileStats);
    return {
        withFileStats,
        withFileTypes: !withFileStats && !!(options && options.withFileTypes)
    };
};

function _getType(handle) {
    switch (handle.kind) {
    case Constants.KIND_FILE: return Constants.NODE_TYPE_FILE;
    case Constants.KIND_DIRECTORY: return Constants.NODE_TYPE_DIRECTORY;
    default: return null;
    }
}

async function _getDetails(nativeFsHandle) {
    let file = null;
    let details = {};
    switch (nativeFsHandle.kind) {
    case Constants.KIND_FILE:
        file = await nativeFsHandle.getFile();
        details.size = file.size;
        details.mtime = file.lastModified;
        return details;
    case Constants.KIND_DIRECTORY:
    default:
        return details;
    }
}

const createStatObject = async function (path, handle) {
    let details = await _getDetails(handle);
    let fileDetails = {
        type: _getType(handle),
        size: details.size,
        mtime: details.mtime
    };
    return new Stats(path, fileDetails, Constants.MOUNT_DEVICE_NAME);
};

const createDummyStatObject = function (path, isDir, deviceName) {
    let fileDetails = {
        type: isDir ? Constants.NODE_TYPE_DIRECTORY: Constants.NODE_TYPE_FILE,
        size: 0
    };
    return new Stats(path, fileDetails, deviceName);
};

const createFromNodeStat = function (vfsPath, stats, deviceNamePrefix) {
    let type = Constants.NODE_TYPE_DIRECTORY;
    if(stats.isFile){
        type = Constants.NODE_TYPE_FILE;
    } else if(stats.isSymbolicLink){
        type = Constants.NODE_TYPE_SYMBOLIC_LINK;
    }
    stats.permissions = stats.permissions || {};
    let fileDetails = {
        type: type,
        size: stats.size,
        mode: stats.mode,
        readonly: stats.readonly,
        ctime: stats.ctimeMs,
        atime: stats.atimeMs,
        mtime: stats.mtimeMs,
        nlinks: stats.nlink
    };
    return new Stats(vfsPath, fileDetails, `${deviceNamePrefix}_${stats.dev}`);
};

function validateFileOptions(options, enc, fileMode){
    if(!options || typeof options === 'function') {
        options = { encoding: enc, flag: fileMode };
    } else if(typeof options === 'string') {
        options = { encoding: options, flag: fileMode };
    }
    options.encoding = options.encoding || enc;
    options.flag = options.flag || fileMode;
    return options;
}

const NATIVE_ENCODINGS = [
    'utf8',
    'UTF8',
    'utf-8',
    'UTF-8',
];

// ArrayBuffer to string
function getDecodedString(arrayBuffer, encoding) {
    if(!(arrayBuffer instanceof ArrayBuffer)){
        throw new Errors.EINVAL(`ArrayBuffer expected to decode ${encoding}`);
    }
    if(encoding === Constants.BYTE_ARRAY_ENCODING) {
        encoding = Constants.BINARY_ENCODING;
    }
    try {
        if(NATIVE_ENCODINGS[encoding]) {
            // for utf8 we use the browser native decoder.
            // The browser encoder does only utf-8, so we only use the native encoder/decoder for utf8.
            return new TextDecoder(encoding).decode(arrayBuffer);
        } else {
            return iconv.decode(Buffer.from(arrayBuffer), encoding);
        }
    } catch (e) {
        throw new Errors.ECHARSET(`${encoding} not supported ${e.message}`);
    }
}

function getDecodedStringFromBuffer(buf, encoding) {
    if(!(Buffer.isBuffer(buf))){
        throw new Errors.EINVAL(`Buffer expected to decode ${encoding}`);
    }
    if(encoding === Constants.BYTE_ARRAY_ENCODING) {
        encoding = Constants.BINARY_ENCODING;
    }
    try {
        // for buffer, we directly use iconv for even utf 8 to prevent large file array copys
        return iconv.decode(buf, encoding);
    } catch (e) {
        throw new Errors.ECHARSET(`${encoding} not supported ${e.message}`);
    }
}


// getEncodedArrayBuffer and getEncodedBuffer for performance. filer natively uses Buffer and tauri/fs access
// uses array buffer. So we have both to prevent unnecessary large data buffer<>arrayBuffer conversions.
function getEncodedArrayBuffer(str, encoding) {
    if(typeof str !== "string"){
        throw new Errors.EINVAL(`String expected to Encode ${encoding} but got ${typeof str}`);
    }
    if(encoding === Constants.BYTE_ARRAY_ENCODING) {
        encoding = Constants.BINARY_ENCODING;
    }
    try {
        if(NATIVE_ENCODINGS[encoding]) {
            // for utf8 we use the browser native decoder.
            // The browser encoder does only utf-8, so we only use the native encoder/decoder for utf8.
            let encoder = new TextEncoder(encoding);
            return encoder.encode(str).buffer;
        } else {
            let buf = iconv.encode(str, encoding);
            return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
        }
    } catch (e) {
        throw new Errors.ECHARSET(`${encoding} not supported ${e.message}`);
    }
}

// getEncodedArrayBuffer and getEncodedBuffer for performance. filer natively uses Buffer and tauri/fs access
// uses array buffer. So we have both to prevent unnecessary large data buffer<>arrayBuffer conversions.
function getEncodedBuffer(str, encoding) {
    if(typeof str !== "string"){
        throw new Errors.EINVAL(`String expected to Encode ${encoding} but got ${typeof str}`);
    }
    if(encoding === Constants.BYTE_ARRAY_ENCODING) {
        encoding = Constants.BINARY_ENCODING;
    }
    try {
        if(NATIVE_ENCODINGS[encoding]) {
            // for utf8 we use the browser native decoder.
            // The browser encoder does only utf-8, so we only use the native encoder/decoder for utf8.
            let encoder = new TextEncoder(encoding);
            return Buffer.from(encoder.encode(str).buffer);
        } else {
            return iconv.encode(str, encoding);
        }
    } catch (e) {
        throw new Errors.ECHARSET(`${encoding} not supported ${e.message}`);
    }
}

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

/**
 *
 * @param metadata {Object} Max size can be 4GB
 * @param bufferData {ArrayBuffer} [optional]
 * @return {ArrayBuffer}
 * @private
 */
function mergeMetadataAndArrayBuffer(metadata, bufferData = new ArrayBuffer(0)) {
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

/**
 * Convert Phoenix virtual file system path to platform-specific paths.
 * For Windows, `/tauri/c/d/a.txt` will correspond to `c:\d\a.txt`.
 * For Windows network shares (UNC paths), `/tauri/unc/server/share/a.txt` will correspond to `\\server\share\a.txt`.
 * For Windows volume GUID paths, `/tauri/volume/GUID/a.txt` will correspond to `\\?\Volume{GUID}\a.txt`.
 * For *nix systems (Linux/Mac/Unix), `/tauri/x/y/a.txt` will correspond to `/x/y/a.txt`.
 *
 * @param {string} phoenixFSPath - The Phoenix virtual file system path to be converted.
 * @returns {string} The platform-specific path.
 *
 * @throws {Errors.EINVAL} If the provided path doesn't start with `/tauri/` or cannot resolve to system path.
 *
 * @example
 * // On a Windows system
 * getTauriPlatformPath('/tauri/c/users/user/a.txt');  // Returns: 'c:\users\user\a.txt'
 * // volume GUID paths in windows
 * getTauriPlatformPath('/tauri/volume/GUID/a.txt');  // Returns: '\\?\Volume{GUID}\a.txt'
 * // network share (UNC) paths in windows
 * getTauriPlatformPath('/tauri/unc/server/share/a.txt');  // Returns: '\\server\share\a.txt'
 *
 * // On a *nix system
 * getTauriPlatformPath('/tauri/home/user/a.txt');  // Returns: '/home/user/a.txt'
 */
function getTauriPlatformPath(phoenixFSPath) {
    if(phoenixFSPath === Constants.TAURI_ROOT){
        phoenixFSPath = TAURI_PATH_PREFIX;
    }
    if (!phoenixFSPath.startsWith(TAURI_PATH_PREFIX)) {
        throw new Errors.EINVAL('Invalid Phoenix FS path- tauri path prefix expected: ' + phoenixFSPath);
    }

    if (IS_WINDOWS) {
        let parts = phoenixFSPath.split('/').slice(2);
        if(!parts[0].length){
            // maps to just ":\", no drive prefix available
            throw new Errors.EINVAL('Invalid Phoenix FS path for windows: ' + phoenixFSPath);
        }
        if(parts[0].toLowerCase() === Constants.WINDOWS_UNC_SEGMENT){
            // network share path. `/tauri/unc/server/share/dir/a.txt` maps to `\\server\share\dir\a.txt`
            if(!parts[1] || !parts[2]){
                // `/tauri/unc` and `/tauri/unc/server` are virtual dirs that cannot be used for file system
                // operations. `fs.getTauriPlatformPath` returns `\\` and `\\server` for them.
                throw new Errors.EINVAL('Invalid Phoenix FS path for windows network share, ' +
                    'expected /tauri/unc/server/share: ' + phoenixFSPath);
            }
            return `\\\\${parts[1]}\\${parts[2]}\\${parts.slice(3).join('\\')}`;
        }
        if(parts[0].toLowerCase() === Constants.WINDOWS_VOLUME_SEGMENT){
            // volume GUID path. `/tauri/volume/GUID/dir/a.txt` maps to `\\?\Volume{GUID}\dir\a.txt`
            if(!parts[1] || !WINDOWS_VOLUME_GUID_REGEX.test(parts[1])){
                // `/tauri/volume` is a virtual dir that cannot be used for file system operations.
                throw new Errors.EINVAL('Invalid Phoenix FS path for windows volume, ' +
                    'expected /tauri/volume/GUID: ' + phoenixFSPath);
            }
            // the root of the volume needs the trailing slash: `\\?\Volume{GUID}\`
            return `\\\\?\\Volume{${parts[1]}}\\${parts.slice(2).join('\\')}`;
        }
        return `${parts[0]}:\\${parts.slice(1).join('\\')}`;
    } else {
        return phoenixFSPath.slice(Constants.TAURI_ROOT.length);
    }
}

/**
 * Convert platform-specific Tauri paths to Phoenix virtual file system path.
 * For Windows, `c:\d\a.txt` will correspond to `/tauri/c/d/a.txt`.
 * For *nix systems (Linux/Mac/Unix), `/x/y/a.txt` will correspond to `/tauri/x/y/a.txt`.
 *
 * @param {string} platformPath - The platform-specific path to be converted.
 * @returns {string} The Phoenix virtual file system path.
 *
 * @throws {Errors.EINVAL} If the provided path cannot be converted to Phoenix FS path.
 *
 * @example
 * // On a Windows system
 * getTauriVirtualPath('c:\users\user\a.txt');  // Returns: '/tauri/c/users/user/a.txt'
 * // volume GUID paths in windows
 * getTauriVirtualPath('\\?\Volume{GUID}\a.txt');  // Returns: '/tauri/volume/GUID/a.txt'
 * // network share (UNC) paths in windows
 * getTauriVirtualPath('\\server\share\a.txt');  // Returns: '/tauri/unc/server/share/a.txt'
 *
 * // On a *nix system
 * getTauriVirtualPath('/home/user/a.txt');  // Returns: '/tauri/home/user/a.txt'
 */
function getTauriVirtualPath(platformPath) {
    if (IS_WINDOWS) {
        // For Windows, we split using both forward and backward slashes because users might use either
        const longUNCPath = /^[\\/]{2}\?[\\/]UNC[\\/](.*)$/i.exec(platformPath); // \\?\UNC\server\share\a.txt
        // \\?\Volume{GUID}\dir\a.txt
        const volumePath = /^[\\/]{2}\?[\\/]Volume\{([^}\\/]*)\}(?:[\\/](.*))?$/i.exec(platformPath);
        if (volumePath) {
            if (!WINDOWS_VOLUME_GUID_REGEX.test(volumePath[1])) {
                throw new Errors.EINVAL('Invalid Windows volume path format: ' + platformPath);
            }
            const volumeRoot = `${Constants.TAURI_ROOT}/${Constants.WINDOWS_VOLUME_SEGMENT}/${volumePath[1]}`;
            return volumePath[2] === undefined ? volumeRoot : `${volumeRoot}/${volumePath[2].split(/[\\/]/).join('/')}`;
        }
        const longPath = /^[\\/]{2}\?[\\/](.*)$/.exec(platformPath); // \\?\c:\dir\a.txt
        const uncPath = /^[\\/]{2}([^\\/?.].*)$/.exec(platformPath); // \\server\share\a.txt
        if (/^[\\/]{2}$/.test(platformPath)) {
            // `\\` is the root of all network shares
            return `${Constants.TAURI_ROOT}/${Constants.WINDOWS_UNC_SEGMENT}`;
        }
        if (longUNCPath || uncPath) {
            const uncParts = (longUNCPath || uncPath)[1].split(/[\\/]/);
            if (!uncParts[0]) {
                throw new Errors.EINVAL('Invalid Windows path format: ' + platformPath);
            }
            return `${Constants.TAURI_ROOT}/${Constants.WINDOWS_UNC_SEGMENT}/${uncParts.join('/')}`;
        }
        let parts = (longPath ? longPath[1] : platformPath).split(/[\\/]/);
        if (!parts[0].endsWith(':') || parts[0].length !== 2) {
            throw new Errors.EINVAL('Invalid Windows path format: ' + platformPath);
        }
        let driveLetter = parts[0].slice(0, -1);  // Remove the ':' from 'c:'
        return `/tauri/${driveLetter}/${parts.slice(1).join('/')}`;
    } else {
        if (!platformPath.startsWith('/')) {
            throw new Errors.EINVAL('Invalid Unix path format: ' + platformPath);
        }
        return Constants.TAURI_ROOT + platformPath;
    }
}

/**
 * Check if the given path is a subpath of the '/tauri' folder.
 * @param path
 */
function isTauriSubPath(path) {
    if (typeof path !== 'string') {
        return false;
    }
    if (path) {
        path = globalObject.path.normalize(path);
        if (path.startsWith(TAURI_PATH_PREFIX) && path.length > TAURI_PATH_PREFIX.length) {
            return true;
        }
    }
    return false;
}

// returns the path segments after `/tauri/<segment>` if the given path is under that reserved windows segment(Eg.
// `unc` or `volume`), else null.
function _getWindowsReservedSegmentParts(path, segment) {
    if (!IS_WINDOWS || typeof path !== 'string' || !path) {
        return null;
    }
    const parts = globalObject.path.normalize(path).split('/').filter(part => part);
    if (parts.length < 2 || `/${parts[0]}` !== Constants.TAURI_ROOT || parts[1].toLowerCase() !== segment) {
        return null;
    }
    return parts.slice(2);
}

// returns the path segments after `/tauri/unc` if the given path is a windows network share path, else null.
function _getWindowsUNCParts(path) {
    return _getWindowsReservedSegmentParts(path, Constants.WINDOWS_UNC_SEGMENT);
}

/**
 * In windows, `/tauri/unc` and `/tauri/unc/server` are virtual directories that only exist to hold the network
 * share paths of the form `/tauri/unc/server/share`. They have no platform path and cannot be modified.
 * @param path
 * @returns {boolean} true if the given path is one of those virtual directories. Always false in other platforms.
 */
function isWindowsUNCVirtualDirRoot(path) {
    const uncParts = _getWindowsUNCParts(path);
    return !!uncParts && uncParts.length < 2;
}

/**
 * Check if the given path is the root of a windows network share. Eg. `/tauri/unc/server/share`
 * @param path
 * @returns {boolean} Always false in other platforms.
 */
function isWindowsUNCShareRoot(path) {
    const uncParts = _getWindowsUNCParts(path);
    return !!uncParts && uncParts.length === 2;
}

/**
 * In windows, `/tauri/volume` is a virtual directory that only exists to hold the volume GUID paths of the form
 * `/tauri/volume/GUID`. It has no platform path and cannot be modified. Reading it lists the volumes that have
 * no drive letter.
 * @param path
 * @returns {boolean} true if the given path is that virtual directory. Always false in other platforms.
 */
function isWindowsVolumeVirtualDirRoot(path) {
    const volumeParts = _getWindowsReservedSegmentParts(path, Constants.WINDOWS_VOLUME_SEGMENT);
    return !!volumeParts && volumeParts.length === 0;
}

/**
 * Check if the given path is the root of a windows volume addressed by its GUID. Eg. `/tauri/volume/GUID`
 * @param path
 * @returns {boolean} Always false in other platforms.
 */
function isWindowsVolumeRoot(path) {
    const volumeParts = _getWindowsReservedSegmentParts(path, Constants.WINDOWS_VOLUME_SEGMENT);
    return !!volumeParts && volumeParts.length === 1;
}

/**
 * Check if the given path is '/tauri' folder.
 * @param path
 */
function isTauriPath(path) {
    if (typeof path !== 'string') {
        return false;
    }
    if (path) {
        path = globalObject.path.normalize(path);
        if (path === Constants.TAURI_ROOT) {
            return true;
        }
    }
    return false;
}


const Utils = {
    createStatObject,
    createDummyStatObject,
    createFromNodeStat,
    createDirent,
    createDirentFromFlags,
    createDirentFromHandle,
    getReaddirMode,
    isTauriSubPath,
    isTauriPath,
    isWindowsUNCVirtualDirRoot,
    isWindowsUNCShareRoot,
    isWindowsVolumeVirtualDirRoot,
    isWindowsVolumeRoot,
    getTauriPlatformPath,
    getTauriVirtualPath,
    validateFileOptions,
    toArrayBuffer,
    getDecodedString,
    getDecodedStringFromBuffer,
    getEncodedArrayBuffer,
    getEncodedBuffer,
    mergeMetadataAndArrayBuffer,
    splitMetadataAndBuffer
};

module.exports ={
    Utils
};
