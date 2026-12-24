/* global expect, fs, IS_WINDOWS */

// Tests for the file open, folder open and file save dialogs in electron. A native dialog cannot be driven by an
// automated test, so the test shell replaces the electron dialog functions with ones that record the call and
// answer with canned responses(See `test-mock-dialogs` in src-electron/main-app-ipc.js). These tests cover
// everything except the native dialog itself: the options we send to electron and the paths we give back.

if(window.__ELECTRON__){
    describe(`electron file dialog tests`, function () {
        const NATIVE_FILE = IS_WINDOWS ? "c:\\test dir\\a.txt" : "/test dir/a.txt",
            NATIVE_FILE_2 = IS_WINDOWS ? "c:\\test dir\\b.txt" : "/test dir/b.txt",
            NATIVE_DIR = IS_WINDOWS ? "c:\\test dir\\sub" : "/test dir/sub",
            VIRTUAL_FILE = IS_WINDOWS ? "/tauri/c/test dir/a.txt" : "/tauri/test dir/a.txt",
            VIRTUAL_FILE_2 = IS_WINDOWS ? "/tauri/c/test dir/b.txt" : "/tauri/test dir/b.txt",
            VIRTUAL_DIR = IS_WINDOWS ? "/tauri/c/test dir/sub" : "/tauri/test dir/sub",
            FILTERS = [{name: "Text Files", extensions: ["txt", "md"]}];
        let documentDir;

        async function _lastCall(expectedType) {
            const calls = await window.electronAppAPI.getDialogCalls();
            expect(calls.length).to.eql(1);
            expect(calls[0].type).to.eql(expectedType);
            expect(calls[0].hasParentWindow).to.be.true;
            return calls[0].options;
        }

        before(async function () {
            documentDir = await window.electronFSAPI.documentDir();
        });

        afterEach(async function () {
            await window.electronAppAPI.mockDialogs(null); // restore the native dialogs
        });

        it(`should save dialog return the virtual path of the selected file`, async function () {
            await window.electronAppAPI.mockDialogs({save: NATIVE_FILE});
            const path = await fs.openTauriFileSaveDialogueAsync({
                defaultPath: NATIVE_DIR, title: "Save file as", filters: FILTERS
            });
            expect(path).to.eql(VIRTUAL_FILE);
            const options = await _lastCall("save");
            expect(options.defaultPath).to.eql(NATIVE_DIR);
            expect(options.title).to.eql("Save file as");
            expect(options.filters).to.eql(FILTERS);
        });

        it(`should save dialog default to the documents dir and work without options`, async function () {
            await window.electronAppAPI.mockDialogs({save: NATIVE_FILE});
            expect(await fs.openTauriFileSaveDialogueAsync()).to.eql(VIRTUAL_FILE);
            const options = await _lastCall("save");
            expect(options.defaultPath).to.eql(documentDir);
            expect(options.filters).to.not.exist;
        });

        it(`should save dialog return null if the user cancels`, async function () {
            await window.electronAppAPI.mockDialogs({});
            expect(await fs.openTauriFileSaveDialogueAsync({defaultPath: NATIVE_DIR})).to.be.null;
            await _lastCall("save");
        });

        it(`should fs.showSaveDialog be the same as the save dialog`, async function () {
            await window.electronAppAPI.mockDialogs({save: NATIVE_FILE});
            expect(await fs.showSaveDialog({defaultPath: NATIVE_FILE_2, title: "Save"})).to.eql(VIRTUAL_FILE);
            const options = await _lastCall("save");
            expect(options.defaultPath).to.eql(NATIVE_FILE_2);
            expect(options.title).to.eql("Save");
        });

        it(`should file picker return the virtual path of the selected file`, async function () {
            await window.electronAppAPI.mockDialogs({open: [NATIVE_FILE]});
            const path = await fs.openTauriFilePickerAsync({
                defaultPath: NATIVE_DIR, title: "Open file", filters: FILTERS
            });
            expect(path).to.eql(VIRTUAL_FILE);
            const options = await _lastCall("open");
            expect(options.defaultPath).to.eql(NATIVE_DIR);
            expect(options.title).to.eql("Open file");
            expect(options.filters).to.eql(FILTERS);
            expect(options.properties).to.eql(["openFile"]);
        });

        it(`should file picker default to the documents dir and work without options`, async function () {
            await window.electronAppAPI.mockDialogs({open: [NATIVE_FILE]});
            expect(await fs.openTauriFilePickerAsync()).to.eql(VIRTUAL_FILE);
            const options = await _lastCall("open");
            expect(options.defaultPath).to.eql(documentDir);
            expect(options.properties).to.eql(["openFile"]);
        });

        it(`should file picker return an array of virtual paths for multiple selection`, async function () {
            await window.electronAppAPI.mockDialogs({open: [NATIVE_FILE, NATIVE_FILE_2]});
            const paths = await fs.openTauriFilePickerAsync({multiple: true});
            expect(paths).to.eql([VIRTUAL_FILE, VIRTUAL_FILE_2]);
            expect((await _lastCall("open")).properties).to.eql(["openFile", "multiSelections"]);
        });

        it(`should file picker return an array for multiple selection even if one file is selected`, async function () {
            await window.electronAppAPI.mockDialogs({open: [NATIVE_FILE]});
            expect(await fs.openTauriFilePickerAsync({multiple: true})).to.eql([VIRTUAL_FILE]);
        });

        it(`should file picker open a folder`, async function () {
            await window.electronAppAPI.mockDialogs({open: [NATIVE_DIR]});
            expect(await fs.openTauriFilePickerAsync({directory: true})).to.eql(VIRTUAL_DIR);
            expect((await _lastCall("open")).properties).to.eql(["openDirectory"]);
        });

        it(`should file picker open multiple folders`, async function () {
            await window.electronAppAPI.mockDialogs({open: [NATIVE_DIR]});
            expect(await fs.openTauriFilePickerAsync({directory: true, multiple: true})).to.eql([VIRTUAL_DIR]);
            expect((await _lastCall("open")).properties).to.eql(["openDirectory", "multiSelections"]);
        });

        it(`should file picker return null if the user cancels`, async function () {
            await window.electronAppAPI.mockDialogs({});
            expect(await fs.openTauriFilePickerAsync({defaultPath: NATIVE_DIR})).to.be.null;
            expect(await fs.openTauriFilePickerAsync({multiple: true})).to.be.null;
            expect(await fs.openTauriFilePickerAsync({directory: true})).to.be.null;
        });

        it(`should the dialogs not modify the options passed in`, async function () {
            await window.electronAppAPI.mockDialogs({open: [NATIVE_FILE], save: NATIVE_FILE});
            const openOptions = {title: "Open"}, saveOptions = {title: "Save"};
            await fs.openTauriFilePickerAsync(openOptions);
            await fs.openTauriFileSaveDialogueAsync(saveOptions);
            expect(openOptions).to.eql({title: "Open"});
            expect(saveOptions).to.eql({title: "Save"});
        });

        if(IS_WINDOWS){
            it(`windows: should dialogs return network share (UNC) paths`, async function () {
                await window.electronAppAPI.mockDialogs({
                    open: ["\\\\server\\share\\dir\\a.txt"], save: "\\\\server\\share\\b.txt"
                });
                expect(await fs.openTauriFilePickerAsync()).to.eql("/tauri/unc/server/share/dir/a.txt");
                expect(await fs.openTauriFileSaveDialogueAsync()).to.eql("/tauri/unc/server/share/b.txt");
            });
        }
    });
}
