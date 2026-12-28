const displayElement = document.getElementById('display');

const rows = 25; // Number of rows in the grid
const cols = 80; // Number of columns in the grid
let currentColor = { fg: 'black', bg: 'lightgray' };
let cursor = { x: 0, y: 0 };
let screenBuffer = Array.from({ length: rows }, () => Array(cols).fill({ char: ' ', fg: currentColor.fg, bg: currentColor.bg }));
const lineHistory = [];
let offset = 0;
let keyPrompt = '';
function scrollByLines(delta) {
    offset = Math.max(0, Math.min(lineHistory.length, offset + delta));
    displayElement.classList.toggle('scrollback-mode', offset > 0);
    renderScreen();
}

document.getElementById('older').onclick = () => scrollByLines(rows - 1);
document.getElementById('newer').onclick = () => scrollByLines(1 - rows);
document.getElementById('live').onclick = () => scrollByLines(-offset);
displayElement.addEventListener('wheel', event => {
    if (event.ctrlKey) return;
    event.preventDefault();
    scrollByLines(-Math.sign(event.deltaY) * 3);
}, { passive: false });

function fitScreen() {
    document.getElementById('game-container').style.zoom =
        Math.min(1.5, window.innerWidth / 800, window.innerHeight / 600);
}
window.addEventListener('resize', fitScreen);
fitScreen();
let continueLine = false;
let commandMode = 'input';
let socket;
let gameID;
let keepAliveInterval;
let inputBuffer = [];
let keyCallbacks = [];
const isA3 = new URLSearchParams(location.search).get('scenario')?.toUpperCase() === 'A3';
const debug = typeof location !== 'undefined' && new URLSearchParams(location.search).get('debug') === '1'
    ? console.log.bind(console) : undefined;
if (isA3) document.title = 'Adventure 3 Delux';
const tokenKey = isA3 ? 'a3Token' : 'gameToken';
let token = localStorage.getItem(tokenKey) || null;
let currentSessionID = null;
let activeBlinkIntervals = [];

// Set up the single global event listener
function initializeInputHandler() {
    document.addEventListener('keydown', (event) => {
        if (event.key === 'PageUp' || event.key === 'PageDown') {
            event.preventDefault();
            scrollByLines(event.key === 'PageUp' ? rows - 1 : 1 - rows);
            return;
        }
        if (offset) {
            if (event.key === 'Escape' || event.key.startsWith('Arrow')) {
                event.preventDefault();
                scrollByLines(event.key === 'ArrowUp' ? 1 : event.key === 'ArrowDown' ? -1 : -offset);
            }
            return;
        }
        const stroke = { key: event.key, repeat: event.repeat };
        if (keyCallbacks.length > 0) {
            // If there are waiting callbacks, resolve the next one
            const nextCallback = keyCallbacks.shift();
            nextCallback(stroke);
        } else {
            // Otherwise add to buffer
            inputBuffer.push(stroke);
        }
    });

}

// Central function for getting the next keystroke
function getNextStroke(sessionID = null) {
    return new Promise((resolve) => {
        if (sessionID && currentSessionID !== sessionID) {
            resolve(null); // Resolve with null if canceled or session ID mismatch
            return;
        }

        if (inputBuffer.length > 0) {
            // Resolve immediately if there's buffered input
            resolve(inputBuffer.shift());
        } else {
            // Otherwise, add to key callbacks
            keyCallbacks.push((stroke) => {
                if (!sessionID || currentSessionID === sessionID) {
                    resolve(stroke); // Resolve only for matching session
                } else {
                    resolve(null); // Resolve with null if canceled or mismatched
                }
            });
        }
    });
}

async function getNextKey(sessionID) {
    return (await getNextStroke(sessionID))?.key ?? null;
}

// Initialize the display with empty spans
function initializeDisplay() {
    displayElement.innerHTML = '';
    for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
            const span = document.createElement('span');
            span.textContent = ' ';
            span.dataset.x = x;
            span.dataset.y = y;
            displayElement.appendChild(span);
        }
    }
    clear();
}

// Function to update only changed cells
function renderScreen() {
    const spans = displayElement.getElementsByTagName('span');
    const start = lineHistory.length - offset;
    const visible = offset ? lineHistory.slice(start, start + rows)
        .concat(screenBuffer.slice(0, Math.max(0, rows - offset))) : screenBuffer;
    visible.forEach((row, y) => {
        // Draw over the live view only, never into the buffer or its history.
        if (keyPrompt && !offset && y === rows - 1) {
            row = Array.from(keyPrompt.slice(0, cols).padEnd(cols), char => ({ char, ...currentColor }));
        }
        row.forEach((cell, x) => {
            const index = y * cols + x;
            const span = spans[index];
            if (span.textContent !== cell.char ||
                span.style.color !== cell.fg ||
                span.style.backgroundColor !== cell.bg) {
                span.textContent = cell.char;
                span.style.color = cell.fg;
                span.style.backgroundColor = cell.bg;
            }
        });
    });
}

// Function to set current colors
function color(fg, bg) {
    currentColor.bg = bg || currentColor.bg;
    currentColor.fg = fg || currentColor.fg;
}

// Function to move the cursor to a specific location
function locate(x, y) {
    cursor.x = parseInt(x);
    cursor.y = parseInt(y) || cursor.y;
}

// Function to print text at the current cursor location with the current colors
function quote(text = '', extend = false) {
    function lineFeed() {
        // Scroll the buffer up
        lineHistory.push(screenBuffer.shift());
        if (lineHistory.length > 1000) lineHistory.shift();
        if (offset) offset = Math.min(lineHistory.length, offset + 1);
        screenBuffer.push(Array(cols).fill(null).map(() => { return { char: ' ', fg: currentColor.fg, bg: currentColor.bg } }));
        cursor.y = rows - 1;
    }

    for (let i = 0; i < text.length; i++) {
        if (cursor.x >= cols) {
            cursor.x = 0;
            cursor.y++;
        }
        if (text[i] === '\n') {
            cursor.x = 0;
            cursor.y++;
        }
        if (cursor.y >= rows) lineFeed();
        if (text[i] === '\n') continue;
        screenBuffer[cursor.y][cursor.x] = {
            char: text[i],
            fg: currentColor.fg,
            bg: currentColor.bg
        };
        cursor.x++;
    }
    if (cursor.y >= rows) lineFeed();
    if (!extend) {
        // fill in the line with background color
        for (let i = cursor.x; i < cols; i++) {
            screenBuffer[cursor.y][i] = { char: ' ', fg: currentColor.fg, bg: currentColor.bg };
        }
        cursor.x = 0;
        cursor.y++;
    }
}

// Synchronous input function with in-place updating
function query(promptText = '', sessionID, cancellable = false) {
    quote(promptText, true);
    renderScreen();

    return new Promise(async (resolve) => {
        let inputText = '';
        let initialX = cursor.x, initialY = cursor.y;

        // Store this as the current session when query starts
        const querySessionID = sessionID;

        // Set up blinking cursor
        const blink = setInterval(() => {
            // If session has changed, clear this interval and reject
            if (currentSessionID !== querySessionID) {
                clearInterval(blink);
                const index = activeBlinkIntervals.indexOf(blink);
                if (index > -1) activeBlinkIntervals.splice(index, 1);
                resolve(null);
                return;
            }

            const blinkLocation = [initialX + inputText.length, initialY];
            screenBuffer[blinkLocation[1]][blinkLocation[0]] = {
                char: '_',
                fg: currentColor.fg,
                bg: currentColor.bg
            };
            renderScreen();
            setTimeout(() => {
                // Check again in the clear timeout
                if (currentSessionID !== querySessionID) return;
                if (blinkLocation[0] < cursor.x || blinkLocation[1] < cursor.y) return;

                screenBuffer[blinkLocation[1]][blinkLocation[0]] = {
                    char: ' ',
                    fg: currentColor.fg,
                    bg: currentColor.bg
                };
                renderScreen();
            }, 400);
        }, 800);

        // Track this interval so we can clear it if needed
        activeBlinkIntervals.push(blink);

        while (true) {
            // Check if session has changed
            if (currentSessionID !== querySessionID) {
                clearInterval(blink);
                const index = activeBlinkIntervals.indexOf(blink);
                if (index > -1) activeBlinkIntervals.splice(index, 1);
                resolve(null);
                break;
            }

            const stroke = await getNextStroke(querySessionID);

            // null key means the session was canceled
            if (stroke === null) {
                clearInterval(blink);
                const index = activeBlinkIntervals.indexOf(blink);
                if (index > -1) activeBlinkIntervals.splice(index, 1);
                resolve(null);
                break;
            }

            const { key, repeat } = stroke;
            const erase = key === 'Backspace' || (cancellable && key === 'Delete');
            const cancel = cancellable && !repeat && (key === 'Escape' || (erase && !inputText));
            if (key === 'Enter' || cancel) {
                clearInterval(blink);
                const index = activeBlinkIntervals.indexOf(blink);
                if (index > -1) activeBlinkIntervals.splice(index, 1);
                quote('');
                // ESC is distinct from an empty submission and a stale session (null).
                resolve(cancel ? '\x1b' : inputText);
                break;
            } else if (erase) {
                inputText = inputText.slice(0, -1);
                locate(initialX, initialY);
                quote(inputText + '  ', true);
            } else if (key.length === 1) {
                inputText += key;
                locate(initialX, initialY);
                quote(inputText, true);
            }
            renderScreen();
        }
    });
}

async function optionBox(
    title, options,
    colorOptions = {
        box: { fg: 'lightgray', bg: 'black' },
        selected: { fg: 'black', bg: 'darkred' },
        background: currentColor.bg
    },
    default_option = 0,
    sessionID
) {
    // Store the session ID for this specific optionBox call
    const optionBoxSessionID = sessionID;

    previousColors = [currentColor.fg, currentColor.bg];
    let key = '';
    let selected = default_option;
    if (colorOptions.background) {
        color('black', colorOptions.background);
        clear();
    }

    boxWidth = Math.max(12, Math.max(...[title, ...options].map(option => option.length)) + 2);
    boxHeight = options.length + 1;
    boxTop = parseInt((rows - boxHeight) / 2);
    boxLeft = parseInt((cols - boxWidth) / 2);
    color(colorOptions.box.fg, colorOptions.box.bg);
    locate(boxLeft, boxTop);
    quote(` ${title}${' '.repeat(boxWidth - title.length - 1)}`, true);
    locate(boxLeft, boxTop + 1);
    quote('─'.repeat(boxWidth), true);

    while (key !== 'Enter') {
        // Check if the session has changed
        if (currentSessionID !== optionBoxSessionID) return null;

        if (key === 'ArrowUp') {
            selected = (selected - 1 + options.length) % options.length;
        } else if (key === 'ArrowDown') {
            selected = (selected + 1) % options.length;
        }
        for (let i = 0; i < options.length; i++) {
            locate(boxLeft, boxTop + 2 + i);
            if (i === selected) {
                color(colorOptions.selected.fg, colorOptions.selected.bg);
            } else {
                color(colorOptions.box.fg, colorOptions.box.bg);
            }
            quote(` ${options[i]}${' '.repeat(boxWidth - options[i].length - 1)}`, true);
        }
        renderScreen();
        key = await getNextKey(optionBoxSessionID);

        // If key is null, the session was canceled
        if (key === null) return null;
    }
    color(...previousColors);
    quote('');
    debug?.('chose', options[selected]);
    return selected;
}

function clear() {
    lineHistory.length = 0;
    offset = 0;
    displayElement.classList.remove('scrollback-mode');
    screenBuffer = Array.from(
        { length: rows },
        () => Array(cols).fill(null).map(() => { return { char: ' ', fg: currentColor.fg, bg: currentColor.bg } })
    );
    cursor.x = 0;
    cursor.y = 0;
}

async function processResponse(batch) {
    for (const line of batch) {
        debug?.(line);

        // Check if the command is input-related and has a sessionID
        if (line.sessionID) {
            currentSessionID = line.sessionID; // Update the active session ID
        }

        switch (line.command) {
            case 'a3map': {
                document.getElementById('a3-map')?.remove();
                if (line.visible) {
                    const map = new Image();
                    map.id = 'a3-map';
                    map.alt = 'Adventure 3 map. Press any key to close.';
                    map.src = 'a3-map.gif';
                    map.style.cssText = 'position:fixed;inset:0;margin:auto;max-width:100%;max-height:92%;z-index:1001;image-rendering:pixelated';
                    document.body.appendChild(map);
                }
                break;
            }
            case 'locate':
                locate(line.x, line.y);
                break;
            case 'color':
                color(line.fg, line.bg);
                break;
            case 'print':
                quote(('text' in line ? line.text : ''), line.extend);
                break;
            case 'getKey': {
                keyPrompt = line.prompt || '';
                // Advance a pending line feed so the prompt doesn't cover the last combat line.
                if (keyPrompt && cursor.y >= rows) quote('', true);
                renderScreen();
                const key = await getNextKey(currentSessionID);
                if (key !== null) {
                    keyPrompt = '';
                    sendCommand({ input: key });
                }
                break;
            }
            case 'input':
                const userInput = await query(line.prompt, currentSessionID, line.cancellable);
                if (userInput != null) sendCommand({ input: userInput });
                break;
            case 'clear':
                clear();
                break;
            case 'optionBox':
                const option = await optionBox(line.title, line.options, line.colors, line.default_option, currentSessionID);
                if (option !== null) sendCommand({ input: option });
                break;
        }
    }
    renderScreen();
}

function handleReconnection() {
    // Cancel any ongoing input operations
    currentSessionID = null;
    keyPrompt = '';

    // Clear all active blink intervals
    activeBlinkIntervals.forEach(interval => clearInterval(interval));
    activeBlinkIntervals = [];

    // Clear the input buffer and callbacks
    inputBuffer = [];
    keyCallbacks = [];

    // Reset the display if needed
    clear();
    renderScreen();
}

function initializeWebSocket() {
    const socketUrl = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;

    const connection = new WebSocket(socketUrl + (isA3 ? '/a3' : ''));
    socket = connection;
    let lastReply = Date.now();

    socket.onopen = function () {
        debug?.('Connected to WebSocket server');
        clearInterval(keepAliveInterval);

        // Call the reconnection handler to clean up any previous state
        handleReconnection();

        // Send the token to the server on connection
        const message = {
            type: 'connect',
            token: token, // Send the token stored in localStorage (or null if no token exists)
        };
        socket.send(JSON.stringify(message));

        // Start keepalive pings
        keepAliveInterval = setInterval(() => {
            if (Date.now() - lastReply > 90000) {
                // A sleeping machine can leave a half-open socket behind.
                clearInterval(keepAliveInterval);
                connection.onclose = connection.onmessage = null;
                connection.close();
                initializeWebSocket();
                return;
            }
            sendCommand({ type: 'keepalive' });
        }, 30000);
    };

    socket.onmessage = async function (event) {
        lastReply = Date.now();
        const response = JSON.parse(event.data);
        if (response.type === 'keepalive') return;

        if (response.type === 'token') {
            // Server sent a new token; store it in localStorage
            token = response.token;
            localStorage.setItem(tokenKey, token);

        } else {
            // Process regular game commands
            await processResponse(response);
        }
    };

    socket.onclose = function (event) {
        debug?.('Disconnected from WebSocket server');
        clearInterval(keepAliveInterval);
        if (event.code === 4001) return;
        // Attempt to reconnect after a delay
        setTimeout(initializeWebSocket, 5000);
    };

    socket.onerror = function (error) {
        console.error('WebSocket error:', error);
    };
}


function sendCommand(command) {
    if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(command));
    } else {
        console.error('WebSocket is not connected');
    }
}

// Start the game loop
initializeInputHandler();
initializeDisplay();
initializeWebSocket();
