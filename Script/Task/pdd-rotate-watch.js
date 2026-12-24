/*
拼多多 CK 轮换观察（临时诊断）— Surge 版
适配: MartinsKing
版本: v2.0.0（2026-12-24）

响应侧观察：检查拼多多接口的响应头（accesstoken 头、
Set-Cookie 的 PDDAccessToken）和响应正文（PDDAccessToken /
accesstoken / access_token / accessToken 字段）里是否下发
token，只记录接口路径、来源和与当前 CK 是否相同，不存
token 值。定位到换 CK 的接口后删模块。
*/

const SEEN_KEY = "pdd_rotate_watch_seen_v2";
const STATE_KEY = "pdd_surge_state_v1";

function fingerprint(s) {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    return h.toString(16);
}

function header(headers, name) {
    const keys = Object.keys(headers || {});
    for (let i = 0; i < keys.length; i++) {
        if (keys[i].toLowerCase() === name) {
            const v = headers[keys[i]];
            return Array.isArray(v) ? v.join("\n") : String(v || "");
        }
    }
    return "";
}

try {
    const url = String(($request && $request.url) || "");
    const match = url.match(/^https:\/\/([^/?#]+)([^?#]*)/);
    const path = match ? match[1] + match[2] : url;
    const headers = ($response && $response.headers) || {};
    const found = [];

    const hdrToken = header(headers, "accesstoken").trim();
    if (hdrToken.length >= 20) found.push({ source: "响应头 accesstoken", value: hdrToken });

    const cookieMatch = header(headers, "set-cookie").match(/PDDAccessToken=([^;\s]+)/);
    if (cookieMatch && cookieMatch[1].length >= 20) found.push({ source: "Set-Cookie PDDAccessToken", value: cookieMatch[1] });

    const body = typeof ($response && $response.body) === "string" ? $response.body : "";
    if (body && body.length <= 1048576 && /access_?token|PDDAccessToken/i.test(body)) {
        const re = /["']?(PDDAccessToken|accesstoken|access_token|accessToken)["']?\s*[:=]\s*["']([A-Za-z0-9_\-\.]{20,})["']/g;
        let m;
        while ((m = re.exec(body)) !== null) found.push({ source: "正文字段 " + m[1], value: m[2] });
    }

    if (found.length) {
        let current = "";
        try { current = String((JSON.parse($persistentStore.read(STATE_KEY) || "{}") || {}).token || ""); } catch (e) { current = ""; }
        let seen = {};
        try { seen = JSON.parse($persistentStore.read(SEEN_KEY) || "{}") || {}; } catch (e) { seen = {}; }
        let dirty = false;
        found.forEach(item => {
            const fp = fingerprint(item.value);
            const key = path + "|" + item.source + "|" + fp;
            if (seen[key]) return;
            seen[key] = Date.now();
            dirty = true;
            const relation = !current ? "当前无 CK 可比" : (item.value === current ? "与当前 CK 相同" : "与当前 CK 不同（疑似新下发）");
            console.log("[拼多多轮换观察] v2.0.0 " + path + " 经" + item.source + "下发 token，" + relation);
            if (current && item.value !== current) {
                $notification.post("拼多多轮换观察", "疑似换 CK 接口已定位", path + "（" + item.source + "）");
            }
        });
        if (dirty) {
            const keys = Object.keys(seen);
            if (keys.length > 200) keys.slice(0, keys.length - 200).forEach(k => delete seen[k]);
            $persistentStore.write(JSON.stringify(seen), SEEN_KEY);
        }
    }
} catch (e) { /* 诊断脚本绝不影响正常请求 */ }
$done({});
