import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
    buildCloudObjectKey,
    cloudCredentialProblems,
    cloudEndpoint,
    cloudErrorDetail,
    cloudPublicUrl,
    cloudUploadIdentity,
    hmacSha1Base64,
    hmacSha1Hex,
    hmacSha256Hex,
    isBuiltinS3Configured,
    isCloudCredentialReady,
    normalizeCloudBucket,
    normalizeCloudEndpoint,
    normalizeCloudPrefix,
    normalizeCloudPublicBase,
    normalizeCloudRegion,
    publicIcsHeaderIssue,
    s3ObjectBase,
    sha1Hex,
    sha256Hex,
    signCloudPut,
    type CloudUploadConfig,
} from "../src/core/cloud";
import {normalizeSettings} from "../src/core/settings";

test("SHA-1 与 HMAC-SHA1 标准向量", () => {
    assert.equal(sha1Hex("abc"), "a9993e364706816aba3e25717850c26c9cd0d89d");
    assert.equal(sha1Hex(""), "da39a3ee5e6b4b0d3255bfef95601890afd80709");
    assert.equal(hashCompat("The quick brown fox jumps over the lazy dog"), sha1Hex("The quick brown fox jumps over the lazy dog"));
    // RFC 2202 test case 2
    assert.equal(hmacSha1Hex("key", "The quick brown fox jumps over the lazy dog"), "de7c9b85b8b78aa6bc8a7a36f70a90701c9db4d9");
    assert.equal(hmacSha1Base64("key", "The quick brown fox jumps over the lazy dog"), "3nybhbi3iqa8ino29wqQcBydtNk=");
    assert.equal(hmacSha1Hex("k".repeat(80), "msg"), crypto.createHmac("sha1", "k".repeat(80)).update("msg").digest("hex"));
});

test("SHA-256 与 HMAC-SHA256 标准向量", () => {
    assert.equal(sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    assert.equal(sha256Hex(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    assert.equal(hmacSha256Hex("Jefe", "what do ya want for nothing?"), "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843");
    assert.equal(hmacSha256Hex("k".repeat(80), "msg"), crypto.createHmac("sha256", "k".repeat(80)).update("msg").digest("hex"));
});

test("阿里云 OSS 签名与 Node crypto 计算一致", () => {
    const now = new Date("2026-12-28T14:00:00Z");
    const config: CloudUploadConfig = {
        provider: "aliyun",
        accessKeyId: "LTAI5tTestKeyId",
        secretKey: "test-secret-key",
        bucket: "my-bucket",
        region: "cn-hangzhou",
        prefix: "ics",
        publicBaseUrl: "",
        publicRead: true,
    };
    const key = "ics/task-habit-thb0123456789abcdef.ics";
    const signed = signCloudPut(config, key, now);
    assert.equal(signed.method, "PUT");
    assert.equal(signed.url, "https://my-bucket.oss-cn-hangzhou.aliyuncs.com/ics/task-habit-thb0123456789abcdef.ics");
    assert.equal(signed.contentType, "text/calendar; charset=utf-8");
    assert.equal(signed.headers["Content-Type"], "text/calendar; charset=utf-8");
    assert.equal(signed.headers["Content-Disposition"], "inline");
    assert.equal(Object.values(signed.headers).some((value) => /attachment/i.test(value)), false);
    assert.equal(signed.headers.Date, "Mon, 28 Dec 2026 14:00:00 GMT");
    assert.equal(signed.headers["x-oss-object-acl"], "public-read");
    assert.equal(signed.headers["Cache-Control"], "no-cache");
    const stringToSign = `PUT\n\n${signed.contentType}\n${signed.headers.Date}\nx-oss-object-acl:public-read\n/my-bucket/${key}`;
    const expected = crypto.createHmac("sha1", config.secretKey).update(stringToSign).digest("base64");
    assert.equal(signed.headers.Authorization, `OSS ${config.accessKeyId}:${expected}`);

    const noAcl = signCloudPut({...config, publicRead: false, region: "oss-cn-beijing"}, key, now);
    assert.equal(noAcl.url, "https://my-bucket.oss-cn-beijing.aliyuncs.com/ics/task-habit-thb0123456789abcdef.ics");
    assert.equal(noAcl.headers["x-oss-object-acl"], undefined);
    const plainString = `PUT\n\n${noAcl.contentType}\n${noAcl.headers.Date}\n/my-bucket/${key}`;
    const plainSig = crypto.createHmac("sha1", config.secretKey).update(plainString).digest("base64");
    assert.equal(noAcl.headers.Authorization, `OSS ${config.accessKeyId}:${plainSig}`);
});

test("腾讯云 COS 签名与 Node crypto 计算一致", () => {
    const now = new Date("2026-12-28T14:00:00Z");
    const start = Math.floor(now.getTime() / 1000);
    const keyTime = `${start};${start + 900}`;
    const config: CloudUploadConfig = {
        provider: "tencent",
        accessKeyId: "AKIDtestSecretId",
        secretKey: "test-secret-key",
        bucket: "examplebucket-1250000000",
        region: "ap-shanghai",
        prefix: "ics",
        publicBaseUrl: "",
        publicRead: true,
    };
    const key = "ics/task-habit-thb0123456789abcdef.ics";
    const signed = signCloudPut(config, key, now);
    const host = "examplebucket-1250000000.cos.ap-shanghai.myqcloud.com";
    assert.equal(signed.url, `https://${host}/${key}`);
    assert.equal(signed.headers["Content-Type"], "text/calendar; charset=utf-8");
    assert.equal(signed.headers["Content-Disposition"], "inline");
    assert.equal(Object.values(signed.headers).some((value) => /attachment/i.test(value)), false);
    assert.equal(signed.headers.Date, "Mon, 28 Dec 2026 14:00:00 GMT");
    assert.equal(signed.headers["x-cos-acl"], "public-read");
    const signKey = crypto.createHmac("sha1", config.secretKey).update(keyTime).digest("hex");
    const enc = (value: string): string => encodeURIComponent(value);
    const headerNames = ["content-disposition", "content-type", "date", "host", "x-cos-acl"];
    const httpHeaders = [
        "content-disposition=inline",
        `content-type=${enc(signed.headers["Content-Type"])}`,
        `date=${enc(signed.headers.Date)}`,
        `host=${enc(host)}`,
        "x-cos-acl=public-read",
    ].join("&");
    const httpString = `put\n/${key}\n\n${httpHeaders}\n`;
    const httpHash = crypto.createHash("sha1").update(httpString).digest("hex");
    const stringToSign = `sha1\n${keyTime}\n${httpHash}\n`;
    const signature = crypto.createHmac("sha1", signKey).update(stringToSign).digest("hex");
    const expectedAuth = [
        "q-sign-algorithm=sha1",
        `q-ak=${config.accessKeyId}`,
        `q-sign-time=${keyTime}`,
        `q-key-time=${keyTime}`,
        `q-header-list=${headerNames.join(";")}`,
        "q-url-param-list=",
        `q-signature=${signature}`,
    ].join("&");
    assert.equal(signed.headers.Authorization, expectedAuth);

    const noAcl = signCloudPut({...config, publicRead: false}, key, now);
    assert.equal(noAcl.headers["x-cos-acl"], undefined);
    assert.ok(noAcl.headers.Authorization.includes("q-header-list=content-disposition;content-type;date;host&"));
    assert.ok(noAcl.headers.Authorization.includes("q-url-param-list=&"));
});

test("地域、存储桶、前缀与公网链接归一化", () => {
    assert.equal(normalizeCloudRegion("aliyun", "oss-cn-hangzhou"), "cn-hangzhou");
    assert.equal(normalizeCloudRegion("aliyun", "oss-cn-hangzhou.aliyuncs.com"), "cn-hangzhou");
    assert.equal(normalizeCloudRegion("tencent", "cos.ap-guangzhou"), "ap-guangzhou");
    assert.equal(normalizeCloudRegion("tencent", "https://cos.ap-guangzhou.myqcloud.com/"), "ap-guangzhou");
    assert.equal(normalizeCloudBucket("aliyun", "https://my-bucket.oss-cn-hangzhou.aliyuncs.com/ics"), "my-bucket");
    assert.equal(normalizeCloudBucket("tencent", "examplebucket-1250000000.cos.ap-shanghai.myqcloud.com"), "examplebucket-1250000000");
    assert.equal(normalizeCloudPrefix(" /my ics/2026/ "), "my-ics/2026");
    assert.equal(normalizeCloudPrefix(""), "ics");
    assert.equal(buildCloudObjectKey("thb0123456789abcdef", "siyuan/ics"), "siyuan/ics/task-habit-thb0123456789abcdef.ics");

    const cred = {accessKeyId: "id", secretKey: "secret", bucket: "my-bucket", region: "cn-hangzhou"};
    assert.equal(cloudEndpoint("aliyun", "my-bucket", "cn-hangzhou"), "https://my-bucket.oss-cn-hangzhou.aliyuncs.com");
    assert.equal(
        cloudPublicUrl("aliyun", cred, "thb0123456789abcdef", "ics", ""),
        "https://my-bucket.oss-cn-hangzhou.aliyuncs.com/ics/task-habit-thb0123456789abcdef.ics",
    );
    assert.equal(
        cloudPublicUrl("aliyun", cred, "thb0123456789abcdef", "ics", "https://cdn.example.com/"),
        "https://cdn.example.com/ics/task-habit-thb0123456789abcdef.ics",
    );
    assert.equal(normalizeCloudPublicBase("cdn.example.com/ics/"), "https://cdn.example.com/ics");
    assert.equal(cloudPublicUrl("aliyun", {...cred, secretKey: ""}, "thb0123456789abcdef", "ics", ""), "");
    const txCred = {accessKeyId: "id", secretKey: "secret", bucket: "examplebucket-1250000000", region: "ap-shanghai"};
    assert.equal(
        cloudPublicUrl("tencent", txCred, "thb0123456789abcdef", "ics", ""),
        "https://examplebucket-1250000000.cos.ap-shanghai.myqcloud.com/ics/task-habit-thb0123456789abcdef.ics",
    );
});

test("上传目标指纹：配置等价归一化，任一关键项变化都会产生新指纹", () => {
    const cred = {accessKeyId: "id", secretKey: "secret", bucket: "https://My-Bucket.oss-cn-hangzhou.aliyuncs.com/ics", region: "oss-cn-hangzhou"};
    const base = cloudUploadIdentity("aliyun", cred, "thb0123456789abcdef", "/ics/", "", true);
    assert.equal(base, cloudUploadIdentity("aliyun", {...cred, bucket: "my-bucket", region: "cn-hangzhou"}, "thb0123456789abcdef", "ics", "", true));
    assert.notEqual(base, cloudUploadIdentity("aliyun", {...cred, bucket: "my-bucket", region: "cn-hangzhou"}, "thb0123456789abcdef", "ics", "", false));
    assert.notEqual(base, cloudUploadIdentity("aliyun", {...cred, bucket: "my-bucket", region: "cn-hangzhou"}, "thb0123456789abcdef", "docs", "", true));
    assert.notEqual(base, cloudUploadIdentity("aliyun", {...cred, bucket: "my-bucket", region: "cn-hangzhou"}, "thb0123456789abcdef", "ics", "https://cdn.example.com", true));
    assert.notEqual(base, cloudUploadIdentity("aliyun", {...cred, bucket: "my-bucket", region: "cn-hangzhou"}, "thbffffffffffffffff", "ics", "", true));
    assert.notEqual(base, cloudUploadIdentity("tencent", {...cred, bucket: "examplebucket-1250000000", region: "ap-shanghai"}, "thb0123456789abcdef", "ics", "", true));
});

test("云存储配置校验与错误详情提取", () => {
    assert.deepEqual(cloudCredentialProblems("aliyun", {}), ["missingKeyId", "missingSecret", "missingBucket", "missingRegion"]);
    assert.deepEqual(
        cloudCredentialProblems("aliyun", {accessKeyId: "id", secretKey: "s", bucket: "A_BAD", region: "bad"}),
        ["badBucket", "badRegion"],
    );
    assert.ok(isCloudCredentialReady("aliyun", {accessKeyId: "id", secretKey: "s", bucket: "my-bucket", region: "cn-hangzhou"}));
    assert.ok(isCloudCredentialReady("tencent", {accessKeyId: "id", secretKey: "s", bucket: "examplebucket-1250000000", region: "ap-shanghai"}));
    assert.ok(!isCloudCredentialReady("tencent", {accessKeyId: "id", secretKey: "s", bucket: "my-bucket", region: "ap-shanghai"}));
    assert.equal(
        cloudErrorDetail("<Error><Code>SignatureDoesNotMatch</Code><Message>The request signature we calculated does not match</Message></Error>"),
        "SignatureDoesNotMatch: The request signature we calculated does not match",
    );
    assert.equal(cloudErrorDetail("plain error"), "plain error");
});

test("S3 兼容签名（SigV4）与 Node crypto 计算一致", () => {
    const now = new Date("2026-12-28T14:00:00Z");
    const config: CloudUploadConfig = {
        provider: "s3",
        accessKeyId: "AKIAIOSFODNN7EXAMPLE",
        secretKey: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY",
        bucket: "my-bucket",
        region: "us-east-1",
        endpoint: "https://s3.us-east-1.amazonaws.com",
        pathStyle: true,
        prefix: "ics",
        publicBaseUrl: "",
        publicRead: true,
    };
    const key = "ics/task-habit-thb0123456789abcdef.ics";
    const payload = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n";
    const signed = signCloudPut(config, key, now, payload);
    assert.equal(signed.url, `https://s3.us-east-1.amazonaws.com/my-bucket/${key}`);
    assert.equal(signed.headers["Content-Type"], "text/calendar; charset=utf-8");
    assert.equal(signed.headers["Content-Disposition"], "inline");
    assert.equal(Object.values(signed.headers).some((value) => /attachment/i.test(value)), false);
    assert.equal(signed.headers["x-amz-acl"], "public-read");
    assert.equal(signed.headers["Cache-Control"], "no-cache");
    const payloadHash = crypto.createHash("sha256").update(payload).digest("hex");
    assert.equal(signed.headers["x-amz-content-sha256"], payloadHash);
    assert.equal(signed.headers["x-amz-date"], "20261228T140000Z");

    const canonicalHeaders = [
        "cache-control:no-cache",
        "content-disposition:inline",
        "content-type:text/calendar; charset=utf-8",
        "host:s3.us-east-1.amazonaws.com",
        "x-amz-acl:public-read",
        `x-amz-content-sha256:${payloadHash}`,
        "x-amz-date:20261228T140000Z",
    ].join("\n") + "\n";
    const signedHeaders = "cache-control;content-disposition;content-type;host;x-amz-acl;x-amz-content-sha256;x-amz-date";
    const canonicalRequest = `PUT\n/my-bucket/${key}\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
    const scope = "20261228/us-east-1/s3/aws4_request";
    const stringToSign = `AWS4-HMAC-SHA256\n20261228T140000Z\n${scope}\n${crypto.createHash("sha256").update(canonicalRequest).digest("hex")}`;
    const hmac = (value: string | Buffer, message: string): Buffer => crypto.createHmac("sha256", value).update(message).digest();
    const kDate = hmac(`AWS4${config.secretKey}`, "20261228");
    const kRegion = hmac(kDate, "us-east-1");
    const kService = hmac(kRegion, "s3");
    const kSigning = hmac(kService, "aws4_request");
    const signature = crypto.createHmac("sha256", kSigning).update(stringToSign).digest("hex");
    assert.equal(
        signed.headers.Authorization,
        `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    );

    const noAcl = signCloudPut({...config, publicRead: false}, key, now, payload);
    assert.equal(noAcl.headers["x-amz-acl"], undefined);
    const virtualHost = signCloudPut({...config, pathStyle: false}, key, now, payload);
    assert.equal(virtualHost.url, `https://my-bucket.s3.us-east-1.amazonaws.com/${key}`);
});

test("S3 地址、公网链接与内置 S3 配置校验", () => {
    assert.equal(normalizeCloudEndpoint("s3.us-east-1.amazonaws.com/"), "https://s3.us-east-1.amazonaws.com");
    const cred = {
        accessKeyId: "id",
        secretKey: "secret",
        bucket: "my-bucket",
        region: "us-east-1",
        endpoint: "https://s3.us-east-1.amazonaws.com",
        pathStyle: true,
    };
    assert.equal(s3ObjectBase(cred, "ics/task-habit-thb0123456789abcdef.ics"), "https://s3.us-east-1.amazonaws.com/my-bucket/ics/task-habit-thb0123456789abcdef.ics");
    assert.equal(
        cloudPublicUrl("s3", cred, "thb0123456789abcdef", "ics", ""),
        "https://s3.us-east-1.amazonaws.com/my-bucket/ics/task-habit-thb0123456789abcdef.ics",
    );
    assert.equal(
        cloudPublicUrl("s3", cred, "thb0123456789abcdef", "ics", "https://cdn.example.com/"),
        "https://cdn.example.com/ics/task-habit-thb0123456789abcdef.ics",
    );
    assert.deepEqual(cloudCredentialProblems("s3", {}), ["missingKeyId", "missingSecret", "missingBucket", "missingRegion", "missingEndpoint"]);
    assert.ok(isCloudCredentialReady("s3", cred));
    assert.ok(isBuiltinS3Configured(cred));
    assert.ok(!isBuiltinS3Configured({...cred, secretKey: ""}));
    assert.ok(!isBuiltinS3Configured({...cred, endpoint: ""}));
});

test("设置归一化新增云存储默认值与字段限制", () => {
    const defaults = normalizeSettings({});
    assert.equal(defaults.ics.cloud.provider, "builtin");
    assert.equal(defaults.ics.cloud.customService, "aliyun");
    assert.deepEqual(defaults.ics.cloud.aliyun, {accessKeyId: "", secretKey: "", bucket: "", region: ""});
    assert.deepEqual(defaults.ics.cloud.tencent, {accessKeyId: "", secretKey: "", bucket: "", region: ""});
    assert.deepEqual(defaults.ics.cloud.s3, {accessKeyId: "", secretKey: "", bucket: "", region: "", endpoint: ""});
    assert.equal(defaults.ics.cloud.prefix, "ics");
    assert.equal(defaults.ics.cloud.publicBaseUrl, "");
    assert.equal(defaults.ics.cloud.publicRead, true);

    const normalized = normalizeSettings({
        ics: {
            cloud: {
                provider: "tencent",
                aliyun: {accessKeyId: "  key-aliyun ", secretKey: " sec ", bucket: "My-Bucket", region: "oss-cn-hangzhou"},
                tencent: {
                    accessKeyId: " AKID123 ",
                    secretKey: " secret ",
                    bucket: "examplebucket-1250000000.cos.ap-shanghai.myqcloud.com",
                    region: "cos.ap-shanghai",
                },
                s3: {
                    accessKeyId: " s3-id ",
                    secretKey: " s3-secret ",
                    bucket: "My-Bucket",
                    region: "us-east-1",
                    endpoint: "s3.us-east-1.amazonaws.com/",
                },
                prefix: " /Docs/ICS/ ",
                publicBaseUrl: "cdn.example.com/ics/",
                publicRead: false,
            },
        },
    });
    // 旧 provider=tencent 迁移到「自定义云存储 + 腾讯云 COS」，保留原凭据
    assert.equal(normalized.ics.cloud.provider, "custom");
    assert.equal(normalized.ics.cloud.customService, "tencent");
    assert.deepEqual(normalized.ics.cloud.aliyun, {
        accessKeyId: "key-aliyun",
        secretKey: "sec",
        bucket: "my-bucket",
        region: "cn-hangzhou",
    });
    assert.deepEqual(normalized.ics.cloud.tencent, {
        accessKeyId: "AKID123",
        secretKey: "secret",
        bucket: "examplebucket-1250000000",
        region: "ap-shanghai",
    });
    assert.deepEqual(normalized.ics.cloud.s3, {
        accessKeyId: "s3-id",
        secretKey: "s3-secret",
        bucket: "my-bucket",
        region: "us-east-1",
        endpoint: "https://s3.us-east-1.amazonaws.com",
    });
    assert.equal(normalized.ics.cloud.prefix, "Docs/ICS");
    assert.equal(normalized.ics.cloud.publicBaseUrl, "https://cdn.example.com/ics");
    assert.equal(normalized.ics.cloud.publicRead, false);

    const badProvider = normalizeSettings({ics: {cloud: {provider: "unknown", prefix: "///"}}});
    assert.equal(badProvider.ics.cloud.provider, "builtin");
    assert.equal(badProvider.ics.cloud.customService, "aliyun");
    assert.equal(badProvider.ics.cloud.prefix, "ics");
    assert.equal(badProvider.ics.cloud.publicRead, true);

    // 旧本机路径模式迁移为思源内置 S3，不再保留 local
    const legacyLocal = normalizeSettings({ics: {cloud: {provider: "local", baseUrl: "http://127.0.0.1:6806"}}});
    assert.equal(legacyLocal.ics.cloud.provider, "builtin");
    assert.equal("baseUrl" in legacyLocal.ics, false);

    const customS3 = normalizeSettings({ics: {cloud: {provider: "custom", customService: "s3"}}});
    assert.equal(customS3.ics.cloud.provider, "custom");
    assert.equal(customS3.ics.cloud.customService, "s3");
});

test("公网订阅响应头检查与固定对象键", () => {
    assert.equal(publicIcsHeaderIssue("text/calendar; charset=utf-8", ""), "");
    assert.equal(publicIcsHeaderIssue("TEXT/CALENDAR; charset=UTF-8", "inline"), "");
    assert.equal(publicIcsHeaderIssue("application/octet-stream"), "contentType");
    assert.equal(publicIcsHeaderIssue("", ""), "contentType");
    assert.equal(publicIcsHeaderIssue("text/calendar", "attachment"), "attachment");
    assert.equal(publicIcsHeaderIssue("text/calendar", "attachment; filename=task-habit.ics"), "attachment");
    assert.equal(publicIcsHeaderIssue("text/calendar", "inline; filename=task-habit.ics"), "");
    assert.equal(publicIcsHeaderIssue("text/calendar; charset=utf-8", "attachment", true), "forceDownload");
    assert.equal(publicIcsHeaderIssue("text/calendar", "", true), "forceDownload");

    const first = buildCloudObjectKey("thb0123456789abcdef", "ics");
    assert.equal(first, "ics/task-habit-thb0123456789abcdef.ics");
    assert.equal(buildCloudObjectKey("thb0123456789abcdef", "/ics/"), first);
});

function hashCompat(value: string): string {
    return crypto.createHash("sha1").update(value).digest("hex");
}