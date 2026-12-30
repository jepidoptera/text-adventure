const notice = document.getElementById('status');
const quit = document.getElementById('quit');
if (!isA3) {
    function dismissIntro(event) {
        if (document.getElementById('a2-gift')) return;
        notice.textContent = 'Type save before quitting';
        document.removeEventListener('keydown', dismissIntro);
    }
    document.addEventListener('keydown', dismissIntro);
}
async function request(action, name='', body) {
    const response = await fetch(action+'?name='+encodeURIComponent(name), {
        method:'POST', headers:{'X-Adventure':'3'}, body
    });
    if (!response.ok) throw Error('Drive or launcher unavailable');
    return response.status === 204 ? null : response;
}
async function save(name, data) {
    quit.disabled = true;
    notice.textContent = 'Saving…';
    try {
        await request('save',name,JSON.stringify(data));
        notice.textContent = 'Saved ' + name + ' locally';
    } catch (error) {
        notice.textContent = 'Save failed. Check free space and the launcher, then retry.';
        throw error;
    } finally { quit.disabled = false; }
}
async function load(name) {
    try {
        const result = await request('load',name);
        return result ? await result.json() : null;
    } catch (error) {
        notice.textContent = 'Cannot read the save. Check the file and launcher.';
        if (isA3) throw error;
        return null;
    }
}
window.addEventListener('beforeunload', event => {
    if (quit.disabled) {event.preventDefault();event.returnValue=true;}
});
const heartbeat = setInterval(()=>request('ping').catch(()=>{
    notice.textContent = 'Launcher disconnected. Check the launcher before saving.';
}),30000);
quit.onclick = async () => {
    quit.blur();
    if (!confirm('Quit the game? Any progress since your last save will be lost.')) return;
    clearInterval(heartbeat);
    game.shutdown();
    await request('quit').catch(()=>{});
    document.body.textContent = 'Game closed. You can close this tab.';
};
