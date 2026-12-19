/*
拼多多打卡（自动获取 CK）— Surge 版
来源: ZenmoFeiShi/Qx（TG@ZenMoFiShi）
原重写: https://raw.githubusercontent.com/ZenmoFeiShi/Qx/main/docs/qx/pdddk.snippet
适配: MartinsKing，2026-12-19

用法: 装 PDD-AutoSign 模块（或签到合集 + GetCookie），打开拼多多一次抓 CK，
每天 08:18/12:18 自动打卡，抽奖日不抽。CK 失效或久未刷新会通知，
临时开启 GetCookie 打开拼多多重抓即可。

[Script]
拼多多打卡 = type=cron,cronexp=18 8,12 * * *,script-path=https://raw.githubusercontent.com/ClydeTime/Surge/main/Script/Task/pdddk.js,timeout=60,wake-system=1
拼多多CK(App) = type=http-request,requires-body=0,pattern=^https:\/\/api\.pinduoduo\.com\/api\/,script-path=https://raw.githubusercontent.com/ClydeTime/Surge/main/Script/Task/pdddk.js

[MITM]
hostname = %APPEND% api.pinduoduo.com
*/

const PDD_STATE_KEY = "pdd_surge_state_v1";
const PDD_API_BASE = "https://m.pinduoduo.net/proxy/api/api";
const PDD_DEFAULT_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Model/iPhone15,3 phh_ios_version/8.35.0 phh_ios_build/202612071710 pversion/0";
const PDD_PAGE_URL = "https://m.pinduoduo.net/tandy_vase.html?__rp_name=xbrand_points_landing&_pdd_fs=1&_pdd_tc=ffffff&_pdd_sbs=1&access_from=home&anchor_module=point_sign_module";
const PDD_TOKEN_NOTIFY_INTERVAL = 6 * 60 * 60 * 1000;
const PDD_CK_AGE_WARN_MS = 20 * 24 * 60 * 60 * 1000;
const PDD_CK_AGE_WARN_INTERVAL = 7 * 24 * 60 * 60 * 1000;

function pddLowerHeaders(headers) {
    const map = {};
    const src = headers || {};
    Object.keys(src).forEach(function (key) {
        map[key.toLowerCase()] = String(src[key] || "");
    });
    return map;
}

function pddLoad() {
    try {
        const obj = JSON.parse($persistentStore.read(PDD_STATE_KEY) || "{}");
        return obj && typeof obj === "object" ? obj : {};
    } catch (e) {
        return {};
    }
}

function pddSave(state) {
    $persistentStore.write(JSON.stringify(state), PDD_STATE_KEY);
}

function pddNotify(title, body) {
    $notification.post(title, "", body || "");
}

function pddLog(text) {
    console.log("[拼多多打卡] " + text);
}

function pddError(err) {
    return (err && (err.message || err.error)) || String(err || "未知错误");
}

function pddSleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

function pddParseCookie(str) {
    const map = {};
    String(str || "").split(";").forEach(function (part) {
        const idx = part.indexOf("=");
        if (idx <= 0) return;
        const key = part.slice(0, idx).trim();
        const val = part.slice(idx + 1).trim();
        if (key === "pdd_user_id" || key === "pdd_user_uin" || key === "PDDAccessToken") map[key] = val;
    });
    return map;
}

function pddCookieLine(map) {
    return Object.keys(map || {}).filter(function (k) { return map[k] !== undefined && map[k] !== ""; })
        .map(function (k) { return k + "=" + map[k]; }).join("; ");
}

function pddMergeCookies(dst, src) {
    let changed = false;
    Object.keys(src || {}).forEach(function (key) {
        const val = String(src[key] === undefined ? "" : src[key]);
        if (!val) return;
        if (String(dst[key] === undefined ? "" : dst[key]) !== val) {
            dst[key] = val;
            changed = true;
        }
    });
    return changed;
}

function pddNum(val, fallback) {
    const n = Number(val);
    return isFinite(n) ? n : fallback;
}

function pddValidToken(token) {
    return !!token && token.length >= 8 && token !== "null" && token !== "undefined";
}

function pddCaptureRequest(req) {
    const url = String((req && req.url) || "");
    const headers = pddLowerHeaders(req && req.headers);
    const cookieMap = pddParseCookie(headers.cookie);
    const hdrToken = (headers.accesstoken || "").trim();
    const anti = (headers["anti-token"] || "").trim();
    // 无任何凭证相关请求头时直接放行，不触碰持久化存储，降低 MITM 唤醒成本
    if (!Object.keys(cookieMap).length && !pddValidToken(hdrToken) && anti.length < 20) return;

    const st = pddLoad();
    let dirty = false;
    let oldToken = st.token || "";

    const uidMatch = url.match(/[?&]pdduid=(\d+)/);
    const webBefore = st.cookies || {};
    const uidCandidate = (uidMatch && uidMatch[1] !== "0" ? uidMatch[1] : "") ||
        (cookieMap.pdd_user_id && cookieMap.pdd_user_id !== "0" ? cookieMap.pdd_user_id : "") ||
        (webBefore.pdd_user_id && webBefore.pdd_user_id !== "0" ? webBefore.pdd_user_id : "");
    // 换号：清掉旧账号的凭证与记录，避免两个账号的 Cookie 合并串扰
    if (st.uid && uidCandidate && uidCandidate !== st.uid) {
        pddLog("检测到账号切换，清空旧账号凭证");
        st.cookies = {};
        st.token = "";
        st.antiToken = "";
        st.antiTokenAt = 0;
        st.lastRunDate = "";
        st.lastResult = "";
        st.lastRunUid = "";
        oldToken = "";
        dirty = true;
    }
    if (!st.cookies || typeof st.cookies !== "object") st.cookies = {};
    // 清理旧版无用存储（整包网页 Cookie 与 apiCookies 均不再保留）
    if (st.apiCookies) { delete st.apiCookies; dirty = true; }
    Object.keys(st.cookies).forEach(function (k) {
        if (k !== "PDDAccessToken") { delete st.cookies[k]; dirty = true; }
    });
    if (st.ua) { delete st.ua; dirty = true; }
    if (st.pageUrl) { delete st.pageUrl; dirty = true; }

    if (pddValidToken(hdrToken)) {
        if (hdrToken !== st.token) {
            st.token = hdrToken;
            st.tokenCapturedAt = Date.now();
            st.cookies = st.cookies || {};
            st.cookies.PDDAccessToken = hdrToken;
            dirty = true;
        }
    } else if (!st.token && pddValidToken(cookieMap.PDDAccessToken)) {
        st.token = cookieMap.PDDAccessToken;
        st.cookies.PDDAccessToken = cookieMap.PDDAccessToken;
        st.tokenCapturedAt = Date.now();
        dirty = true;
    }

    if (uidCandidate && uidCandidate !== "0" && uidCandidate !== st.uid) {
        st.uid = uidCandidate;
        dirty = true;
    }
    if (cookieMap.pdd_user_uin && cookieMap.pdd_user_uin !== st.uin) {
        st.uin = cookieMap.pdd_user_uin;
        dirty = true;
    }
    if (anti && anti.length >= 20 && anti !== st.antiToken) {
        st.antiToken = anti;
        st.antiTokenAt = Date.now();
        dirty = true;
    }

    const tokenChanged = !!(st.token && st.token !== oldToken);
    if (!dirty) return;
    st.updatedAt = Date.now();
    if (tokenChanged) {
        const now = Date.now();
        const firstCapture = !oldToken;
        if (firstCapture || now - (st.lastTokenNotifyAt || 0) >= PDD_TOKEN_NOTIFY_INTERVAL) {
            st.lastTokenNotifyAt = now;
            pddNotify(firstCapture ? "拼多多 CK 获取成功" : "拼多多 CK 已更新",
                firstCapture ? "每日 08:18 自动打卡" : "");
        }
        pddLog("CK 已" + (firstCapture ? "获取" : "更新") + "，anti-token=" + (st.antiToken ? "有" : "无"));
    }
    pddSave(st);
}

function pddBuildCookie(st) {
    const map = Object.assign({}, st.cookies || {});
    if (st.token) map.PDDAccessToken = st.token;
    if (st.uid) map.pdd_user_id = st.uid;
    if (st.uin) map.pdd_user_uin = st.uin;
    return pddCookieLine(map);
}

function pddPost(st, path, payload, opts) {
    const url = PDD_API_BASE + path + (path.indexOf("?") >= 0 ? "&" : "?") + "pdduid=" + encodeURIComponent(st.uid || "0");
    const headers = {
        "Accept": "application/json, text/plain, */*",
        "Accept-Language": "zh-CN,zh-Hans;q=0.9",
        "Content-Type": "application/json;charset=UTF-8",
        "Origin": "https://m.pinduoduo.net",
        "Referer": PDD_PAGE_URL,
        "User-Agent": PDD_DEFAULT_UA,
        "Cookie": pddBuildCookie(st),
        "p-mode": "1"
    };
    if (st.antiToken && !(opts && opts.noAnti)) headers["anti-token"] = st.antiToken;
    return new Promise(function (resolve, reject) {
        $httpClient.post({ url: url, headers: headers, body: JSON.stringify(payload || {}), timeout: 15 },
            function (error, response, data) {
                if (error) {
                    reject(new Error(pddError(error)));
                    return;
                }
                let json = null;
                try { json = JSON.parse(data || ""); } catch (e) { json = null; }
                pddAbsorbSetCookie(st, response && response.headers);
                resolve({ status: response && response.status, json: json });
            });
    });
}

// 服务端下发的新 Cookie 自动合并保存，实现滑动续期；不打印任何凭证值
function pddAbsorbSetCookie(st, headers) {
    if (!headers) return;
    let raw = null;
    Object.keys(headers).forEach(function (k) {
        if (k.toLowerCase() === "set-cookie") raw = headers[k];
    });
    if (!raw) return;
    const lines = Array.isArray(raw) ? raw : String(raw).split(/,(?=\s*[^;,=]+=)/);
    const map = {};
    lines.forEach(function (line) {
        const pair = String(line).split(";")[0];
        const idx = pair.indexOf("=");
        if (idx <= 0) return;
        const key = pair.slice(0, idx).trim();
        const val = pair.slice(idx + 1).trim();
        if (key && val && val !== "deleted") map[key] = val;
    });
    if (!Object.keys(map).length) return;
    if (!st.cookies || typeof st.cookies !== "object") st.cookies = {};
    let changed = pddMergeCookies(st.cookies, map);
    if (pddValidToken(map.PDDAccessToken) && map.PDDAccessToken !== st.token) {
        st.token = map.PDDAccessToken;
        st.tokenCapturedAt = Date.now();
        changed = true;
        pddLog("服务端已下发新 CK，自动续期");
    }
    if (changed) {
        st.updatedAt = Date.now();
        pddSave(st);
    }
}

function pddNotifyAuthFail(st) {
    if (st.lastAuthNotifyDate === pddToday()) return;
    st.lastAuthNotifyDate = pddToday();
    pddSave(st);
    pddNotify("拼多多 CK 已失效", "开启 GetCookie 后打开拼多多重抓");
}

function pddAgeWarnLine(st) {
    const capturedAt = st.tokenCapturedAt || st.updatedAt || 0;
    if (!capturedAt) return "";
    const age = Date.now() - capturedAt;
    if (age < PDD_CK_AGE_WARN_MS) return "";
    if (Date.now() - (st.lastAgeWarnAt || 0) < PDD_CK_AGE_WARN_INTERVAL) return "";
    st.lastAgeWarnAt = Date.now();
    return " · CK 已 " + Math.floor(age / 86400000) + " 天未刷新";
}

// 仅查询类请求重试：网络错误或 5xx 时等 3 秒再试一次；签到请求不走这里，避免重复提交
async function pddPostQuery(st, path, payload, opts) {
    try {
        const res = await pddPost(st, path, payload, opts);
        if (res.status >= 500) throw new Error("HTTP " + res.status);
        return res;
    } catch (e) {
        pddLog("查询失败（" + pddError(e) + "），3 秒后重试一次");
        await pddSleep(3000);
        return pddPost(st, path, payload, opts);
    }
}

function pddRespCode(json) {
    if (!json || typeof json !== "object") return null;
    if (json.error_code !== undefined && json.error_code !== null) return pddNum(json.error_code, null);
    if (json.errorCode !== undefined && json.errorCode !== null) return pddNum(json.errorCode, null);
    return null;
}

function pddRespMsg(json) {
    if (!json || typeof json !== "object") return "";
    return String(json.error_msg || json.errorMsg || json.message || json.toast || "");
}

function pddIsAuthFail(json) {
    const code = pddRespCode(json);
    return code === 40001 || code === 40003 || code === 43058;
}

function pddIsRisk(json) {
    const code = pddRespCode(json);
    const msg = pddRespMsg(json);
    return code === 54001 || code === 54002 || code === 54003 || code === 43042 || code === 10018 || /风控|验证|拦截|频繁|异常|anti/i.test(msg);
}

function pddAnalyzeIndex(json) {
    const root = (json && (json.result || json.data)) || {};
    const signIn = root.signIn || root.sign_in || {};
    const rawList = signIn.sevenSignItemList || signIn.seven_sign_item_list || [];
    const list = Array.isArray(rawList) ? rawList : [];
    const btn = signIn.signBtnStatus !== undefined ? pddNum(signIn.signBtnStatus, -1) : pddNum(signIn.sign_btn_status, -1);
    let today = null;
    for (let i = 0; i < list.length; i++) {
        const it = list[i];
        if (it && (it.todayItem === true || it.today_item === true)) { today = it; break; }
    }
    if (!today) {
        for (let i = 0; i < list.length; i++) {
            const it = list[i];
            if (it && (pddNum(it.status, -1) === 0 || pddNum(it.status, -1) === 3)) { today = it; break; }
        }
    }
    const status = today ? pddNum(today.status, -1) : -1;
    const isDraw = !!(today && (today.isDraw === true || today.is_draw === true));
    let state = "unknown";
    if (isDraw) state = "draw";
    else if (today && status === 0) state = "can";
    else if (today && (status === 1 || status === 3)) state = "signed";
    else if (!today && btn === 0) state = "can";
    else if (!today && btn > 0) state = "signed";
    else if (status === 4) state = "notSign";
    const daysRaw = signIn.signInStatus !== undefined ? signIn.signInStatus : signIn.sign_in_status;
    const days = daysRaw !== undefined && daysRaw !== null && daysRaw !== "" && isFinite(Number(daysRaw)) ? Number(daysRaw) : null;
    const pointRaw = root.point !== undefined ? root.point : root.userPoint;
    const point = pointRaw !== undefined && pointRaw !== null && pointRaw !== "" && isFinite(Number(pointRaw)) ? Number(pointRaw) : null;
    return {
        state: state,
        status: status,
        btn: btn,
        isDraw: isDraw,
        days: days,
        point: point,
        hasSignModule: !!(root.signIn || root.sign_in)
    };
}

function pddSummary(info) {
    const parts = [];
    if (info && info.point !== null && info.point !== undefined) parts.push("积分 " + info.point);
    if (info && info.days !== null && info.days !== undefined) parts.push("连签 " + info.days + " 天");
    return parts.join(" · ");
}

function pddToday() {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

function pddMarkDone(st, result) {
    st.lastRunDate = pddToday();
    st.lastResult = result;
    st.lastRunUid = st.uid || "";
    pddSave(st);
}

async function pddCron() {
    const st = pddLoad();
    if (!st.token && !st.uid) {
        pddNotify("拼多多未获取到 CK", "开启 GetCookie 后打开拼多多抓一次");
        return;
    }
    if (!st.token || !st.uid) {
        pddNotify("拼多多 CK 不完整", "开启 GetCookie 后打开拼多多重抓");
        return;
    }
    if (st.lastRunDate === pddToday() && st.lastRunUid === st.uid &&
        (st.lastResult === "signed" || st.lastResult === "draw")) {
        pddNotify(st.lastResult === "draw" ? "拼多多今日抽奖日" : "拼多多今日已打卡", "");
        return;
    }
    pddLog("开始打卡");

    let indexRes;
    try {
        indexRes = await pddPostQuery(st, "/brand-burberry/bybt_point/index", { access_from: "home", isPostRisk: true });
    } catch (e) {
        pddNotify("拼多多打卡失败", pddError(e));
        return;
    }
    pddLog("index HTTP=" + indexRes.status + " code=" + pddRespCode(indexRes.json));

    // anti-token 可能已过期并触发风控：去掉它重试一次，成功则清除旧值
    if (st.antiToken && indexRes.json && indexRes.json.success === false && pddIsRisk(indexRes.json)) {
        try {
            const retry = await pddPost(st, "/brand-burberry/bybt_point/index", { access_from: "home", isPostRisk: true }, { noAnti: true });
            if (retry.json && retry.json.success !== false && !pddIsAuthFail(retry.json)) {
                pddLog("去掉过期 anti-token 后查询成功，已清除");
                st.antiToken = "";
                st.antiTokenAt = 0;
                pddSave(st);
                indexRes = retry;
            }
        } catch (e) {
            pddLog("无 anti-token 重试失败：" + pddError(e));
        }
    }

    if (pddIsAuthFail(indexRes.json)) {
        pddNotifyAuthFail(st);
        return;
    }
    if (!indexRes.json || indexRes.json.success === false || indexRes.status >= 400) {
        const msg = pddRespMsg(indexRes.json) || ("HTTP " + indexRes.status);
        const code = pddRespCode(indexRes.json);
        pddNotify(pddIsRisk(indexRes.json) ? "拼多多打卡被风控" : "拼多多打卡失败", (code !== null ? code + " " : "") + msg);
        return;
    }

    const before = pddAnalyzeIndex(indexRes.json);
    pddLog("状态=" + before.state + "，btn=" + before.btn + "，今日status=" + before.status + "，积分=" + before.point + "，连续=" + before.days);

    if (before.state === "signed") {
        pddNotify("拼多多今日已打卡", pddSummary(before) + pddAgeWarnLine(st));
        pddMarkDone(st, "signed");
        return;
    }
    if (before.state === "draw") {
        pddNotify("拼多多今日抽奖日", "未自动抽奖" + (pddSummary(before) ? " · " + pddSummary(before) : "") + pddAgeWarnLine(st));
        pddMarkDone(st, "draw");
        return;
    }
    if (before.state !== "can") {
        pddNotify("拼多多今日暂不可打卡", (before.hasSignModule ? "未找到可打卡状态" : "未返回打卡模块") + (pddSummary(before) ? " · " + pddSummary(before) : ""));
        pddMarkDone(st, "unknown");
        return;
    }

    let signRes;
    try {
        signRes = await pddPost(st, "/brand-burberry/bybt_point/manual_sign", { is_draw: false, isPostRisk: true });
    } catch (e) {
        pddNotify("拼多多打卡失败", pddError(e));
        return;
    }
    pddLog("manual_sign HTTP=" + signRes.status + " code=" + pddRespCode(signRes.json));

    if (pddIsAuthFail(signRes.json)) {
        pddNotifyAuthFail(st);
        return;
    }
    if (!signRes.json || signRes.json.success === false || signRes.status >= 400) {
        const msg = pddRespMsg(signRes.json) || ("HTTP " + signRes.status);
        const code = pddRespCode(signRes.json);
        if (/已打卡|已签到|已签|重复/.test(msg)) {
            pddNotify("拼多多今日已打卡", pddSummary(before));
            pddMarkDone(st, "signed");
            return;
        }
        pddNotify(pddIsRisk(signRes.json) ? "拼多多打卡被风控" : "拼多多打卡失败", (code !== null ? code + " " : "") + msg);
        return;
    }

    const signResult = (signRes.json && (signRes.json.result || {})) || {};
    const toast = String(signResult.toast || signRes.json.toast || "").trim();

    await pddSleep(1000);
    let after = before;
    try {
        const again = await pddPostQuery(st, "/brand-burberry/bybt_point/index", { access_from: "home", isPostRisk: true });
        if (again.json && again.json.success !== false && !pddIsAuthFail(again.json)) after = pddAnalyzeIndex(again.json);
    } catch (e) {
        pddLog("复查失败：" + pddError(e));
    }

    const lines = [];
    if (after.point !== null && before.point !== null && after.point !== before.point) {
        lines.push("积分 " + before.point + " → " + after.point + "（+" + (after.point - before.point) + "）");
    } else if (after.point !== null) {
        lines.push("积分 " + after.point);
    }
    if (after.days !== null && after.days !== undefined) lines.push("连签 " + after.days + " 天");
    if (!lines.length && toast) lines.push(toast);
    pddNotify("拼多多打卡成功", lines.join(" · ") + pddAgeWarnLine(st));
    pddMarkDone(st, "signed");
}

let pddDoneCalled = false;
function pddDone(value) {
    if (pddDoneCalled) return;
    pddDoneCalled = true;
    $done(value || {});
}

if (typeof $request !== "undefined" && $request !== null) {
    try {
        pddCaptureRequest($request);
    } catch (e) {
        pddLog("hook 异常：" + pddError(e));
    }
    pddDone({});
} else {
    pddCron().catch(function (e) {
        pddLog("cron 异常：" + pddError(e));
        pddNotify("拼多多打卡异常", pddError(e));
    }).then(function () {
        pddDone({});
    });
}
