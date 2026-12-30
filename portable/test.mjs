import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
const folder='dist/Adventure 3/';
const elf=fs.readFileSync(folder+'Play Linux');
assert.equal(elf.toString('ascii',1,4),'ELF');
assert.equal(elf.readUInt16LE(18),62);
for(let i=0;i<elf.readUInt16LE(56);i++){
    assert.notEqual(elf.readUInt32LE(Number(elf.readBigUInt64LE(32))+i*elf.readUInt16LE(54)),3);
}
console.log('Linux x86-64 ELF without dynamic interpreter');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'a3-test-'));
const file=process.platform==='win32'?'Play Windows.exe':'Play Linux';
fs.copyFileSync(folder+file,path.join(temp,file));
const child=spawn(path.join(temp,file),[],{env:{...process.env,A3_NO_BROWSER:'1'}});
try {
    const url=String((await once(child.stdout,'data'))[0]).match(/http:\/\/\S+/)[0];
    const html=await (await fetch(url)).text();
    const source=html.split('<script>')[1].split('</script>')[0];
    const send=(route,opts)=>fetch(url+route,{...opts,headers:{...opts.headers,Origin:new URL(url).origin}});
    async function play(keys){
        const spans=[],el={style:{},classList:{remove(){}},addEventListener(){},appendChild(x){spans.push(x)},getElementsByTagName(){return spans}};
        const ctx=vm.createContext({document:{getElementById(id){return id==='a2-gift'?null:el},createElement(){return {dataset:{},style:{}}},addEventListener(t,fn){this[t]=fn}},window:el,console:{...console,log(){}},structuredClone,queueMicrotask,setTimeout:fn=>setTimeout(fn,0),clearTimeout,setInterval:()=>0,clearInterval,fetch:send});
        vm.runInContext(source,ctx);
        for(const key of keys) ctx.document.keydown({key});
        await wait(1400);
        const screen=spans.map(s=>s.textContent).join('').replace(/ +/g,' ');
        console.log(screen.slice(-400));
        return screen;
    }
    assert.match(await play(['Enter','Enter',...'Wren','Enter','Enter','Enter','y',...'save','Enter',...'save','Enter']),/Saved as Wren.*Saved as Wren/i);
    assert.equal(fs.readdirSync(path.join(temp,'Saves')).length,1);
    assert.match(await play(['Enter','ArrowUp','Enter',...'wren','Enter']),/Success.*Cherry Street/i);
    await send('quit',{method:'POST',headers:{'X-Adventure':'3'}});
    assert.equal((await once(child,'exit'))[0],0);
} finally {if(child.exitCode===null)child.kill();}
