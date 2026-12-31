import {existsSync, readdirSync, readFileSync, statSync, writeFileSync} from "node:fs";
import {join, relative, resolve, sep} from "node:path";
import {deflateRawSync} from "node:zlib";

const root = resolve(import.meta.dirname, "..");
const dist = resolve(root, "dist");
const archive = resolve(root, "package.zip");

if (!existsSync(resolve(dist, "index.js"))) {
    throw new Error("dist/index.js is missing; run npm run build first");
}

// SiYuan's local-package installer rejects archives whose entry names are not clean
// forward-slash relative paths. PowerShell's Compress-Archive writes backslash names on
// Windows ("i18n\en.json"), which fails with "invalid marketplace package path", so the
// zip is written directly with POSIX-style names.
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    }
    crcTable[n] = c >>> 0;
}

function crc32(buffer) {
    let crc = 0xFFFFFFFF;
    for (const byte of buffer) {
        crc = crcTable[(crc ^ byte) & 0xFF] ^ (crc >>> 8);
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
}

function dosDateTime(date) {
    const year = Math.max(1980, date.getFullYear());
    const time = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
    const day = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
    return {time, day};
}

function listFiles(dir) {
    const files = [];
    for (const entry of readdirSync(dir, {withFileTypes: true})) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
            files.push(...listFiles(full));
        } else if (entry.isFile()) {
            files.push(full);
        }
    }
    return files;
}

const files = listFiles(dist)
    .map((path) => ({path, name: relative(dist, path).split(sep).join("/")}))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

const locals = [];
const centrals = [];
let offset = 0;

for (const file of files) {
    const data = readFileSync(file.path);
    const name = Buffer.from(file.name, "utf8");
    const deflated = deflateRawSync(data, {level: 9});
    const method = deflated.length < data.length ? 8 : 0;
    const body = method === 8 ? deflated : data;
    const {time, day} = dosDateTime(statSync(file.path).mtime);
    const crc = crc32(data);

    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 file names
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(day, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    name.copy(local, 30);
    locals.push(local, body);

    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE((3 << 8) | 20, 4); // made by Unix, spec 2.0
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(day, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30); // extra field length
    central.writeUInt16LE(0, 32); // comment length
    central.writeUInt16LE(0, 34); // disk number
    central.writeUInt16LE(0, 36); // internal attributes
    central.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    name.copy(central, 46);
    centrals.push(central);

    offset += local.length + body.length;
}

const centralBuffer = Buffer.concat(centrals);
const eocd = Buffer.alloc(22);
eocd.writeUInt32LE(0x06054b50, 0);
eocd.writeUInt16LE(0, 4);
eocd.writeUInt16LE(0, 6);
eocd.writeUInt16LE(files.length, 8);
eocd.writeUInt16LE(files.length, 10);
eocd.writeUInt32LE(centralBuffer.length, 12);
eocd.writeUInt32LE(offset, 16);
eocd.writeUInt16LE(0, 20);

writeFileSync(archive, Buffer.concat([...locals, centralBuffer, eocd]));
console.log(`Packaged ${archive} (${files.length} files)`);