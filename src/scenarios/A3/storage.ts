import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";

// A3 originally used one local file per character. Keep A2's database separate.
const directory = fileURLToPath(new URL("../../../saves/A3/", import.meta.url));
function filename(name: string) {
    const key = Buffer.from(name.trim().toLowerCase()).toString("hex");
    if (!key || key.length > 200) throw new Error("Invalid character name");
    return path.join(directory, key + ".json");
}

export async function saveA3(name: string, data: object) {
    const target = filename(name);
    await mkdir(directory, { recursive: true });
    const temporary = path.join(directory, randomUUID() + ".tmp");
    await writeFile(temporary, JSON.stringify(data), { flag: "wx" });
    await rename(temporary, target);
}

export async function loadA3(name: string): Promise<object | null> {
    try {
        return JSON.parse(await readFile(filename(name), "utf8"));
    } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw e;
    }
}
