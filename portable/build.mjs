import ts from 'typescript';
import {readFileSync, writeFileSync} from 'node:fs';
import {posix} from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdirSync, copyFileSync, existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';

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
const gift = process.argv.includes('--gift');
const scenario = gift ? 'A2D' : 'A3';
compile('src/scenarios/'+scenario+'/game.js');
const engine = read('public/qbengine.js')
    .replace(/const isA3 = .*;/, 'const isA3 = '+!gift+';')
    .replace(/let token = .*;/, 'let token = null;')
    .replace('window.innerHeight / 600', '(window.innerHeight - 42) / 600')
    .replace('a3-map.gif', asset('a3-map.gif', 'image/gif'))
    .split('function handleReconnection()')[0];
const native = gift || process.argv.includes('--native');
const offline = read('portable/offline.js');
const adapter = native ? offline.slice(0,offline.indexOf('const memory')) +
    read('portable/native.js') + '\n' + offline.slice(offline.indexOf('const {A3}'))
        .replaceAll('A3',scenario)
        .replace('game.process_input(command.input)', 'game.process_input(String(command.input))')
        .replace('initializeInputHandler();', 'if (!document.getElementById("a2-gift")) initializeInputHandler();') : offline;
const script = 'const modules = {\n' + [...modules.values()].join(',\n') + '\n};\n' +
    engine + '\n' + adapter;
new Function(script);
const css = read('public/style.css').replace('./PerfectDOSVGA437.ttf',asset('PerfectDOSVGA437.ttf','font/ttf'));
const html = read('public/index.html')
    .replace('Adventure 2 Deluxe',gift ? 'Adventure 2 Deluxe' : 'Adventure 3 Delux')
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
if (!native) {
    writeFileSync('Adventure 3.html', html);
} else {
    const work = resolve(gift ? 'node_modules/.gift-build' : 'node_modules/.a3-build');
    const out = resolve(gift ? 'dist' : 'dist/Adventure 3');
    mkdirSync(work,{recursive:true});
    mkdirSync(gift ? out : out+'/Saves',{recursive:true});
    writeFileSync(work+'/game.html',html.replace(/<footer>[\s\S]*?<\/footer>/,
        '<footer><span id="status" role="status">'+(gift ? 'Press any key to begin' : 'Type save to write to the Saves folder')+'</span><button id="quit">Quit game</button></footer>'));
    copyFileSync('portable/main.go',work+'/main.go');
    const localGo = resolve('node_modules/go/bin/go.exe');
    const go = existsSync(localGo) ? localGo : 'go';
    if (gift) {
        copyFileSync('portable/gift.go',work+'/gift.go');
        copyFileSync('portable/gift.html',work+'/gift.html');
        const mac = process.argv.includes('--mac');
        const sources = ['main.go','gift.go'];
        if (mac) {
            copyFileSync('portable/mac.go',work+'/mac.go');
            sources.push('mac.go');
            execFileSync('python',['portable/package_mac.py','prepare'],{stdio:'inherit'});
        }
        for (const arch of mac ? ['amd64','arm64'] : ['amd64']) {
            const output = mac ? 'Present-'+arch : 'Present';
            execFileSync(go,['build','-trimpath','-ldflags=-s -w','-o',output,...sources],{
                cwd:work,stdio:'inherit',env:{...process.env,GOOS:mac?'darwin':'linux',GOARCH:arch,CGO_ENABLED:'0',
                    GOCACHE:resolve('node_modules/.go-cache')}
            });
        }
        execFileSync('python',[mac?'portable/package_mac.py':'portable/package_gift.py'],{stdio:'inherit'});
    } else {
        for (const [os, file] of [['windows','Play Windows.exe'],['linux','Play Linux']]) {
            execFileSync(go,['build','-trimpath','-ldflags=-s -w','-o',out+'/'+file,'main.go'],{
                cwd:work,stdio:'inherit',env:{...process.env,GOOS:os,GOARCH:'amd64',CGO_ENABLED:'0',
                    GOCACHE:resolve('node_modules/.go-cache')}
            });
        }
        for (const file of ['linux.sh','Read me.txt']) {
            writeFileSync(out+'/'+file,read('portable/'+file).replaceAll('\r\n','\n'));
        }
    }
}
