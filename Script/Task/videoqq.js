/*
腾讯视频签到 — Surge 版
来源: WowYiJiu
参考: https://raw.githubusercontent.com/WowYiJiu/Personal/main/Script/tenvideo.js
适配: MartinsKing
版本: v1.0.2（2026-12-20）

用法: 开启 GetCookie，App 会员中心抓 txspCookie，网页版刷新抓
txspRefreshCookie、txspRefreshBody，抓完关闭；每天 05:00 自动签到。
*/

const KEY = {
  cookie: "txspCookie",
  refreshCookie: "txspRefreshCookie",
  refreshBody: "txspRefreshBody",
  monthTicketDay: "dayOfGetMonthTicket",
  skipCheckIn: "isSkipTxspCheckIn",
  lastVideoDate: "txspLastVideoSignDate",
  lastSportsDate: "txspLastSportsSignDate",
};
const GRADE_REFERER = "https://film.video.qq.com/x/grade/?ptag=user.apho&ovscroll=0&hidetitlebar=1&isDarkMode=1&uiType=REGULAR";
const SPORTS_REFERER = "https://film.video.qq.com/x/sports-grade/?ovscroll=0&hidetitlebar=1&immersive=1";

// ---------- 存储与通知 ----------
function read(key) {
  const value = typeof $persistentStore !== "undefined" ? $persistentStore.read(key)
    : typeof $prefs !== "undefined" ? $prefs.valueForKey(key) : null;
  return value == null ? "" : String(value);
}
function write(key, value) {
  if (typeof $persistentStore !== "undefined") return $persistentStore.write(String(value), key);
  if (typeof $prefs !== "undefined") return $prefs.setValueForKey(String(value), key);
  return false;
}
function notify(title, body) {
  if (typeof $notification !== "undefined") $notification.post(title, "", body || "");
  else if (typeof $notify !== "undefined") $notify(title, "", body || "");
}
function today() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function parseBool(value) {
  return value === true || value === "true" || value === "1";
}

// ---------- HTTP ----------
function request(method, url, headers, body) {
  return new Promise((resolve, reject) => {
    const options = { url, headers: headers || {}, timeout: 10 };
    if (body !== undefined) options.body = body;
    if (typeof $httpClient !== "undefined") {
      $httpClient[method](options, (error, response, data) => {
        if (error) return reject(new Error(String(error)));
        resolve({ status: response && response.status, body: data == null ? "" : String(data) });
      });
    } else if (typeof $task !== "undefined") {
      options.method = method.toUpperCase();
      $task.fetch(options).then(
        (r) => resolve({ status: r.statusCode, body: r.body || "" }),
        (e) => reject(new Error(String((e && e.error) || e)))
      );
    } else {
      reject(new Error("无可用 HTTP 客户端"));
    }
  });
}
async function requestJson(method, url, headers, body) {
  const { status, body: text } = await request(method, url, headers, body);
  let json = null;
  try { json = JSON.parse(text); } catch (e) { /* 非 JSON 按失败处理 */ }
  if (!json || typeof json !== "object") {
    // CheckIn 在 vusession 过期时返回 HTTP 200 空 body
    throw new Error(text.trim() ? `接口返回异常（HTTP ${status || "?"}）` : "登录态已过期（接口返回空响应），请重新抓 CK");
  }
  return json;
}
const rpc = (path, data) =>
  `https://vip.video.qq.com/rpc/trpc.new_task_system.task_system.TaskSystem/${path}?rpc_data=${encodeURIComponent(JSON.stringify(data))}`;

// ---------- 抓 CK ----------
function saveCaptured(key, value, valid) {
  if (!value || !valid) {
    console.log(`[腾讯视频] ${key} 无效，保留旧值`);
    return;
  }
  if (value === read(key)) {
    console.log(`[腾讯视频] ${key} 未变动`);
    return;
  }
  write(key, value);
  notify("腾讯视频 CK 已更新", `${key} · 抓完请关闭抓取模块`);
}
function capture() {
  const url = $request.url || "";
  const headers = $request.headers || {};
  const cookie = headers.Cookie || headers.cookie || "";
  if (/TaskSystem\/ReadTaskList(?:\?|$)/.test(url)) {
    // App 会员中心任务列表请求，带完整登录 Cookie
    saveCaptured(KEY.cookie, cookie, /vusession=/.test(cookie));
  } else if (/HotRankServantHttp\/HotRankHttp(?:\?|$)/.test(url)) {
    // 网页版请求，取刷新 vusession 用的 Cookie
    saveCaptured(KEY.refreshCookie, cookie, /vusession=|refresh_token=/.test(cookie));
  } else if (/WebLoginTrpc\/NewRefresh(?:\?|$)/.test(url)) {
    // 网页版刷新请求体，含刷新凭据；同请求 Cookie 一并兜底更新
    let valid = false;
    try { valid = !!JSON.parse($request.body || ""); } catch (e) { valid = false; }
    saveCaptured(KEY.refreshBody, $request.body || "", valid);
    if (cookie && /vusession=|refresh_token=/.test(cookie)) saveCaptured(KEY.refreshCookie, cookie, true);
  }
}

// ---------- 签到流程 ----------
let cookie = read(KEY.cookie);

function cookieVal(name) {
  const m = new RegExp(`(?:^|;\\s*)${name}=([^;]*)`).exec(cookie || "");
  return m ? m[1] : "";
}
function setCookieVal(name, value) {
  const re = new RegExp(`(^|;\\s*)${name}=[^;]*`);
  if (re.test(cookie)) cookie = cookie.replace(re, `$1${name}=${value}`);
  else cookie = `${cookie}; ${name}=${value}`;
}
// vusession 约 2 小时过期，签到前先用 App 账号网关续期（vuid+vusession+vurefresh）
async function refreshByApp() {
  const vuid = cookieVal("vqq_vuserid") || cookieVal("v_vuserid") || cookieVal("vuserid");
  const sess = cookieVal("vqq_vusession") || cookieVal("v_vusession") || cookieVal("vusession");
  const rt = cookieVal("vqq_refresh_token") || cookieVal("v_vurefresh") ||
    cookieVal("vurefresh") || cookieVal("refresh_token");
  if (!vuid || !sess || !rt) {
    console.log("[腾讯视频] Cookie 缺续期字段（vuid/vusession/refresh），跳过 App 续期");
    return false;
  }
  try {
    const obj = await requestJson("post",
      "https://pbaccess.video.qq.com/trpc.anywhere_door.account.Account/Refresh?vplatform=5",
      { Cookie: cookie, "Content-Type": "application/json" },
      JSON.stringify({ vuid: Number(vuid) || vuid, vusession: sess, vurefresh: rt }));
    const d = obj.data || obj;
    if (!d || !d.vusession) {
      const err = (obj && (obj.ret ?? obj.errcode ?? (obj.data && obj.data.errcode))) ?? "无返回码";
      const msg = (obj && (obj.msg || obj.message || (obj.data && obj.data.msg))) || "";
      console.log(`[腾讯视频] App 续期失败（返回码 ${err}${msg ? "，" + msg : ""}），尝试网页刷新通道`);
      return false;
    }
    for (const n of ["vqq_vusession", "v_vusession", "vusession"]) {
      if (cookieVal(n)) setCookieVal(n, d.vusession);
    }
    const newRt = d.vurefresh || d.refresh_token;
    if (newRt) {
      for (const n of ["vqq_refresh_token", "v_vurefresh", "vurefresh", "refresh_token"]) {
        if (cookieVal(n)) setCookieVal(n, newRt);
      }
    }
    write(KEY.cookie, cookie);
    console.log("[腾讯视频] 登录态续期成功");
    return true;
  } catch (e) {
    console.log(`[腾讯视频] App 续期异常，尝试网页刷新通道：${e.message}`);
    return false;
  }
}

async function refreshSession() {
  if (await refreshByApp()) return;
  const refreshCookie = read(KEY.refreshCookie);
  const refreshBody = read(KEY.refreshBody);
  if (!refreshCookie || !refreshBody) return;
  try {
    const obj = await requestJson("post",
      "https://pbaccess.video.qq.com/trpc.video_account_login.web_login_trpc.WebLoginTrpc/NewRefresh",
      { Cookie: refreshCookie, Origin: "https://v.qq.com", Referer: "https://v.qq.com/", "Content-Type": "application/json" },
      refreshBody);
    const session = obj.data && obj.data.errcode === 0 && obj.data.vusession;
    if (!session) {
      console.log("[腾讯视频] vusession 刷新失败，沿用原 Cookie");
      return;
    }
    if (/vqq_vusession=/.test(cookie)) cookie = cookie.replace(/vqq_vusession=[^;]*/, `vqq_vusession=${session}`);
    else if (/(?:^|;\s*)vusession=/.test(cookie)) cookie = cookie.replace(/vusession=[^;]*/, `vusession=${session}`);
    else cookie = `${cookie}; vqq_vusession=${session}`;
    console.log("[腾讯视频] vusession 刷新成功");
  } catch (e) {
    console.log(`[腾讯视频] vusession 刷新异常，沿用原 Cookie：${e.message}`);
  }
}

async function getVipInfo() {
  const obj = await requestJson("post",
    "https://vip.video.qq.com/rpc/trpc.query_vipinfo.vipinfo.QueryVipInfo/GetVipUserInfoH5",
    { Cookie: cookie, "Content-Type": "application/json" },
    JSON.stringify({ geticon: 1, viptype: "svip|sports|nfl", platform: 5 }));
  if (!obj.servicetype) return null; // 无会员信息字段视为 CK 失效
  return {
    isVip: obj.vip === 1 || !!(obj.svip_info && obj.svip_info.vip === 1),
    isSportsVip: !!((obj.sports && obj.sports.vip && obj.sports.vip.vip === 1) ||
      (obj.sports && obj.sports.svip && obj.sports.svip.vip === 1)),
    level: obj.level, score: obj.score, endTime: obj.endTime,
  };
}

async function readTaskList(businessId, channelId, referer) {
  const data = { business_id: businessId, platform: 5 };
  if (channelId) data.channel_id = channelId;
  const obj = await requestJson("get", rpc("ReadTaskList", data), { Cookie: cookie, Referer: referer });
  if (obj.ret !== 0) throw new Error(obj.msg || `任务列表 ret=${obj.ret}`);
  return obj;
}
function findTask(obj, title) {
  const list = Array.isArray(obj.task_list) ? obj.task_list : [];
  return list.find((t) => t && t.task_maintitle === title) || null;
}

// 返回 { state: success|already|full|skip|fail, text }
async function videoCheckIn() {
  if (parseBool(read(KEY.skipCheckIn))) return { state: "skip", text: "视频签到已按设置跳过" };
  if (read(KEY.lastVideoDate) === today()) return { state: "already", text: "视频今日已签到" };
  try {
    const list = await readTaskList("1", null, GRADE_REFERER);
    const limit = list.limit_info || {};
    if (typeof limit.month_limit === "number" && limit.month_limit > 0 &&
        typeof limit.month_received_score === "number" && limit.month_received_score >= limit.month_limit) {
      return { state: "full", text: `本月 V 力值已满 ${limit.month_limit}` };
    }
    const task = findTask(list, "VIP会员每日签到");
    if (task && task.task_status) {
      write(KEY.lastVideoDate, today());
      return { state: "already", text: "视频今日已签到" };
    }
  } catch (e) {
    console.log(`[腾讯视频] 任务列表获取失败，直接尝试签到：${e.message}`);
  }
  const obj = await requestJson("get", rpc("CheckIn", {}), { Cookie: cookie, Referer: GRADE_REFERER });
  if (obj.ret === 0 && obj.check_in_score != null) {
    write(KEY.lastVideoDate, today());
    let text = `视频签到 +${obj.check_in_score} V力值`;
    const award = await watchAward();
    if (award) text += ` · ${award}`;
    return { state: "success", text };
  }
  if (obj.ret === -2002) {
    write(KEY.lastVideoDate, today());
    return { state: "already", text: "视频今日已签到" };
  }
  return { state: "fail", text: `视频签到失败${obj.msg ? `：${obj.msg}` : `（ret=${obj.ret}）`}` };
}

async function watchAward() {
  try {
    const obj = await requestJson("get", rpc("ProvideAward", { task_id: 1 }), { Cookie: cookie, Referer: GRADE_REFERER });
    if (obj.ret === 0 && obj.check_in_score != null) return `观看任务 +${obj.check_in_score} V力值`;
    console.log(`[腾讯视频] 观看任务未领取 ret=${obj.ret}`);
  } catch (e) {
    console.log(`[腾讯视频] 观看任务异常：${e.message}`);
  }
  return "";
}

async function sportsCheckIn() {
  if (read(KEY.lastSportsDate) === today()) return { state: "already", text: "体育今日已签到" };
  try {
    const list = await readTaskList(3, 4, SPORTS_REFERER);
    const task = findTask(list, "每日签到");
    if (task && task.task_status) {
      write(KEY.lastSportsDate, today());
      return { state: "already", text: "体育今日已签到" };
    }
  } catch (e) {
    console.log(`[腾讯视频] 体育任务列表获取失败，直接尝试签到：${e.message}`);
  }
  const obj = await requestJson("get", rpc("CheckIn", { task_id: 8006 }), { Cookie: cookie, Referer: SPORTS_REFERER });
  if (obj.ret === 0 && obj.check_in_score != null) {
    write(KEY.lastSportsDate, today());
    return { state: "success", text: `体育签到 +${obj.check_in_score} 热爱值` };
  }
  if (obj.ret === -2002) {
    write(KEY.lastSportsDate, today());
    return { state: "already", text: "体育今日已签到" };
  }
  return { state: "fail", text: `体育签到失败${obj.msg ? `：${obj.msg}` : `（ret=${obj.ret}）`}` };
}

async function claimTicket(monthly) {
  const query = monthly
    ? "otype=xjson&act_id=118561&module_id=165163&type=100160&option=100"
    : "otype=xjson&act_id=118561&module_id=158089&type=90&option=5";
  const obj = await requestJson("get", `https://activity.video.qq.com/fcgi-bin/asyn_activity?${query}`,
    { Cookie: cookie, Origin: "https://film.video.qq.com", Referer: "https://film.video.qq.com/x/sports-vip-channel/?from=tab" });
  const name = monthly ? "每月球票" : "每日球票";
  if (obj.ret === 0) return { state: "success", text: `${name}已领取` };
  if (obj.ret === -2021 || obj.ret === -903) return { state: "already", text: `${name}已领过` };
  return { state: "fail", text: `${name}领取失败${obj.msg ? `：${obj.msg}` : `（ret=${obj.ret}）`}` };
}

async function run() {
  console.log("[腾讯视频] 版本 v1.0.2，开始执行签到");
  if (!cookie) {
    notify("腾讯视频签到失败", "未抓取 CK，请开启抓取模块后打开 App 会员中心");
    return;
  }
  await refreshSession();
  let vip;
  try {
    vip = await getVipInfo();
  } catch (e) {
    notify("腾讯视频签到失败", `网络或接口异常：${e.message}`);
    return;
  }
  if (!vip) {
    notify("腾讯视频 CK 已失效", "请开启抓取模块重新抓取，抓完关闭");
    return;
  }
  if (!vip.isVip && !vip.isSportsVip) {
    notify("腾讯视频签到跳过", "当前账号不是视频或体育会员");
    return;
  }
  const results = [];
  if (vip.isVip) {
    try { results.push(await videoCheckIn()); }
    catch (e) { results.push({ state: "fail", text: `视频签到失败：${e.message}` }); }
  }
  if (vip.isSportsVip) {
    try { results.push(await sportsCheckIn()); } catch (e) { results.push({ state: "fail", text: `体育签到失败：${e.message}` }); }
    try { results.push(await claimTicket(false)); } catch (e) { results.push({ state: "fail", text: `每日球票失败：${e.message}` }); }
    const targetDay = parseInt(read(KEY.monthTicketDay), 10) || 1;
    if (new Date().getDate() === targetDay) {
      try { results.push(await claimTicket(true)); } catch (e) { results.push({ state: "fail", text: `每月球票失败：${e.message}` }); }
    }
  }
  const failed = results.some((r) => r.state === "fail");
  const succeeded = results.some((r) => r.state === "success");
  const title = failed ? (succeeded ? "腾讯视频签到部分失败" : "腾讯视频签到失败")
    : succeeded ? "腾讯视频签到成功" : "腾讯视频今日已签到";
  const vipText = vip.isVip && vip.level != null ? ` · V${vip.level}` : "";
  notify(title, results.map((r) => r.text).join(" · ") + vipText);
}

// ---------- 入口 ----------
if (typeof $request !== "undefined" && $request && $request.url) {
  try { capture(); } catch (e) { console.log(`[腾讯视频] 抓 CK 异常：${e.message}`); }
  $done({});
} else {
  run().catch((e) => notify("腾讯视频签到失败", e.message)).finally(() => $done({}));
}
