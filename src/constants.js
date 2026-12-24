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

// jshint ignore: start
/*eslint no-console: 0*/
/*eslint strict: ["error", "global"]*/
/* jshint ignore:start */

const Constants = {
    MOUNT_DEVICE_NAME: 'nativeFsAccess',
    ELECTRON_DEVICE_NAME: 'electron',
    TAURI_WS_DEVICE_NAME: 'tauriWS',
    KIND_FILE: 'file',
    KIND_DIRECTORY: 'directory',
    NODE_TYPE_FILE: 'FILE',
    NODE_TYPE_DIRECTORY: 'DIRECTORY',
    IDB_RW_TYPE: 'readwrite',
    MOUNT_POINT_ROOT: '/mnt',
    TAURI_ROOT: "/tauri",
    // In windows, network share (UNC) paths like `\\server\share\dir` are mapped under this reserved segment as
    // `/tauri/unc/server/share/dir`. Drive letters are always a single letter, so this never collides with a drive.
    WINDOWS_UNC_SEGMENT: "unc",
    // In windows, a volume can be addressed by its volume GUID path `\\?\Volume{GUID}\dir`, which is the only way to
    // reach a volume that has no drive letter. These are mapped under this reserved segment as
    // `/tauri/volume/GUID/dir`. The GUID is written without the braces.
    WINDOWS_VOLUME_SEGMENT: "volume",
    BINARY_ENCODING: "binary",
    BYTE_ARRAY_ENCODING: "byte_array",
    WATCH_EVENTS: {
        ADD_FILE: "add",
        ADD_DIR: "addDir",
        CHANGE: "change",
        UNLINK_FILE: "unlink",
        UNLINK_DIR: "unlinkDir"
    }
};

module.exports ={
    Constants
};
