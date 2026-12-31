/**
 * 云对象存储上传辅助：
 * - 思源内置 S3（复用当前工作空间同步配置）
 * - 自定义云存储：阿里云 OSS / 腾讯云 COS / S3 兼容协议（AWS S3 / R2 / MinIO 等）
 * - 地址、对象键、公开链接推导
 * - 配置校验
 * - 纯 TypeScript 的 SHA-1 / HMAC-SHA1（OSS V1、COS XML）与 SHA-256 / HMAC-SHA256（S3 SigV4）
 *
 * 不依赖 Node 或浏览器专有 API，方便在插件前端与单元测试中共用。
 */

/** 自定义云存储支持的服务类型（S3 兼容服务也使用 SigV4 签名）。 */
export type IcsCloudProvider = "aliyun" | "tencent" | "s3";
/** 订阅文件托管方式：思源内置 S3（推荐）或自定义云存储。 */
export type IcsStorageProvider = "builtin" | "custom";

export interface CloudCredential {
    accessKeyId: string;
    secretKey: string;
    bucket: string;
    region: string;
    /** 仅 S3 兼容服务 / 思源内置 S3 使用：自定义 Endpoint。 */
    endpoint?: string;
    /** 仅 S3 兼容服务 / 思源内置 S3 使用：true 为路径样式（默认），false 为虚拟主机样式。 */
    pathStyle?: boolean;
}

export interface CloudUploadConfig extends CloudCredential {
    provider: IcsCloudProvider;
    prefix: string;
    publicBaseUrl: string;
    publicRead: boolean;
}

export interface SignedCloudPut {
    url: string;
    method: "PUT";
    contentType: string;
    /** 需要随请求一起发送的请求头（不含 Host，由 HTTP 客户端自动生成） */
    headers: Record<string, string>;
}

export type CloudCredentialProblem =
    | "missingKeyId"
    | "missingSecret"
    | "missingBucket"
    | "badBucket"
    | "missingRegion"
    | "badRegion"
    | "missingEndpoint"
    | "badEndpoint";

export const ICS_CONTENT_TYPE = "text/calendar; charset=utf-8";
/** 明确声明 inline，避免手机日历把订阅地址当作附件下载，并覆盖对象上可能残留的 attachment 元数据。 */
export const ICS_CONTENT_DISPOSITION = "inline";
export const CLOUD_CACHE_CONTROL = "no-cache";

const utf8 = (value: string): Uint8Array => new TextEncoder().encode(value);

function concatBytes(...parts: Uint8Array[]): Uint8Array {
    const total = parts.reduce((sum, part) => sum + part.length, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) {
        out.set(part, offset);
        offset += part.length;
    }
    return out;
}

/** SHA-1（按 RFC 3174），返回 20 字节摘要。 */
export function sha1Bytes(data: Uint8Array): Uint8Array {
    let h0 = 0x67452301;
    let h1 = 0xEFCDAB89;
    let h2 = 0x98BADCFE;
    let h3 = 0x10325476;
    let h4 = 0xC3D2E1F0;
    const bitLength = data.length * 8;
    const paddedLength = Math.ceil((data.length + 9) / 64) * 64;
    const padded = new Uint8Array(paddedLength);
    padded.set(data);
    padded[data.length] = 0x80;
    const view = new DataView(padded.buffer);
    view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x1_0000_0000), false);
    view.setUint32(paddedLength - 4, bitLength >>> 0, false);
    const w = new Uint32Array(80);
    for (let offset = 0; offset < paddedLength; offset += 64) {
        for (let t = 0; t < 16; t++) {
            w[t] = view.getUint32(offset + t * 4, false);
        }
        for (let t = 16; t < 80; t++) {
            const x = w[t - 3] ^ w[t - 8] ^ w[t - 14] ^ w[t - 16];
            w[t] = ((x << 1) | (x >>> 31)) >>> 0;
        }
        let a = h0;
        let b = h1;
        let c = h2;
        let d = h3;
        let e = h4;
        for (let t = 0; t < 80; t++) {
            let f: number;
            let k: number;
            if (t < 20) {
                f = (b & c) | (~b & d);
                k = 0x5A827999;
            } else if (t < 40) {
                f = b ^ c ^ d;
                k = 0x6ED9EBA1;
            } else if (t < 60) {
                f = (b & c) | (b & d) | (c & d);
                k = 0x8F1BBCDC;
            } else {
                f = b ^ c ^ d;
                k = 0xCA62C1D6;
            }
            const temp = ((((a << 5) | (a >>> 27)) >>> 0) + f + e + k + w[t]) >>> 0;
            e = d;
            d = c;
            c = ((b << 30) | (b >>> 2)) >>> 0;
            b = a;
            a = temp;
        }
        h0 = (h0 + a) >>> 0;
        h1 = (h1 + b) >>> 0;
        h2 = (h2 + c) >>> 0;
        h3 = (h3 + d) >>> 0;
        h4 = (h4 + e) >>> 0;
    }
    const out = new Uint8Array(20);
    const outView = new DataView(out.buffer);
    outView.setUint32(0, h0, false);
    outView.setUint32(4, h1, false);
    outView.setUint32(8, h2, false);
    outView.setUint32(12, h3, false);
    outView.setUint32(16, h4, false);
    return out;
}

export function hmacSha1Bytes(key: Uint8Array, message: Uint8Array): Uint8Array {
    const blockSize = 64;
    let normalizedKey = key.length > blockSize ? sha1Bytes(key) : key;
    const block = new Uint8Array(blockSize);
    block.set(normalizedKey);
    const ipad = new Uint8Array(blockSize);
    const opad = new Uint8Array(blockSize);
    for (let index = 0; index < blockSize; index++) {
        ipad[index] = block[index] ^ 0x36;
        opad[index] = block[index] ^ 0x5C;
    }
    const inner = sha1Bytes(concatBytes(ipad, message));
    return sha1Bytes(concatBytes(opad, inner));
}

export function toHex(bytes: Uint8Array): string {
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

const B64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function toBase64(bytes: Uint8Array): string {
    let out = "";
    for (let index = 0; index < bytes.length; index += 3) {
        const b0 = bytes[index];
        const b1 = index + 1 < bytes.length ? bytes[index + 1] : 0;
        const b2 = index + 2 < bytes.length ? bytes[index + 2] : 0;
        out += B64_ALPHABET[b0 >> 2];
        out += B64_ALPHABET[((b0 & 0x03) << 4) | (b1 >> 4)];
        out += index + 1 < bytes.length ? B64_ALPHABET[((b1 & 0x0F) << 2) | (b2 >> 6)] : "=";
        out += index + 2 < bytes.length ? B64_ALPHABET[b2 & 0x3F] : "=";
    }
    return out;
}

export function sha1Hex(value: string): string {
    return toHex(sha1Bytes(utf8(value)));
}

export function hmacSha1Hex(key: string, message: string): string {
    return toHex(hmacSha1Bytes(utf8(key), utf8(message)));
}

export function hmacSha1Base64(key: string, message: string): string {
    return toBase64(hmacSha1Bytes(utf8(key), utf8(message)));
}

const SHA256_K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const rotr32 = (value: number, shift: number): number => ((value >>> shift) | (value << (32 - shift))) >>> 0;

/** SHA-256（FIPS 180-4），返回 32 字节摘要。 */
export function sha256Bytes(data: Uint8Array): Uint8Array {
    const state = new Uint32Array([
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
        0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ]);
    const bitLength = data.length * 8;
    const paddedLength = Math.ceil((data.length + 9) / 64) * 64;
    const padded = new Uint8Array(paddedLength);
    padded.set(data);
    padded[data.length] = 0x80;
    const view = new DataView(padded.buffer);
    view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x1_0000_0000), false);
    view.setUint32(paddedLength - 4, bitLength >>> 0, false);
    const w = new Uint32Array(64);
    for (let offset = 0; offset < paddedLength; offset += 64) {
        for (let index = 0; index < 16; index++) {
            w[index] = view.getUint32(offset + index * 4, false);
        }
        for (let index = 16; index < 64; index++) {
            const s0 = (rotr32(w[index - 15], 7) ^ rotr32(w[index - 15], 18) ^ (w[index - 15] >>> 3)) >>> 0;
            const s1 = (rotr32(w[index - 2], 17) ^ rotr32(w[index - 2], 19) ^ (w[index - 2] >>> 10)) >>> 0;
            w[index] = (w[index - 16] + s0 + w[index - 7] + s1) >>> 0;
        }
        let a = state[0];
        let b = state[1];
        let c = state[2];
        let d = state[3];
        let e = state[4];
        let f = state[5];
        let g = state[6];
        let h = state[7];
        for (let index = 0; index < 64; index++) {
            const s1 = (rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25)) >>> 0;
            const ch = ((e & f) ^ (~e & g)) >>> 0;
            const temp1 = (h + s1 + ch + SHA256_K[index] + w[index]) >>> 0;
            const s0 = (rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22)) >>> 0;
            const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
            const temp2 = (s0 + maj) >>> 0;
            h = g;
            g = f;
            f = e;
            e = (d + temp1) >>> 0;
            d = c;
            c = b;
            b = a;
            a = (temp1 + temp2) >>> 0;
        }
        state[0] = (state[0] + a) >>> 0;
        state[1] = (state[1] + b) >>> 0;
        state[2] = (state[2] + c) >>> 0;
        state[3] = (state[3] + d) >>> 0;
        state[4] = (state[4] + e) >>> 0;
        state[5] = (state[5] + f) >>> 0;
        state[6] = (state[6] + g) >>> 0;
        state[7] = (state[7] + h) >>> 0;
    }
    const out = new Uint8Array(32);
    const outView = new DataView(out.buffer);
    for (let index = 0; index < 8; index++) {
        outView.setUint32(index * 4, state[index], false);
    }
    return out;
}

export function hmacSha256Bytes(key: Uint8Array, message: Uint8Array): Uint8Array {
    const blockSize = 64;
    const block = new Uint8Array(blockSize);
    block.set(key.length > blockSize ? sha256Bytes(key) : key);
    const ipad = new Uint8Array(blockSize);
    const opad = new Uint8Array(blockSize);
    for (let index = 0; index < blockSize; index++) {
        ipad[index] = block[index] ^ 0x36;
        opad[index] = block[index] ^ 0x5C;
    }
    const inner = sha256Bytes(concatBytes(ipad, message));
    return sha256Bytes(concatBytes(opad, inner));
}

export function sha256Hex(value: string): string {
    return toHex(sha256Bytes(utf8(value)));
}

export function hmacSha256Hex(key: string, message: string): string {
    return toHex(hmacSha256Bytes(utf8(key), utf8(message)));
}

export const normalizeCloudRegion = (provider: IcsCloudProvider, input: string): string => {
    let value = (input ?? "").trim().toLowerCase();
    value = value.replace(/^https?:\/\//, "").replace(/\/+$/, "");
    if (provider === "aliyun") {
        value = value.replace(/\.aliyuncs\.com$/, "");
        value = value.replace(/^oss-/, "");
    } else if (provider === "tencent") {
        value = value.replace(/\.myqcloud\.com$/, "");
        value = value.replace(/^cos\./, "");
    }
    return value;
};

/** 规范化 S3 Endpoint（补全协议、去掉末尾斜杠）。 */
export const normalizeCloudEndpoint = (input: string): string => {
    let value = (input ?? "").trim().slice(0, 300).replace(/\/+$/, "");
    if (!value) {
        return "";
    }
    if (!/^https?:\/\//i.test(value)) {
        value = `https://${value}`;
    }
    return value;
};

export const normalizeCloudBucket = (provider: IcsCloudProvider, input: string): string => {
    let value = (input ?? "").trim().toLowerCase();
    value = value.replace(/^https?:\/\//, "").replace(/\/+$/, "");
    if (value.includes("/")) {
        value = value.split("/")[0];
    }
    if (provider === "aliyun" && value.includes(".oss-")) {
        value = value.split(".oss-")[0];
    }
    if (provider === "tencent" && value.includes(".cos.")) {
        value = value.split(".cos.")[0];
    }
    return value;
};

/** 对象键（不含开头斜杠），前缀只允许安全字符并去掉首尾斜杠。 */
export const normalizeCloudPrefix = (input: string): string => {
    const cleaned = (input ?? "")
        .trim()
        .replace(/\\/g, "/")
        .split("/")
        .map((part) => part.replace(/[^A-Za-z0-9._-]/g, "-"))
        .filter((part) => part && part !== "." && part !== "..")
        .join("/")
        .replace(/^-+|-+$/g, "")
        .slice(0, 80);
    return cleaned || "ics";
};

export const buildCloudObjectKey = (token: string, prefix: string): string => {
    const safePrefix = normalizeCloudPrefix(prefix);
    return `${safePrefix}/task-habit-${token}.ics`;
};

/** 公网订阅链接的响应头检查：必须是 text/calendar，且不能以附件方式下载或触发 OSS 默认域名强制下载。 */
export const publicIcsHeaderIssue = (
    contentType: string,
    contentDisposition = "",
    forceDownload = false,
): "" | "contentType" | "forceDownload" | "attachment" => {
    const mime = (contentType ?? "").split(";")[0].trim().toLowerCase();
    if (mime !== "text/calendar") {
        return "contentType";
    }
    if (forceDownload) {
        return "forceDownload";
    }
    if (/^\s*attachment(?:\s*;|$)/i.test((contentDisposition ?? "").trim())) {
        return "attachment";
    }
    return "";
};

const encodeObjectPath = (objectKey: string): string => objectKey
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");

export const cloudEndpoint = (provider: IcsCloudProvider, bucket: string, region: string, endpoint = ""): string => {
    if (provider === "s3") {
        return normalizeCloudEndpoint(endpoint);
    }
    const cleanBucket = normalizeCloudBucket(provider, bucket);
    const cleanRegion = normalizeCloudRegion(provider, region);
    if (!cleanBucket || !cleanRegion) {
        return "";
    }
    return provider === "aliyun"
        ? `https://${cleanBucket}.oss-${cleanRegion}.aliyuncs.com`
        : `https://${cleanBucket}.cos.${cleanRegion}.myqcloud.com`;
};

export const normalizeCloudPublicBase = (input: string): string => {
    let value = (input ?? "").trim().slice(0, 200).replace(/\/+$/, "");
    if (!value) {
        return "";
    }
    if (!/^https?:\/\//i.test(value)) {
        value = `https://${value}`;
    }
    return value;
};

const bucketPattern = (provider: IcsCloudProvider): RegExp => {
    if (provider === "aliyun") {
        return /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
    }
    if (provider === "tencent") {
        return /^[a-z0-9][a-z0-9-]{1,61}-\d{4,}$/;
    }
    return /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
};

/** 解析 S3 目标地址：区分路径样式（path-style）与虚拟主机样式。 */
export const s3ObjectBase = (cred: Partial<CloudCredential> | undefined, objectKey = ""): string => {
    const endpoint = normalizeCloudEndpoint(cred?.endpoint ?? "");
    if (!endpoint) {
        return "";
    }
    try {
        const parsed = new URL(endpoint);
        const bucket = normalizeCloudBucket("s3", cred?.bucket ?? "");
        if (!bucket) {
            return "";
        }
        const basePath = parsed.pathname.replace(/\/+$/i, "");
        const keyPath = objectKey ? `/${encodeObjectPath(objectKey)}` : "";
        if (cred?.pathStyle === false) {
            return `${parsed.protocol}//${bucket}.${parsed.host}${basePath}${keyPath}`;
        }
        return `${parsed.protocol}//${parsed.host}${basePath}/${encodeURIComponent(bucket)}${keyPath}`;
    } catch {
        return "";
    }
};

export const cloudCredentialProblems = (provider: IcsCloudProvider, cred: Partial<CloudCredential> | undefined): CloudCredentialProblem[] => {
    const problems: CloudCredentialProblem[] = [];
    const value = cred ?? {};
    if (!(value.accessKeyId ?? "").trim()) {
        problems.push("missingKeyId");
    }
    if (!(value.secretKey ?? "").trim()) {
        problems.push("missingSecret");
    }
    const bucket = normalizeCloudBucket(provider, value.bucket ?? "");
    if (!bucket) {
        problems.push("missingBucket");
    } else if (!bucketPattern(provider).test(bucket) || bucket.includes("..")) {
        problems.push("badBucket");
    }
    const region = normalizeCloudRegion(provider, value.region ?? "");
    if (!region) {
        problems.push("missingRegion");
    } else {
        const regionOk = provider === "s3"
            ? /^[a-z0-9][a-z0-9-]*$/.test(region)
            : /^[a-z0-9]+(-[a-z0-9]+)+$/.test(region);
        if (!regionOk) {
            problems.push("badRegion");
        }
    }
    if (provider === "s3") {
        const endpoint = normalizeCloudEndpoint(value.endpoint ?? "");
        if (!endpoint) {
            problems.push("missingEndpoint");
        } else {
            try {
                const parsed = new URL(endpoint);
                if (!/^https?:$/.test(parsed.protocol) || !parsed.hostname) {
                    problems.push("badEndpoint");
                }
            } catch {
                problems.push("badEndpoint");
            }
        }
    }
    return problems;
};

export const isCloudCredentialReady = (provider: IcsCloudProvider, cred: Partial<CloudCredential> | undefined): boolean =>
    cloudCredentialProblems(provider, cred).length === 0;

/** 思源内置 S3 是否已配置完整（endpoint / bucket / region / accessKey / secretKey）。 */
export const isBuiltinS3Configured = (cred: Partial<CloudCredential> | null | undefined): boolean => {
    if (!cred) {
        return false;
    }
    const value = cred as Partial<CloudCredential>;
    return Boolean(
        normalizeCloudEndpoint(value.endpoint ?? "")
        && normalizeCloudBucket("s3", value.bucket ?? "")
        && normalizeCloudRegion("s3", value.region ?? "")
        && (value.accessKeyId ?? "").trim()
        && (value.secretKey ?? "").trim(),
    );
};

/** 供 UI 展示/复制的公网订阅链接；配置不完整时返回空字符串。 */
export const cloudPublicUrl = (
    provider: IcsCloudProvider,
    cred: Partial<CloudCredential> | undefined,
    token: string,
    prefix: string,
    publicBaseUrl: string,
): string => {
    if (!token || !isCloudCredentialReady(provider, cred)) {
        return "";
    }
    const endpoint = provider === "s3"
        ? s3ObjectBase(cred)
        : cloudEndpoint(provider, cred?.bucket ?? "", cred?.region ?? "");
    const base = normalizeCloudPublicBase(publicBaseUrl) || endpoint;
    if (!base) {
        return "";
    }
    return `${base.replace(/\/+$/, "")}/${encodeObjectPath(buildCloudObjectKey(token, prefix))}`;
};

/** 上传目标指纹：配置或令牌变化后，旧链接不再展示，必须重新上传成功才显示。 */
export const cloudUploadIdentity = (
    provider: IcsCloudProvider,
    cred: Partial<CloudCredential> | undefined,
    token: string,
    prefix: string,
    publicBaseUrl: string,
    publicRead: boolean,
): string => JSON.stringify([
    provider,
    normalizeCloudBucket(provider, cred?.bucket ?? ""),
    normalizeCloudRegion(provider, cred?.region ?? ""),
    normalizeCloudPrefix(prefix),
    normalizeCloudPublicBase(publicBaseUrl),
    publicRead ? 1 : 0,
    token,
    ...(provider === "s3"
        ? [normalizeCloudEndpoint(cred?.endpoint ?? ""), cred?.pathStyle === false ? "vhost" : "path"]
        : []),
]);

const encodeCosValue = (value: string): string => encodeURIComponent(value)
    .replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);

/** 生成带签名的 PUT 请求描述；只做纯计算，不发送网络请求。payload 仅 S3 SigV4 需要。 */
export const signCloudPut = (config: CloudUploadConfig, objectKey: string, now: Date = new Date(), payload = ""): SignedCloudPut => {
    const provider = config.provider;
    if (provider === "s3") {
        return signS3Put(config, objectKey, now, payload);
    }
    const bucket = normalizeCloudBucket(provider, config.bucket);
    const region = normalizeCloudRegion(provider, config.region);
    const keyId = config.accessKeyId.trim();
    const secret = config.secretKey.trim();
    const host = provider === "aliyun"
        ? `${bucket}.oss-${region}.aliyuncs.com`
        : `${bucket}.cos.${region}.myqcloud.com`;
    const encodedPath = encodeObjectPath(objectKey);
    const url = `https://${host}/${encodedPath}`;
    const date = now.toUTCString();
    const cacheControl = CLOUD_CACHE_CONTROL;

    if (provider === "aliyun") {
        // OSS V1 签名：VERB\nContent-MD5\nContent-Type\nDate\nCanonicalizedOSSHeaders + CanonicalizedResource
        const ossHeaders: Record<string, string> = {};
        if (config.publicRead) {
            ossHeaders["x-oss-object-acl"] = "public-read";
        }
        const canonicalOssHeaders = Object.keys(ossHeaders)
            .sort()
            .map((name) => `${name}:${ossHeaders[name]}\n`)
            .join("");
        const resource = `/${bucket}/${objectKey}`;
        const stringToSign = `PUT\n\n${ICS_CONTENT_TYPE}\n${date}\n${canonicalOssHeaders}${resource}`;
        const signature = hmacSha1Base64(secret, stringToSign);
        return {
            url,
            method: "PUT",
            contentType: ICS_CONTENT_TYPE,
            headers: {
                Date: date,
                Authorization: `OSS ${keyId}:${signature}`,
                "Content-Type": ICS_CONTENT_TYPE,
                "Content-Disposition": ICS_CONTENT_DISPOSITION,
                "Cache-Control": cacheControl,
                ...ossHeaders,
            },
        };
    }

    // 腾讯云 COS XML 签名（q-sign-algorithm=sha1）
    const startSeconds = Math.floor(now.getTime() / 1000);
    const keyTime = `${startSeconds};${startSeconds + 900}`;
    const signKey = hmacSha1Hex(secret, keyTime);
    const headersToSign: Record<string, string> = {
        "content-disposition": ICS_CONTENT_DISPOSITION,
        "content-type": ICS_CONTENT_TYPE,
        date,
        host,
    };
    if (config.publicRead) {
        headersToSign["x-cos-acl"] = "public-read";
    }
    const headerNames = Object.keys(headersToSign).sort();
    const headerList = headerNames.map(encodeCosValue).join(";");
    const httpHeaders = headerNames
        .map((name) => `${encodeCosValue(name)}=${encodeCosValue(headersToSign[name])}`)
        .join("&");
    const httpString = `put\n/${encodedPath}\n\n${httpHeaders}\n`;
    const stringToSign = `sha1\n${keyTime}\n${sha1Hex(httpString)}\n`;
    const signature = hmacSha1Hex(signKey, stringToSign);
    const authorization = [
        "q-sign-algorithm=sha1",
        `q-ak=${keyId}`,
        `q-sign-time=${keyTime}`,
        `q-key-time=${keyTime}`,
        `q-header-list=${headerList}`,
        "q-url-param-list=",
        `q-signature=${signature}`,
    ].join("&");
    return {
        url,
        method: "PUT",
        contentType: ICS_CONTENT_TYPE,
        headers: {
            Date: date,
            Authorization: authorization,
            "Content-Type": ICS_CONTENT_TYPE,
            "Content-Disposition": ICS_CONTENT_DISPOSITION,
            "Cache-Control": cacheControl,
            ...(config.publicRead ? {"x-cos-acl": "public-read"} : {}),
        },
    };
};

const awsEncode = (value: string): string => encodeURIComponent(value)
    .replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);

/** AWS Signature Version 4（S3 / R2 / MinIO 等 S3 兼容协议）。 */
const signS3Put = (config: CloudUploadConfig, objectKey: string, now: Date, payload: string): SignedCloudPut => {
    const endpoint = normalizeCloudEndpoint(config.endpoint ?? "");
    if (!endpoint) {
        throw new Error("S3 endpoint is missing");
    }
    const parsed = new URL(endpoint);
    const bucket = normalizeCloudBucket("s3", config.bucket);
    const region = normalizeCloudRegion("s3", config.region) || "us-east-1";
    const keyId = config.accessKeyId.trim();
    const secret = config.secretKey.trim();
    const basePath = parsed.pathname.replace(/\/+$/i, "");
    const pathStyle = config.pathStyle !== false;
    const host = pathStyle ? parsed.host : `${bucket}.${parsed.host}`;
    const canonicalUri = pathStyle
        ? `${basePath}/${awsEncode(bucket)}/${encodeObjectPath(objectKey)}`
        : `${basePath}/${encodeObjectPath(objectKey)}`;
    const url = `${parsed.protocol}//${host}${canonicalUri.startsWith("/") ? canonicalUri : `/${canonicalUri}`}`;
    const amzDate = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = toHex(sha256Bytes(utf8(payload)));
    const canonicalHeadersMap: Record<string, string> = {
        "cache-control": CLOUD_CACHE_CONTROL,
        "content-disposition": ICS_CONTENT_DISPOSITION,
        "content-type": ICS_CONTENT_TYPE,
        "host": host,
        "x-amz-content-sha256": payloadHash,
        "x-amz-date": amzDate,
        ...(config.publicRead ? {"x-amz-acl": "public-read"} : {}),
    };
    const headerNames = Object.keys(canonicalHeadersMap).sort();
    const canonicalHeaders = headerNames
        .map((name) => `${name}:${canonicalHeadersMap[name].trim().replace(/\s+/g, " ")}\n`)
        .join("");
    const signedHeaders = headerNames.join(";");
    const canonicalRequest = [
        "PUT",
        canonicalUri,
        "",
        canonicalHeaders,
        signedHeaders,
        payloadHash,
    ].join("\n");
    const scope = `${dateStamp}/${region}/s3/aws4_request`;
    const stringToSign = [
        "AWS4-HMAC-SHA256",
        amzDate,
        scope,
        toHex(sha256Bytes(utf8(canonicalRequest))),
    ].join("\n");
    const kDate = hmacSha256Bytes(utf8(`AWS4${secret}`), utf8(dateStamp));
    const kRegion = hmacSha256Bytes(kDate, utf8(region));
    const kService = hmacSha256Bytes(kRegion, utf8("s3"));
    const kSigning = hmacSha256Bytes(kService, utf8("aws4_request"));
    const signature = toHex(hmacSha256Bytes(kSigning, utf8(stringToSign)));
    const authorization = `AWS4-HMAC-SHA256 Credential=${keyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
    return {
        url,
        method: "PUT",
        contentType: ICS_CONTENT_TYPE,
        headers: {
            Authorization: authorization,
            "Content-Type": ICS_CONTENT_TYPE,
            "Content-Disposition": ICS_CONTENT_DISPOSITION,
            "Cache-Control": CLOUD_CACHE_CONTROL,
            "x-amz-content-sha256": payloadHash,
            "x-amz-date": amzDate,
            ...(config.publicRead ? {"x-amz-acl": "public-read"} : {}),
        },
    };
};

/** 从 OSS / COS / S3 的 XML 错误响应中提取 Code 与 Message，便于界面显示。 */
export const cloudErrorDetail = (body: string): string => {
    if (!body) {
        return "";
    }
    const code = /<Code>([\s\S]*?)<\/Code>/i.exec(body)?.[1]?.trim();
    const message = /<Message>([\s\S]*?)<\/Message>/i.exec(body)?.[1]?.trim();
    const parts = [code, message].filter((part): part is string => Boolean(part));
    if (parts.length > 0) {
        return parts.join(": ").slice(0, 240);
    }
    return body.replace(/\s+/g, " ").trim().slice(0, 200);
};