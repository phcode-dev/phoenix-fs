/* global expect, fs, IS_WINDOWS */

// Tests for windows volume GUID paths. `\\?\Volume{GUID}\dir` maps to `/tauri/volume/GUID/dir`. This is the only
// way to reach a volume that has no drive letter.

const TEST_GUID = "5546ef49-64fd-4283-9665-20a241361d81";

describe(`test windows volume GUID path apis`, function () {
    function expectThrowError(fn, errorMessage) {
        let ex;
        try{
            fn();
        } catch (e) {
            ex=e;
        }
        expect(ex.message).to.eql(errorMessage);
        expect(ex.code).to.eql(fs.ERR_CODES.EINVAL);
    }

    if(!IS_WINDOWS){
        it(`should volume not be a special path in non windows platforms`, function () {
            expect(fs.getTauriPlatformPath("/tauri/volume")).to.eql("/volume");
            expect(fs.getTauriPlatformPath(`/tauri/volume/${TEST_GUID}/a.txt`)).to.eql(`/volume/${TEST_GUID}/a.txt`);
            expect(fs.getTauriVirtualPath(`/volume/${TEST_GUID}/a.txt`)).to.eql(`/tauri/volume/${TEST_GUID}/a.txt`);
            expect(fs.isWindowsVolumeVirtualDirRoot("/tauri/volume")).to.be.false;
            expect(fs.isWindowsVolumeRoot(`/tauri/volume/${TEST_GUID}`)).to.be.false;
        });
        return;
    }

    it(`should getTauriPlatformPath return volume GUID paths`, function () {
        const volume = `\\\\?\\Volume{${TEST_GUID}}`;
        expect(fs.getTauriPlatformPath(`/tauri/volume/${TEST_GUID}`)).to.eql(`${volume}\\`);
        expect(fs.getTauriPlatformPath(`/tauri/volume/${TEST_GUID}/`)).to.eql(`${volume}\\`);
        expect(fs.getTauriPlatformPath(`/tauri/volume/${TEST_GUID}/y`)).to.eql(`${volume}\\y`);
        expect(fs.getTauriPlatformPath(`/tauri/volume/${TEST_GUID}/test win/d.txt`)).to.eql(`${volume}\\test win\\d.txt`);
        expect(fs.getTauriPlatformPath(`/tauri/VOLUME/${TEST_GUID}/d.txt`)).to.eql(`${volume}\\d.txt`);
        expect(fs.getTauriPlatformPath(`/tauri/volume/${TEST_GUID.toUpperCase()}/d.txt`))
            .to.eql(`\\\\?\\Volume{${TEST_GUID.toUpperCase()}}\\d.txt`);
    });

    it(`should getTauriPlatformPath throw for the volume virtual dir and invalid GUIDs`, function () {
        for(let path of ["/tauri/volume", "/tauri/volume/", "/tauri/volume/abc", "/tauri/volume/abc/d.txt",
            `/tauri/volume/{${TEST_GUID}}/d.txt`]) {
            expectThrowError(()=>{fs.getTauriPlatformPath(path);},
                "Invalid Phoenix FS path for windows volume, expected /tauri/volume/GUID: " + path);
        }
    });

    it(`should getTauriVirtualPath return volume GUID paths`, function () {
        const volume = `\\\\?\\Volume{${TEST_GUID}}`, virtualVolume = `/tauri/volume/${TEST_GUID}`;
        expect(fs.getTauriVirtualPath(volume)).to.eql(virtualVolume);
        expect(fs.getTauriVirtualPath(`${volume}\\`)).to.eql(`${virtualVolume}/`);
        expect(fs.getTauriVirtualPath(`${volume}\\test win\\d.txt`)).to.eql(`${virtualVolume}/test win/d.txt`);
        expect(fs.getTauriVirtualPath(`//?/Volume{${TEST_GUID}}/test win/d.txt`)).to.eql(`${virtualVolume}/test win/d.txt`);
        expect(fs.getTauriVirtualPath(`\\\\?\\volume{${TEST_GUID}}\\d.txt`)).to.eql(`${virtualVolume}/d.txt`);
    });

    it(`should getTauriVirtualPath throw for invalid volume paths`, function () {
        for(let path of ["\\\\?\\Volume{abc}\\x", "\\\\?\\Volume{}\\x"]) {
            expectThrowError(()=>{fs.getTauriVirtualPath(path);}, "Invalid Windows volume path format: " + path);
        }
        expectThrowError(()=>{fs.getTauriVirtualPath("\\\\?\\Volume\\x");}, "Invalid Windows path format: \\\\?\\Volume\\x");
    });

    it(`should volume GUID paths round trip`, function () {
        const volume = `\\\\?\\Volume{${TEST_GUID}}`;
        for(let path of [`${volume}\\`, `${volume}\\a`, `${volume}\\a b\\c.txt`]) {
            expect(fs.getTauriPlatformPath(fs.getTauriVirtualPath(path))).to.eql(path);
        }
    });

    it(`should detect the volume virtual dir and volume roots`, function () {
        for(let path of ["/tauri/volume", "/tauri/volume/", "/tauri/VOLUME"]) {
            expect(fs.isWindowsVolumeVirtualDirRoot(path), path).to.be.true;
            expect(fs.isWindowsVolumeRoot(path), path).to.be.false;
        }
        for(let path of [`/tauri/volume/${TEST_GUID}`, `/tauri/volume/${TEST_GUID}/`]) {
            expect(fs.isWindowsVolumeVirtualDirRoot(path), path).to.be.false;
            expect(fs.isWindowsVolumeRoot(path), path).to.be.true;
        }
        for(let path of ["/tauri", "/tauri/c", "/tauri/c/volume", `/tauri/volume/${TEST_GUID}/a`, "/volume",
            "/fs/volume", "/tauri/unc", null]) {
            expect(fs.isWindowsVolumeVirtualDirRoot(path), path).to.be.false;
            expect(fs.isWindowsVolumeRoot(path), path).to.be.false;
        }
    });
});

function _setupVolumeTests(useNodeWs) {
    const backend = useNodeWs ? "tauriWS" : "tauri";
    const VOLUME_DIR = "/tauri/volume";
    let testPath, volumeRoot, driveRoot;

    function _call(fnName, ...args) {
        return new Promise(resolve=>{
            fs[fnName](...args, (err, result)=>{
                resolve({err, result});
            });
        });
    }

    async function _expectError(fnName, code, ...args) {
        const {err} = await _call(fnName, ...args);
        expect(err, `${fnName} ${args[0]}`).to.exist;
        expect(err.code, `${fnName} ${args[0]}`).to.eql(code);
    }

    before(async function () {
        this.timeout(30000);
        await window.waitForTrue(()=>{return window.isNodeSetup;}, 10000);
        fs.forceUseNodeWSEndpoint(useNodeWs);
        // We may not have a volume without a drive letter that we can write to. But every drive can also be
        // addressed with its volume GUID path, so we test with the volume of the drive that has the app data dir.
        const baseDir = await window.electronFSAPI.appLocalDataDir(); // Eg. C:\Users\user\AppData\Local\app\
        driveRoot = baseDir.slice(0, 3);
        const volumeGUIDPath = await window.electronAppAPI.getVolumeGUIDPath(driveRoot);
        if(!volumeGUIDPath){
            window.electronAppAPI.consoleLog(`Skipping volume GUID path tests, no volume GUID path for ${driveRoot}`);
            this.skip();
            return;
        }
        volumeRoot = fs.getTauriVirtualPath(volumeGUIDPath.slice(0, -1));
        testPath = `${fs.getTauriVirtualPath(volumeGUIDPath + baseDir.slice(3))}test-phoenix-fs-volume`;
        window.electronAppAPI.consoleLog(`using volume GUID ${backend} test path: ${testPath}`);
    });

    beforeEach(async function () {
        await _call("unlink", testPath);
        const {err} = await _call("mkdirs", testPath, 0o777, true);
        expect(err).to.be.null;
    });

    afterEach(async function () {
        await _call("unlink", testPath);
    });

    after(function () {
        fs.forceUseNodeWSEndpoint(false);
    });

    it(`Should ${backend} stat the volume virtual dir as directory`, async function () {
        const {err, result} = await _call("stat", VOLUME_DIR);
        expect(err).to.be.null;
        expect(result.isDirectory()).to.be.true;
    });

    it(`Should ${backend} list only the volumes without a drive letter in the volume virtual dir`, async function () {
        let {err, result} = await _call("readdir", VOLUME_DIR);
        expect(err).to.be.null;
        window.electronAppAPI.consoleLog(`volumes without a drive letter: ${JSON.stringify(result)}`);
        for(let volume of result) {
            expect(fs.isWindowsVolumeRoot(`${VOLUME_DIR}/${volume}`), volume).to.be.true;
        }
        // the volume we test with has a drive letter, so it should not be listed
        expect(result.map(volume => volume.toLowerCase())).to.not.include(volumeRoot.split("/")[3].toLowerCase());
        const names = result;
        ({err, result} = await _call("readdir", VOLUME_DIR, {withFileTypes: true}));
        expect(err).to.be.null;
        expect(result.map(entry => entry.name)).to.eql(names);
        for(let entry of result) {
            expect(entry.isDirectory()).to.be.true;
        }
    });

    it(`Should ${backend} stat and read the volume root`, async function () {
        expect(fs.isWindowsVolumeRoot(volumeRoot)).to.be.true;
        let {err, result} = await _call("stat", volumeRoot);
        expect(err).to.be.null;
        expect(result.isDirectory()).to.be.true;
        ({err, result} = await _call("readdir", volumeRoot));
        expect(err).to.be.null;
        expect(result.length > 0).to.be.true;
        // same contents as the drive letter root
        const driveContents = (await _call("readdir", fs.getTauriVirtualPath(driveRoot))).result;
        expect(result.sort()).to.eql(driveContents.sort());
        // Listing with file types or stats should have every entry, including the ones whose stats cannot be
        // read(Eg. pagefile.sys in the system drive). The same goes for the drive letter root.
        for(let rootPath of [volumeRoot, fs.getTauriVirtualPath(driveRoot)]) {
            for(let options of [{withFileTypes: true}, {withFileStats: true}]) {
                const message = `${rootPath} ${JSON.stringify(options)}`;
                ({err, result} = await _call("readdir", rootPath, options));
                expect(err, message).to.be.null;
                expect(result.map(entry => entry.name).sort(), message).to.eql(driveContents.sort());
                for(let entry of result) {
                    expect(entry.isFile() || entry.isDirectory() || entry.isSymbolicLink(), entry.name).to.be.true;
                }
            }
        }
    });

    it(`Should ${backend} fail to stat and read a volume that does not exist`, async function () {
        const noSuchVolume = `${VOLUME_DIR}/00000000-1111-2222-3333-444444444444`;
        expect((await _call("stat", noSuchVolume)).err).to.exist;
        expect((await _call("readdir", noSuchVolume)).err).to.exist;
        expect((await _call("stat", `${noSuchVolume}/a.txt`)).err).to.exist;
    });

    it(`Should ${backend} not modify the volume virtual dir and volume roots`, async function () {
        const otherPath = "/tauri/c/phoenix-test-no-such-dir/renamed";
        for(let path of [VOLUME_DIR, volumeRoot]) {
            await _expectError("unlink", fs.ERR_CODES.EPERM, path);
            // rename to and from a path outside /tauri/volume, as renaming to a sub path gives EINVAL
            await _expectError("rename", fs.ERR_CODES.EPERM, path, otherPath);
            await _expectError("rename", fs.ERR_CODES.EPERM, otherPath, path);
            await _expectError("rename", fs.ERR_CODES.EINVAL, path, `${testPath}/renamed`);
        }
        await _expectError("mkdir", fs.ERR_CODES.EPERM, VOLUME_DIR);
        await _expectError("mkdirs", fs.ERR_CODES.EPERM, VOLUME_DIR, 0o777, true);
        await _expectError("copy", fs.ERR_CODES.EPERM, testPath, VOLUME_DIR);
        await _expectError("copy", fs.ERR_CODES.EPERM, VOLUME_DIR, otherPath);
        await _expectError("readFile", fs.ERR_CODES.EISDIR, VOLUME_DIR, "utf8");
        await _expectError("writeFile", fs.ERR_CODES.EISDIR, VOLUME_DIR, "hello", "utf8");
        let watchErr;
        try{
            await fs.watchAsync(VOLUME_DIR);
        } catch (e) {
            watchErr = e;
        }
        expect(watchErr.code).to.eql(fs.ERR_CODES.EPERM);
        // the volume root and the test dir should still be there
        expect((await _call("stat", volumeRoot)).err).to.be.null;
        expect((await _call("stat", testPath)).err).to.be.null;
    });

    it(`Should ${backend} create, read, rename and delete files and folders in volume GUID path`, async function () {
        const dirPath = `${testPath}/a dir/nested`, filePath = `${dirPath}/a.txt`;
        let err, result;
        ({err} = await _call("mkdirs", dirPath, 0o777, true));
        expect(err).to.be.null;
        ({err} = await _call("writeFile", filePath, "hello world", "utf8"));
        expect(err).to.be.null;
        ({err, result} = await _call("readFile", filePath, "utf8"));
        expect(err).to.be.null;
        expect(result).to.eql("hello world");
        ({err, result} = await _call("stat", filePath));
        expect(err).to.be.null;
        expect(result.isFile()).to.be.true;
        expect(result.size).to.eql(11);

        ({err, result} = await _call("readdir", dirPath));
        expect(err).to.be.null;
        expect(result).to.eql(["a.txt"]);
        ({err, result} = await _call("readdir", `${testPath}/a dir`, {withFileTypes: true}));
        expect(err).to.be.null;
        expect(result.length).to.eql(1);
        expect(result[0].name).to.eql("nested");
        expect(result[0].isDirectory()).to.be.true;

        // the file is the same one as seen through the drive letter path
        const drivePath = fs.getTauriVirtualPath(driveRoot) + filePath.slice(volumeRoot.length + 1);
        expect(drivePath.startsWith("/tauri/") && !drivePath.startsWith(VOLUME_DIR)).to.be.true;
        ({err, result} = await _call("readFile", drivePath, "utf8"));
        expect(err).to.be.null;
        expect(result).to.eql("hello world");

        const renamedFile = `${dirPath}/b.txt`, renamedDir = `${testPath}/renamed dir`;
        ({err} = await _call("rename", filePath, renamedFile));
        expect(err).to.be.null;
        ({err} = await _call("rename", `${testPath}/a dir`, renamedDir));
        expect(err).to.be.null;
        ({err, result} = await _call("readFile", `${renamedDir}/nested/b.txt`, "utf8"));
        expect(err).to.be.null;
        expect(result).to.eql("hello world");

        const copiedDir = `${testPath}/copied dir`;
        ({err} = await _call("copy", renamedDir, copiedDir));
        expect(err).to.be.null;
        ({err, result} = await _call("readFile", `${copiedDir}/nested/b.txt`, "utf8"));
        expect(err).to.be.null;
        expect(result).to.eql("hello world");

        ({err} = await _call("unlink", `${renamedDir}/nested/b.txt`));
        expect(err).to.be.null;
        ({err} = await _call("unlink", renamedDir));
        expect(err).to.be.null;
        await _expectError("stat", fs.ERR_CODES.ENOENT, renamedDir);
    });
}

if(window.__ELECTRON__ && IS_WINDOWS){
    describe(`windows volume GUID path tests: tauri`, function () {
        _setupVolumeTests(false);
    });
    describe(`windows volume GUID path tests: tauriWS`, function () {
        _setupVolumeTests(true);
    });
}
