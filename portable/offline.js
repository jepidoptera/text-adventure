const cache = new Map();
function require(id) {
    if (!cache.has(id)) {
        cache.set(id, {});
        modules[id](cache.get(id), require);
    }
    return cache.get(id);
}

const memory = new Map();
const saveKey = name => 'adventure3.v1.' + name.trim().toLowerCase();
let lastName = '';
const folderButton = document.getElementById('folder');
const browserButton = document.getElementById('browser');
const destination = document.getElementById('destination');
const supported = typeof window.showDirectoryPicker === 'function';
let directory;
let browserOnly = !supported;
let writing = false;
function statusMessage(text) {
    destination.textContent = destination.title = text;
    folderButton.hidden = !supported;
    browserButton.hidden = browserOnly;
}
statusMessage(supported ? 'Choose a folder on your flash drive' : 'Browser saves only. Use Chromium for USB saves.');

async function chooseFolder() {
    try {
        const selected = await window.showDirectoryPicker({id:'adventure3', mode:'readwrite'});
        directory = selected;
        browserOnly = false;
        statusMessage('Save folder • ' + directory.name);
        return true;
    } catch (error) {
        if (error.name !== 'AbortError') alert('Cannot access this folder. Choose a writable subfolder on the flash drive and allow editing.');
        return false;
    }
}
folderButton.onclick = function () {
    this.blur();
    if (!writing) return chooseFolder();
};
browserButton.onclick = function () {
    this.blur();
    if (writing) return;
    directory = null;
    browserOnly = true;
    statusMessage('Browser saves only');
};
async function ensureDestination() {
    if (!browserOnly && !directory && !await chooseFolder()) throw Error('No folder selected');
}
function filename(name) {
    const encoded = encodeURIComponent(name.trim().toLowerCase());
    if (!encoded || encoded.length > 220) throw Error('Invalid character name');
    return 'Adventure 3 - ' + encoded + '.json';
}
async function lookup(name) {
    await ensureDestination();
    if (directory) {
        try {
            const handle = await directory.getFileHandle(filename(name));
            return await (await handle.getFile()).text();
        } catch (error) {
            if (error.name === 'NotFoundError') return null;
            statusMessage('Read failed • Check the drive and reselect the folder');
            throw error;
        }
    }
    const key = saveKey(name);
    if (memory.has(key)) return memory.get(key);
    try { return localStorage.getItem(key); } catch { return null; }
}
async function save(name, data) {
    const key = saveKey(name);
    const json = JSON.stringify(data);
    await ensureDestination();
    lastName = name;
    if (directory) {
        writing = true;
        statusMessage('Saving to ' + directory.name + '…');
        let stream;
        try {
            const handle = await directory.getFileHandle(filename(name), {create:true});
            stream = await handle.createWritable();
            await stream.write(json);
            await stream.close();
            statusMessage('Saved • ' + directory.name + ' / ' + name);
        } catch (error) {
            if (stream) await stream.abort().catch(() => {});
            statusMessage('Save failed • Check the drive and type save again');
            alert('The file was not saved. Keep the game open, reconnect the drive, choose the folder again and retry.');
            throw error;
        } finally {
            writing = false;
        }
        return;
    }
    memory.set(key, json);
    try { localStorage.setItem(key, json); }
    catch { alert('This save is only in memory. Click Export save before closing this tab.'); }
}
async function load(name) {
    const json = await lookup(name);
    if (!json) return null;
    lastName = name;
    return JSON.parse(json);
}
document.getElementById('backup').onclick = async function () {
    this.blur();
    const name = prompt('Which saved character? Type save in the game first.', lastName);
    if (!name) return;
    let json;
    try { json = await lookup(name); }
    catch { return alert('Could not open the save folder.'); }
    if (!json) return alert('No save found for that name.');
    const link = document.createElement('a');
    link.download = 'Adventure 3 - ' + name + '.json';
    link.href = URL.createObjectURL(new Blob([json], {type:'application/json'}));
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
};
const picker = document.getElementById('file');
document.getElementById('restore').onclick = function () { this.blur(); picker.click(); };
picker.onchange = async () => {
    const file = picker.files[0];
    if (!file) return;
    picker.value = '';
    try {
        const data = JSON.parse(await file.text());
        const s = data.state;
        if (![1, 2].includes(data.version) || !Number.isFinite(data.savedAt) || !s.desc[s.r] ||
            typeof s.name !== 'string' || !s.name.trim() || !Array.isArray(s.obj)) throw Error();
        if (await lookup(s.name) && !confirm('Replace the existing save for ' + s.name + '?')) return;
        await save(s.name, data);
        alert('Imported ' + s.name + '. Use Load in the game and enter that name.');
    } catch { alert('Could not import this Adventure 3 save.'); }
};
window.addEventListener('beforeunload', event => {
    if (writing) {
        event.preventDefault();
        event.returnValue = true;
    }
});

const {A3} = require('src/scenarios/A3/game.js');
const game = new A3({send(json) {
    queueMicrotask(() => processResponse(JSON.parse(json)));
}}, save, load);
function sendCommand(command) { game.process_input(command.input); }
initializeInputHandler();
initializeDisplay();
game.start();
