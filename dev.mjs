import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Share the last opened URL across nodemon restarts for this session only.
const session = mkdtempSync(join(tmpdir(), 'a2-dev-'));
try {
    const result = spawnSync('nodemon', {
        shell: process.platform === 'win32',
        stdio: 'inherit',
        env: { ...process.env, A2_DEV_SESSION: session },
    });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
} finally {
    rmSync(session, { recursive: true, force: true });
}
