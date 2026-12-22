/*
拼多多 CK 轮换观察（临时诊断）— Surge 版
适配: MartinsKing
版本: v1.0.0（2026-12-22）

用法: 装 PDD-RotateWatch 模块后不用管。只记录拼多多接口的
域名+路径+时间，不存任何凭证。CK 轮换时 pdddk 会把轮换前
的请求路径打进日志，用来定位换 token 的接口。定位完删模块。
*/

const WATCH_KEY = "pdd_rotate_watch_v1";
const MAX_ENTRIES = 300;

try {
    const url = String(($request && $request.url) || "");
    const match = url.match(/^https:\/\/([^/?#]+)([^?#]*)/);
    if (match) {
        let list = [];
        try { list = JSON.parse($persistentStore.read(WATCH_KEY) || "[]"); } catch (e) { list = []; }
        if (!Array.isArray(list)) list = [];
        const entry = match[1] + match[2];
        const now = Date.now();
        // 同一路径 60 秒内只记一次，避免埋点类请求刷满缓冲
        const last = list[list.length - 1];
        if (!last || last.p !== entry || now - last.t > 60000) {
            list.push({ t: now, p: entry });
            if (list.length > MAX_ENTRIES) list = list.slice(list.length - MAX_ENTRIES);
            $persistentStore.write(JSON.stringify(list), WATCH_KEY);
        }
    }
} catch (e) { /* 诊断脚本绝不影响正常请求 */ }
$done({});
