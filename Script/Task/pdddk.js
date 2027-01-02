/*
拼多多打卡（自动获取 CK）— Surge 版
来源: ZenmoFeiShi/Qx（TG@ZenMoFiShi）
原重写: https://raw.githubusercontent.com/ZenmoFeiShi/Qx/main/docs/qx/pdddk.snippet
适配: MartinsKing
版本: v1.2.0（2027-01-02）

用法: 装 PDD-AutoSign 模块或签到合集（二选一），CK 抓取常开，
打开拼多多走到首页等接口时刷新 token；每天 08:18/12:18 自动打卡并点亮消费券，抽奖日不抽。
注意: Surge 同一请求只跑第一个匹配的 http-request 脚本，不要再启用
其他匹配 api.pinduoduo.com 的请求脚本（如旧版轮换观察），会挡住 CK 抓取。
*/

const STATE_KEY = "pdd_surge_state_v1";
const API_BASE = "https://m.pinduoduo.net/proxy/api/api";
const INDEX_PATH = "/brand-burberry/bybt_point/index";
const SIGN_PATH = "/brand-burberry/bybt_point/manual_sign";
// 消费券点亮：路径由消费券页 JS 的 /api/brand-sega/... 按现有代理前缀推得，未真机验证
const LIGHT_INDEX_PATH = "/brand-sega/special-sale-coupon/index";
const LIGHT_START_PATH = "/brand-sega/light-up/start_task";
const LIGHT_END_PATH = "/brand-sega/light-up/end_task";
const COUPON_PAGE_URL = "https://m.pinduoduo.net/tandy_vase.html?__rp_name=xbrand_special_sale&_pdd_fs=1&_pdd_tc=ffffff&_pdd_sbs=1";
const PAGE_URL = "https://m.pinduoduo.net/tandy_vase.html?__rp_name=xbrand_points_landing&_pdd_fs=1&_pdd_tc=ffffff&_pdd_sbs=1&access_from=home&anchor_module=point_sign_module";
const USER_AGENT = "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Model/iPhone15,3 phh_ios_version/8.35.0 phh_ios_build/202612071710 pversion/0";
const CAPTURE_LOG_INTERVAL = 10 * 60 * 1000;           // CK 未变化日志最密 10 分钟一次，避免打开 App 时刷屏
const TOKEN_NOTIFY_INTERVAL = 60 * 60 * 1000;          // CK 更新通知最密 1 小时一次，避免并发抓取重复弹窗
const CK_AGE_WARN_AFTER = 20 * 24 * 60 * 60 * 1000;   // CK 超 20 天未刷新提醒
const CK_AGE_WARN_INTERVAL = 7 * 24 * 60 * 60 * 1000;  // 提醒最密 7 天一次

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
    $persistentStore.write(JSON.stringify(st), STATE_KEY);
}

function notify(title, body) {
    $notification.post(title, "", body || "");
}

function log(text) {
    console.log("[拼多多打卡] " + text);
}

function errText(err) {
    return (err && (err.message || err.error)) || String(err || "未知错误");
}

function sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

function today() {
    const d = new Date();
    const pad = function (n) { return String(n).padStart(2, "0"); };
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}

function numOr(val, fallback) {
    const n = Number(val);
    return isFinite(n) ? n : fallback;
}

function numOrNull(val) {
    return val === undefined || val === null || val === "" || !isFinite(Number(val)) ? null : Number(val);
}

function validToken(token) {
    return !!token && token.length >= 8 && token !== "null" && token !== "undefined";
}

// 请求头名统一小写，方便取值
function lowerHeaders(headers) {
    const map = {};
    Object.keys(headers || {}).forEach(function (key) {
        map[key.toLowerCase()] = String(headers[key] || "");
    });
    return map;
}

// 只取登录相关的三项，其余 Cookie 不保存
function parseCookie(str) {
    const map = {};
    String(str || "").split(";").forEach(function (part) {
        const idx = part.indexOf("=");
        if (idx <= 0) return;
        const key = part.slice(0, idx).trim();
        if (["pdd_user_id","pdd_user_uin","PDDAccessToken","api_uid","_nano_fp","install_token","pdd_vds","dilx"].indexOf(key) >= 0) {
            map[key] = part.slice(idx + 1).trim();
        }
    });
    return map;
}

// ---------- CK 抓取（http-request） ----------

function captureRequest(req) {
    const headers = lowerHeaders(req && req.headers);
    if (String((req && req.url) || "").indexOf("xbrand_special_sale") >= 0) {
        log("消费券页抓取，请求头字段 " + Object.keys(headers).join(","));
    }
    const cookie = parseCookie(headers.cookie);
    const hdrToken = (headers.accesstoken || "").trim();
    const anti = (headers["anti-token"] || "").trim();
    if (!Object.keys(cookie).length && !validToken(hdrToken) && anti.length < 20) return; // 无凭证直接放行

    const st = loadState();
    let dirty = false;
    const set = function (key, val) {
        if (val && st[key] !== val) { st[key] = val; dirty = true; }
    };

    // 账号 ID：URL 参数优先，其次 Cookie
    const uidMatch = String((req && req.url) || "").match(/[?&]pdduid=(\d+)/);
    const uid = (uidMatch && uidMatch[1] !== "0" && uidMatch[1]) ||
        (cookie.pdd_user_id && cookie.pdd_user_id !== "0" && cookie.pdd_user_id) || "";

    // 换号：旧账号的凭证和记录全部清掉，避免串扰
    if (st.uid && uid && uid !== st.uid) {
        log("检测到账号切换，清空旧账号凭证");
        ["token", "uin", "antiToken", "api_uid", "_nano_fp", "install_token", "pdd_vds", "dilx", "lastRunDate", "lastResult", "lastRunUid", "lastAuthNotifyDate", "lastLightDate"]
            .forEach(function (k) { st[k] = ""; });
        st.tokenCapturedAt = 0;
        st.antiTokenAt = 0;
        st.lastAgeWarnAt = 0;
        st.lastTokenNotifyAt = 0;
        dirty = true;
    }

    // 清理旧版遗留字段
    ["cookies", "apiCookies", "ua", "pageUrl"].forEach(function (k) {
        if (st[k] !== undefined) { delete st[k]; dirty = true; }
    });

    // token：accesstoken 头优先，Cookie 兜底
    const oldToken = st.token || "";
    const newToken = validToken(hdrToken) ? hdrToken :
        (validToken(cookie.PDDAccessToken) ? cookie.PDDAccessToken : "");
    if (newToken && newToken !== st.token) {
        st.token = newToken;
        st.tokenCapturedAt = Date.now();
        dirty = true;
    }

    set("uid", uid);
    set("uin", cookie.pdd_user_uin);
    // 设备字段：消费券点亮有同设备单账号校验，请求需带设备指纹 Cookie
    const devNames = [];
    ["api_uid", "_nano_fp", "install_token", "pdd_vds", "dilx"].forEach(function (k) {
        if (cookie[k] && st[k] !== cookie[k]) { st[k] = cookie[k]; dirty = true; devNames.push(k); }
    });
    if (devNames.length) log("已抓取设备字段 " + devNames.join(","));
    // 设备请求头：点亮同设备校验可能认这些，消费券页请求里抓
    if (String((req && req.url) || "").indexOf("xbrand_special_sale") >= 0) {
        const dh = {};
        ["x-pdd-info", "x-pdd-queries", "p-uno-context", "user-agent"].forEach(function (k) {
            if (headers[k]) dh[k] = headers[k];
        });
        if (Object.keys(dh).length && JSON.stringify(st.devHeaders || {}) !== JSON.stringify(dh)) {
            st.devHeaders = dh; dirty = true;
            log("已抓取设备请求头 " + Object.keys(dh).join(","));
        }
        // 页面 URL 参数：页面请求会把它们合并进 body
        const pq = {};
        String((req && req.url) || "").split("?")[1] && String(req.url).split("?")[1].split("&").forEach(function (kv) {
            const i = kv.indexOf("=");
            if (i <= 0) return;
            const k = kv.slice(0, i);
            if (["access_from","encrypt_access_from","refer_channel_from","refer_page_name","refer_page_sn","refer_page_el_sn","_x_sbsy_ent_src","bybt_source"].indexOf(k) >= 0) {
                try { pq[k] = decodeURIComponent(kv.slice(i + 1)); } catch (e) { pq[k] = kv.slice(i + 1); }
            }
        });
        if (Object.keys(pq).length && JSON.stringify(st.pageQuery || {}) !== JSON.stringify(pq)) {
            st.pageQuery = pq; dirty = true;
            log("已抓取页面参数 " + Object.keys(pq).join(","));
        }
    }
    if (anti.length >= 20 && anti !== st.antiToken) {
        st.antiToken = anti;
        st.antiTokenAt = Date.now();
        dirty = true;
    }

    const now = Date.now();
    if (st.token && st.token !== oldToken) {
        log("CK 已" + (!oldToken ? "获取" : "更新"));
        if (!oldToken) {
            notify("拼多多 CK 获取成功", "每日 08:18 自动打卡");
            st.lastTokenNotifyAt = now;
        } else if (now - (st.lastTokenNotifyAt || 0) >= TOKEN_NOTIFY_INTERVAL) {
            notify("拼多多 CK 已更新", "登录凭证已刷新保存");
            st.lastTokenNotifyAt = now;
        }
        st.lastCaptureLogAt = now;
        dirty = true;
    } else if (st.token && now - (st.lastCaptureLogAt || 0) >= CAPTURE_LOG_INTERVAL) {
        // 未变化也要留日志，让人确认抓取在工作、CK 仍是已保存的那份
        log("CK 未变化，仍是已保存的登录凭证");
        st.lastCaptureLogAt = now;
        dirty = true;
    }
    if (!dirty) return;
    st.updatedAt = now;
    saveState(st);
}



// ---------- 打卡请求 ----------

function buildCookie(st, withDevice) {
    const parts = [];
    if (st.token) parts.push("PDDAccessToken=" + st.token);
    if (st.uid) parts.push("pdd_user_id=" + st.uid);
    if (st.uin) parts.push("pdd_user_uin=" + st.uin);
    if (withDevice) ["api_uid", "_nano_fp", "install_token", "pdd_vds", "dilx"].forEach(function (k) {
        if (st[k]) parts.push(k + "=" + st[k]);
    });
    return parts.join("; ");
}

// 服务端下发新 token 时自动续期，其余 Set-Cookie 不保存
function absorbSetCookie(st, headers) {
    if (!headers) return;
    let raw = null;
    Object.keys(headers).forEach(function (k) {
        if (k.toLowerCase() === "set-cookie") raw = headers[k];
    });
    if (!raw) return;
    const lines = Array.isArray(raw) ? raw : String(raw).split(/,(?=\s*[^;,=]+=)/);
    lines.forEach(function (line) {
        const pair = String(line).split(";")[0];
        const idx = pair.indexOf("=");
        if (idx <= 0 || pair.slice(0, idx).trim() !== "PDDAccessToken") return;
        const val = pair.slice(idx + 1).trim();
        if (validToken(val) && val !== st.token) {
            st.token = val;
            st.tokenCapturedAt = Date.now();
            st.updatedAt = Date.now();
            saveState(st);
            log("服务端已下发新 CK，自动续期");
        }
    });
}

function post(st, path, payload, noAnti, referer, withDevice) {
    const headers = {
        "Accept": "application/json, text/plain, */*",
        "Accept-Language": "zh-CN,zh-Hans;q=0.9",
        "Content-Type": "application/json;charset=UTF-8",
        "Origin": "https://m.pinduoduo.net",
        "Referer": referer || PAGE_URL,
        "User-Agent": USER_AGENT,
        "Cookie": buildCookie(st, withDevice),
        "p-mode": "1"
    };
    if (st.antiToken && !noAnti) headers["anti-token"] = st.antiToken;
    if (withDevice && st.devHeaders) {
        ["x-pdd-info", "x-pdd-queries", "p-uno-context"].forEach(function (k) {
            if (st.devHeaders[k]) headers[k] = st.devHeaders[k];
        });
        if (st.devHeaders["user-agent"]) headers["User-Agent"] = st.devHeaders["user-agent"];
    }
    const url = API_BASE + path + "?pdduid=" + encodeURIComponent(st.uid || "0");
    return new Promise(function (resolve, reject) {
        $httpClient.post({ url: url, headers: headers, body: JSON.stringify(payload || {}), timeout: 15 },
            function (error, response, data) {
                if (error) return reject(new Error(errText(error)));
                let json = null;
                try { json = JSON.parse(data || ""); } catch (e) { /* 非 JSON 响应按失败处理 */ }
                absorbSetCookie(st, response && response.headers);
                resolve({ status: response && response.status, json: json });
            });
    });
}

// 查询类请求失败重试一次；签到请求不重试，避免重复提交
async function postQuery(st, path, payload) {
    try {
        const res = await post(st, path, payload);
        if (res.status >= 500) throw new Error("HTTP " + res.status);
        return res;
    } catch (e) {
        log("查询失败（" + errText(e) + "），3 秒后重试一次");
        await sleep(3000);
        return post(st, path, payload);
    }
}

function queryIndex(st) {
    return postQuery(st, INDEX_PATH, { access_from: "home", isPostRisk: true });
}

// ---------- 响应解析 ----------

function respCode(json) {
    if (!json || typeof json !== "object") return null;
    if (json.error_code !== undefined && json.error_code !== null) return numOr(json.error_code, null);
    if (json.errorCode !== undefined && json.errorCode !== null) return numOr(json.errorCode, null);
    return null;
}

function respMsg(json) {
    if (!json || typeof json !== "object") return "";
    return String(json.error_msg || json.errorMsg || json.message || json.toast || "");
}

function respSuffix(json) {
    const code = respCode(json);
    const msg = respMsg(json).slice(0, 80);
    return (code !== null ? "，错误码 " + code : "") + (msg ? "，" + msg : "");
}

function isAuthFail(json) {
    const code = respCode(json);
    return code === 40001 || code === 40003 || code === 43058;
}

function isRisk(json) {
    const code = respCode(json);
    return code === 54001 || code === 54002 || code === 54003 || code === 43042 || code === 10018 ||
        /风控|验证|拦截|频繁|异常|anti/i.test(respMsg(json));
}

function isFailed(res) {
    return !res.json || res.json.success === false || res.status >= 400;
}

function notifyFail(res) {
    const code = respCode(res.json);
    const msg = respMsg(res.json) || ("HTTP " + res.status);
    notify(isRisk(res.json) ? "拼多多打卡被风控" : "拼多多打卡失败",
        (code !== null ? code + " " : "") + msg);
}

// CK 失效通知每天最多一次
function notifyAuthFail(st) {
    log("服务端判定登录失效，通知重抓 CK");
    if (st.lastAuthNotifyDate === today()) return;
    st.lastAuthNotifyDate = today();
    saveState(st);
    notify("拼多多 CK 已失效", "打开拼多多即可自动重抓");
}

// CK 久未刷新时附在成功通知后面提醒（调用方随后会保存状态）
function ageWarnSuffix(st) {
    const capturedAt = st.tokenCapturedAt || 0;
    if (!capturedAt) return "";
    const age = Date.now() - capturedAt;
    if (age < CK_AGE_WARN_AFTER) return "";
    if (Date.now() - (st.lastAgeWarnAt || 0) < CK_AGE_WARN_INTERVAL) return "";
    st.lastAgeWarnAt = Date.now();
    return " · CK 已 " + Math.floor(age / 86400000) + " 天未刷新";
}

// 解析打卡页状态：can 可打卡 / signed 已打卡 / draw 抽奖日 / notSign 未开始 / unknown 未知
function analyzeIndex(json) {
    const root = (json && (json.result || json.data)) || {};
    const signIn = root.signIn || root.sign_in || {};
    const rawList = signIn.sevenSignItemList || signIn.seven_sign_item_list || [];
    const list = Array.isArray(rawList) ? rawList : [];
    const btn = numOr(signIn.signBtnStatus !== undefined ? signIn.signBtnStatus : signIn.sign_btn_status, -1);

    // 今日项：优先 todayItem 标记，其次可打卡项（status=0），最后已打卡项（status=3）
    let item = null;
    const find = function (pred) {
        for (let i = 0; i < list.length; i++) if (list[i] && pred(list[i])) return list[i];
        return null;
    };
    item = find(function (it) { return it.todayItem === true || it.today_item === true; }) ||
        find(function (it) { return numOr(it.status, -1) === 0; }) ||
        find(function (it) { return numOr(it.status, -1) === 3; });

    const status = item ? numOr(item.status, -1) : -1;
    const isDraw = !!(item && (item.isDraw === true || item.is_draw === true));
    let state = "unknown";
    if (isDraw) state = "draw";
    else if (item && status === 0) state = "can";
    else if (item && (status === 1 || status === 3)) state = "signed";
    else if (status === 4) state = "notSign";
    else if (!item && btn === 0) state = "can";
    else if (!item && btn > 0) state = "signed";

    return {
        state: state,
        status: status,
        btn: btn,
        days: numOrNull(signIn.signInStatus !== undefined ? signIn.signInStatus : signIn.sign_in_status),
        point: numOrNull(root.point !== undefined ? root.point : root.userPoint),
        hasSignModule: !!(root.signIn || root.sign_in)
    };
}

function summary(info) {
    const parts = [];
    if (info.point !== null) parts.push("积分 " + info.point);
    if (info.days !== null) parts.push("连签 " + info.days + " 天");
    return parts.join(" · ");
}

function markDone(st, result) {
    st.lastRunDate = today();
    st.lastResult = result;
    st.lastRunUid = st.uid || "";
    saveState(st);
}


// ---------- 消费券点亮 ----------
// 独立于打卡：任何失败只返回一行状态，绝不影响打卡结果；点满只汇报不自动兑换
function lightModule(json) {
    const root = (json && (json.result || json.data)) || {};
    return root.light_up_module || root.lightUpModule || (json && (json.light_up_module || json.lightUpModule)) || null;
}

async function lightPost(st, path, payload) {
    payload = Object.assign({}, st.pageQuery || {}, payload);
    let res = await post(st, path, payload, false, COUPON_PAGE_URL, true);
    if (st.antiToken && res.status === 424) {
        log("点亮请求被 anti-token 拦截（424），去掉后重试一次");
        res = await post(st, path, payload, true, COUPON_PAGE_URL, true);
        if (!isFailed(res)) { st.antiToken = ""; st.antiTokenAt = 0; saveState(st); }
    }
    return res;
}

async function lightUp(st) {
    try {
        if (st.lastLightDate === today()) return "消费券点亮 ➖ 今日已点亮";
        const idx = await lightPost(st, LIGHT_INDEX_PATH, { isPostRisk: true, useNativeAntiToken: true });
        const iroot = (idx.json && (idx.json.result || idx.json.data)) || {};
        log("点亮查询 HTTP " + idx.status + "，顶层字段 " + Object.keys(idx.json || {}).join(",") +
            "，result 字段 " + Object.keys(iroot).slice(0, 20).join(","));
        if (isAuthFail(idx.json) || isFailed(idx)) return "消费券点亮 ⚠️ 查询失败" + respSuffix(idx.json);
        const mod = lightModule(idx.json);
        if (mod) log("点亮模块 " + Object.keys(mod).map(function (k) {
            const v = mod[k];
            return k + "=" + (v && typeof v === "object" ? (Array.isArray(v) ? "[" + v.length + "]" : "{...}") : String(v).slice(0, 40));
        }).join("，"));
        if (!mod) return "消费券点亮 ⚠️ 未返回点亮模块";
        const cur = numOr(mod.current_num != null ? mod.current_num : mod.currentNum, -1), target = numOr(mod.target_num != null ? mod.target_num : mod.targetNum, 6);
        const actStatus = mod.activity_status != null ? mod.activity_status : mod.activityStatus;
        if (actStatus === 99) log("点亮查询受限（status=99），仍试一次 start_task");
        if (actStatus !== 99 && cur >= target) return "消费券点亮 ✅ 已点满 " + cur + "/" + target + "，待兑换（未自动领）";
        const start = await lightPost(st, LIGHT_START_PATH, { isPostRisk: true, useNativeAntiToken: true });
        let sroot = (start.json && (start.json.result || start.json.data)) || {};
        const scode = sroot.code, smsg = sroot.msg;
        if (sroot.data && typeof sroot.data === "object") sroot = sroot.data;
        const taskId = sroot.taskId || sroot.task_id || (start.json && start.json.taskId);
        log("点亮 start HTTP " + start.status + "，code=" + scode + "，msg=" + String(smsg || "").slice(0, 60) +
            "，返回字段 " + Object.keys(sroot).join(",") + "，status=" + sroot.status +
            "，toast=" + String(sroot.toast || "").slice(0, 40) + respSuffix(start.json));
        if (isFailed(start) || !taskId) {
            const msg = respMsg(start.json);
            if (/已点亮|今日已/.test(msg)) { st.lastLightDate = today(); saveState(st); return "消费券点亮 ➖ 今日已点亮（" + cur + "/" + target + "）"; }
            return "消费券点亮 ❌ 开始失败" + respSuffix(start.json);
        }
        const waitSec = Math.min(Math.max(numOr(sroot.task_duration != null ? sroot.task_duration : sroot.taskDuration, 0), 0), 40);
        log("点亮任务已开始，等待 " + waitSec + " 秒");
        if (waitSec > 0) await sleep(waitSec * 1000);
        const end = await lightPost(st, LIGHT_END_PATH, { task_id: taskId, isPostRisk: true, useNativeAntiToken: true });
        let eroot = (end.json && (end.json.result || end.json.data)) || {};
        const ecode = eroot.code, emsg = eroot.msg;
        if (eroot.data && typeof eroot.data === "object") eroot = eroot.data;
        log("点亮 end HTTP " + end.status + "，code=" + ecode + "，msg=" + String(emsg || "").slice(0, 60) + "，status=" + eroot.status + "，all_success=" + (eroot.all_success != null ? eroot.all_success : eroot.allSuccess) +
            "，toast=" + String(eroot.toast || "").slice(0, 40) + respSuffix(end.json));
        if (isFailed(end)) return "消费券点亮 ❌ 结束失败" + respSuffix(end.json);
        await sleep(1000);
        const again = await lightPost(st, LIGHT_INDEX_PATH, { isPostRisk: true, useNativeAntiToken: true });
        const mod2 = lightModule(again.json);
        const cur2 = mod2 ? numOr(mod2.current_num != null ? mod2.current_num : mod2.currentNum, -1) : -1;
        if (cur2 > cur) {
            st.lastLightDate = today(); saveState(st);
            return "消费券点亮 ✅ " + cur2 + "/" + target + (cur2 >= target ? "，已点满待兑换（未自动领）" : "");
        }
        return "消费券点亮 ⚠️ 已提交但进度未确认（" + cur + "/" + target + "），12:18 再试";
    } catch (e) {
        return "消费券点亮 ⚠️ " + errText(e);
    }
}

// ---------- 定时打卡（cron） ----------

async function cron() {
    const st = loadState();
    if (!st.token && !st.uid) return notify("拼多多未获取到 CK", "开启 GetCookie 后打开拼多多抓一次");
    if (!st.token || !st.uid) return notify("拼多多 CK 不完整", "开启 GetCookie 后打开拼多多重抓");
    // 当日已处理过则不再请求（12:18 兜底和手动重跑都会走到这里）
    log("版本 v1.2.0，开始执行拼多多百亿补贴打卡");
    if (st.lastRunDate === today() && st.lastRunUid === st.uid &&
        (st.lastResult === "signed" || st.lastResult === "draw")) {
        const lightLine = await lightUp(st);
        return notify(st.lastResult === "draw" ? "拼多多今日抽奖日" : "拼多多今日已打卡", lightLine);
    }

    let indexRes;
    try {
        indexRes = await queryIndex(st);
    } catch (e) {
        return notify("拼多多打卡失败", errText(e));
    }
    log("查询打卡状态完成（HTTP " + indexRes.status + respSuffix(indexRes.json) +
        "，anti-token " + (st.antiToken ? "有" : "无") + "）");

    // anti-token 过期触发风控时，去掉它重试一次，成功则清除旧值
    if (st.antiToken && (indexRes.status === 424 ||
        (indexRes.json && indexRes.json.success === false && isRisk(indexRes.json)))) {
        try {
            const retry = await post(st, INDEX_PATH, { access_from: "home", isPostRisk: true }, true);
            log("去掉 anti-token 重试完成（HTTP " + retry.status + respSuffix(retry.json) + "）");
            if (!isFailed(retry) && !isAuthFail(retry.json)) {
                log("去掉过期 anti-token 后查询成功，已清除");
                st.antiToken = "";
                st.antiTokenAt = 0;
                saveState(st);
            }
            // 以无 anti-token 的结果为准判定 CK 是否真失效，避免误报
            indexRes = retry;
        } catch (e) {
            log("无 anti-token 重试失败：" + errText(e));
        }
    }

    if (isAuthFail(indexRes.json)) return notifyAuthFail(st);
    if (isFailed(indexRes)) return notifyFail(indexRes);

    const before = analyzeIndex(indexRes.json);
    const stateText = { can: "今日可打卡", signed: "今日已打卡", draw: "今日抽奖日",
        notSign: "活动未开始", unknown: "状态未知" }[before.state] || before.state;
    log(stateText + "，当前积分 " + before.point + "，已连签 " + before.days + " 天");

    if (before.state === "signed") {
        notify("拼多多今日已打卡", summary(before) + ageWarnSuffix(st) + " · " + await lightUp(st));
        return markDone(st, "signed");
    }
    if (before.state === "draw") {
        const s = summary(before);
        notify("拼多多今日抽奖日", "未自动抽奖" + (s ? " · " + s : "") + ageWarnSuffix(st) + " · " + await lightUp(st));
        return markDone(st, "draw");
    }
    if (before.state !== "can") {
        // 状态不明不算完成，12:18 还会再试
        const s = summary(before);
        notify("拼多多今日暂不可打卡",
            (before.hasSignModule ? "未找到可打卡状态" : "未返回打卡模块") + (s ? " · " + s : "") + " · " + await lightUp(st));
        return markDone(st, "unknown");
    }

    let signRes;
    try {
        signRes = await post(st, SIGN_PATH, { is_draw: false, isPostRisk: true });
    } catch (e) {
        return notify("拼多多打卡失败", errText(e));
    }
    log("打卡请求已提交（HTTP " + signRes.status + respSuffix(signRes.json) + "），复查结果中");

    if (isAuthFail(signRes.json)) return notifyAuthFail(st);
    if (isFailed(signRes)) {
        if (/已打卡|已签到|已签|重复/.test(respMsg(signRes.json))) {
            notify("拼多多今日已打卡", summary(before) + " · " + await lightUp(st));
            return markDone(st, "signed");
        }
        return notifyFail(signRes);
    }

    // 签到成功后复查一次，拿到最新积分和连签天数
    const toast = String(((signRes.json.result || {}).toast) || signRes.json.toast || "").trim();
    await sleep(1000);
    let after = before;
    try {
        const again = await queryIndex(st);
        if (!isFailed(again) && !isAuthFail(again.json)) after = analyzeIndex(again.json);
    } catch (e) {
        log("复查失败：" + errText(e));
    }

    const parts = [];
    if (after.point !== null && before.point !== null && after.point !== before.point) {
        parts.push("积分 " + before.point + " → " + after.point + "（+" + (after.point - before.point) + "）");
    } else if (after.point !== null) {
        parts.push("积分 " + after.point);
    }
    if (after.days !== null) parts.push("连签 " + after.days + " 天");
    if (after.days !== null && after.days % 7 === 6) parts.push("明天抽奖日");
    log("打卡成功：" + parts.join("，"));
    if (!parts.length && toast) parts.push(toast);
    notify("拼多多打卡成功", parts.join(" · ") + ageWarnSuffix(st) + " · " + await lightUp(st));
    markDone(st, "signed");
}

// ---------- 入口 ----------

let doneCalled = false;
function done() {
    if (doneCalled) return;
    doneCalled = true;
    $done({});
}

if (typeof $request !== "undefined" && $request !== null) {
    try {
        captureRequest($request);
    } catch (e) {
        log("抓取异常：" + errText(e));
    }
    done();
} else {
    cron().catch(function (e) {
        log("打卡异常：" + errText(e));
        notify("拼多多打卡异常", errText(e));
    }).then(done);
}
