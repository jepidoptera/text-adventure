import ts from 'typescript';
import {readFileSync, writeFileSync} from 'node:fs';
import {posix} from 'node:path';
import {fileURLToPath} from 'node:url';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const read = path => readFileSync(path, 'utf8');
const asset = (file, type) => 'data:' + type + ';base64,' + readFileSync('public/' + file).toString('base64');

// Follow only runtime imports, leaving the server, personal saves and .env out.
const modules = new Map();
function compile(id) {
    if (modules.has(id)) return;
    modules.set(id, '');
    const file = id.replace(/\.js$/, '.ts');
    const {outputText} = ts.transpileModule(read(file), {
        fileName: file,
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
            experimentalDecorators: true }
    });
    const code = outputText.replace(/require\("([^"]+)"\)/g, (_, spec) => {
        if (!spec.startsWith('.')) throw Error('Unexpected dependency ' + spec);
        const dep = posix.join(posix.dirname(id), spec);
        compile(dep);
        return 'require(' + JSON.stringify(dep) + ')';
    });
    modules.set(id, JSON.stringify(id) + ': function(exports, require){\n' + code + '\n}');
}
compile('src/scenarios/A3/game.js');
const engine = read('public/qbengine.js')
    .replace(/const isA3 = .*;/, 'const isA3 = true;')
    .replace(/let token = .*;/, 'let token = null;')
    .replace('window.innerHeight / 600', '(window.innerHeight - 42) / 600')
    .replace('a3-map.gif', asset('a3-map.gif', 'image/gif'))
    .split('function handleReconnection()')[0];
const script = 'const modules = {\n' + [...modules.values()].join(',\n') + '\n};\n' +
    engine + '\n' + read('portable/offline.js');
new Function(script);
const css = read('public/style.css').replace('./PerfectDOSVGA437.ttf',asset('PerfectDOSVGA437.ttf','font/ttf'));
const html = read('public/index.html')
    .replace('Adventure 2 Deluxe','Adventure 3 Delux')
    .replace('<link rel="stylesheet" href="style.css">', () => '<style>' + css + `
body {flex-direction:column}
footer {height:40px;display:flex;align-items:center;gap:10px;font:14px system-ui;color:#ccc}
footer button {background:#222;color:white;border:1px solid #666;padding:4px 10px;cursor:pointer}
footer button:hover {color:cyan}
#destination {max-width:38vw;white-space:nowrap;text-overflow:ellipsis}
</style>`)
    .replace('<script src="qbengine.js"></script>', () => `<footer>
<button id="folder">Choose USB save folder</button>
<span id="destination" role="status"></span>
<button id="browser">Use browser saves</button>
<button id="backup">Export save</button><button id="restore">Import save</button>
<input type="file" hidden id="file" accept=".json">
</footer><script>` + script.replace(/<\/script/gi,'<\\/script') + '</script>');
writeFileSync('Adventure 3.html', html);
