/*
阿里云盘签到（自动获取 Token）— Surge 版
来源: zqzess（原脚本作者）
参考: https://github.com/lzwme/ql-scripts/blob/main/ql_alipan_signin.ts
适配: MartinsKing
版本: v1.0.0（2026-12-19）

用法: 装签到合集 + GetCookie，开启 GetCookie 打开阿里云盘一次抓 Token，
抓完关闭；每天 00:12 自动签到并尝试领取奖励。Token 失效会通知，
临时开启 GetCookie 打开阿里云盘重抓即可。
*/

const STATE_KEY = "ADriveCheckIn"; // 与旧版一致，已抓 Token 继续可用
const AUTH_URLS = [
    "https://auth.alipan.com/v2/account/token",       // 现 App 抓取域名，优先
    "https://auth.aliyundrive.com/v2/account/token"   // 旧域名兜底
];
const SIGN_URL = "https://member.aliyundrive.com/v1/activity/sign_in_list";
const REWARD_URL = "https://member.aliyundrive.com/v1/activity/sign_in_reward?_rx-s=mobile";

// ---------- 基础工具 ----------

function loadState() {
    try {
        const obj = JSON.parse($persistentStore.read(STATE_KEY) || "{}");
        return obj && typeof obj === "object" ? obj : {};
    } catch (e) {
        return {};
    }
}

function saveState(st) {
    return $persistentStore.write(JSON.stringify(st), STATE_KEY);
}

function notify(title, body) {
    $notification.post(title, "", body || "");
}

function log(text) {
    console.log("[阿里云盘签到] " + text);
}

function today() {
    const d = new Date();
    const pad = function (n) { return String(n).padStart(2, "0"); };
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}

function parseJson(text) {
    try { return JSON.parse(text); } catch (e) { return null; }
}

let doneCalled = false;
function finish() {
    if (doneCalled) return;
    doneCalled = true;
    $done({});
}

// POST JSON，回调 (err, status, json)
function postJson(url, headers, payload, cb) {
    $httpClient.post(
        { url: url, headers: headers, body: JSON.stringify(payload || {}), timeout: 15 },
        function (err, resp, data) {
            if (err) return cb(err, 0, null);
            cb(null, (resp && (resp.status || resp.statusCode)) || 0, parseJson(data));
        }
    );
}

function baseHeaders(st) {
    const h = { "Content-Type": "application/json", "Accept": "application/json" };
    const saved = st.headers || {};
    if (saved["user-agent"]) h["User-Agent"] = saved["user-agent"];
    if (saved["x-canary"]) h["x-canary"] = saved["x-canary"];
    if (saved["x-device-id"]) h["x-device-id"] = saved["x-device-id"];
    return h;
}

function errMessage(json, status) {
    if (json && (json.message || json.code)) return String(json.message || json.code).slice(0, 60);
    return status ? "HTTP " + status : "无响应数据";
}

// ---------- 抓 Token ----------

function captureToken() {
    const st = loadState();
    const body = parseJson($request.body || "");
    if (!body || !body.refresh_token) return finish(); // 登录等无 refresh_token 的请求不处理

    // 请求头大小写不敏感地取必要字段；cookie 不再保存（刷新接口不需要）
    const raw = $request.headers || {};
    const lower = {};
    Object.keys(raw).forEach(function (k) { lower[k.toLowerCase()] = raw[k]; });
    const headers = {};
    ["x-canary", "x-device-id", "user-agent"].forEach(function (k) {
        if (lower[k]) headers[k] = lower[k];
    });

    const isNew = !st.refresh_token;
    const changed = st.refresh_token !== body.refresh_token;
    st.refresh_token = body.refresh_token;
    st.refresh_token_body = body;
    st.headers = headers;
    st.updatedAt = Date.now();
    const ok = saveState(st);
    if (changed) {
        if (ok) notify(isNew ? "阿里云盘 Token 已保存" : "阿里云盘 Token 已更新", "每日 00:12 自动签到，可关闭 GetCookie");
        else notify("阿里云盘 Token 保存失败", "请重新打开阿里云盘抓取");
    }
    finish();
}

// ---------- 签到 ----------

function refreshAccessToken(st, index, sawHttpError, cb) {
    if (index >= AUTH_URLS.length) return cb(sawHttpError ? "auth-failed" : "network-failed");
    const savedBody = st.refresh_token_body || {};
    const payload = { grant_type: "refresh_token", refresh_token: st.refresh_token };
    if (savedBody.app_id) payload.app_id = savedBody.app_id;

    postJson(AUTH_URLS[index], baseHeaders(st), payload, function (err, status, json) {
        if (!err && json && json.access_token) {
            // refresh_token 会轮换，立即落盘
            if (json.refresh_token && json.refresh_token !== st.refresh_token) {
                st.refresh_token = json.refresh_token;
                st.refresh_token_body = Object.assign({}, savedBody, payload, { refresh_token: json.refresh_token });
                st.updatedAt = Date.now();
                saveState(st);
            }
            return cb(null, json.access_token);
        }
        log("刷新 Token 失败（" + AUTH_URLS[index] + "）: " + (err ? String(err) : errMessage(json, status)));
        refreshAccessToken(st, index + 1, sawHttpError || !err, cb);
    });
}

function claimReward(st, accessToken, signInCount) {
    const headers = baseHeaders(st);
    headers["Authorization"] = "Bearer " + accessToken;
    const payload = { signInDay: signInCount, month: new Date().getMonth() + 1 };
    postJson(REWARD_URL, headers, payload, function (err, status, json) {
        st.lastSignDate = today();
        saveState(st);
        if (!err && json && json.success && json.result) {
            const name = json.result.description || json.result.notice || json.result.name || "签到奖励";
            notify("阿里云盘签到成功", "本月累计 " + signInCount + " 天 · 获得" + name);
        } else {
            // 领奖接口近年需签名，可能领不到；如实通知，不误报已领取
            log("领取奖励失败: " + (err ? String(err) : errMessage(json, status)));
            notify("阿里云盘签到成功，奖励未领取", "本月累计 " + signInCount + " 天 · 请到 App 手动领取");
        }
        finish();
    });
}

function signIn(st, accessToken) {
    const headers = baseHeaders(st);
    headers["Authorization"] = "Bearer " + accessToken;
    postJson(SIGN_URL, headers, { isReward: false }, function (err, status, json) {
        if (err) {
            notify("阿里云盘签到失败", "网络请求失败，请稍后手动签到");
            return finish();
        }
        if (!json || !json.success || !json.result) {
            notify("阿里云盘签到失败", errMessage(json, status));
            return finish();
        }
        const result = json.result;
        const signInCount = Number(result.signInCount) || 0;
        const logs = result.signInLogs || result.signInInfos || [];
        let todayLog = null;
        logs.forEach(function (item) {
            if (Number(item.day) === signInCount) todayLog = item;
        });
        if (!todayLog && signInCount > 0) todayLog = logs[signInCount - 1] || null;

        if (todayLog && todayLog.isReward) {
            st.lastSignDate = today();
            saveState(st);
            notify("阿里云盘今日已签到", "本月累计 " + signInCount + " 天 · 奖励已领取");
            return finish();
        }
        claimReward(st, accessToken, signInCount);
    });
}

function runSignIn() {
    const st = loadState();
    if (st.lastSignDate === today()) {
        log("今日已签到，跳过");
        return finish();
    }
    if (!st.refresh_token) {
        notify("阿里云盘签到失败", "未抓到 Token，请开启 GetCookie 打开阿里云盘重抓");
        return finish();
    }
    refreshAccessToken(st, 0, false, function (err, accessToken) {
        if (err === "network-failed") {
            notify("阿里云盘签到失败", "网络请求失败，请稍后手动签到");
            return finish();
        }
        if (err) {
            notify("阿里云盘 Token 已失效", "请开启 GetCookie 打开阿里云盘重抓");
            return finish();
        }
        signIn(st, accessToken);
    });
}

// ---------- 入口 ----------

if (typeof $request !== "undefined" && $request && $request.url) {
    captureToken();
} else {
    runSignIn();
}
