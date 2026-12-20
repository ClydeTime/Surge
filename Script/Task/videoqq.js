/*
腾讯视频签到 — Surge 版
来源: WowYiJiu
参考: https://raw.githubusercontent.com/WowYiJiu/Personal/main/Script/tenvideo.js
适配: MartinsKing
版本: v1.0.5（2026-12-20）

用法: 开启 GetCookie，进 App 会员中心抓取（多域名增量合并，并收割
App 续期滚动的令牌），抓完关闭；每天 05:00 自动签到。
*/

const KEY = {
  cookie: "txspCookie",
  refreshCookie: "txspRefreshCookie",
  refreshBody: "txspRefreshBody",
  monthTicketDay: "dayOfGetMonthTicket",
  skipCheckIn: "isSkipTxspCheckIn",
  lastVideoDate: "txspLastVideoSignDate",
  lastSportsDate: "txspLastSportsSignDate",
  renewForm: "txspRenewForm",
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
        resolve({ status: response && response.status, headers: (response && response.headers) || {}, body: data == null ? "" : String(data) });
      });
    } else if (typeof $task !== "undefined") {
      options.method = method.toUpperCase();
      $task.fetch(options).then(
        (r) => resolve({ status: r.statusCode, headers: r.headers || {}, body: r.body || "" }),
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
// 会员中心 WebView 的请求分散在多个域名，且单个请求未必带全字段
// （实测 ReadTaskList 就不带 vusession），所以多域名增量合并：
// 新字段覆盖、缺失字段保留，绝不整串覆盖冲掉续期令牌。
const AUTH_FIELDS = {
  vuid: ["vqq_vuserid", "v_vuserid", "vuserid"],
  sess: ["vqq_vusession", "v_vusession", "vusession"],
  refresh: ["vqq_refresh_token", "v_vurefresh", "vurefresh", "refresh_token", "v_t_refresh_token"],
};
function parseCookie(str) {
  const map = new Map();
  for (const part of String(str || "").split(";")) {
    const i = part.indexOf("=");
    if (i <= 0) continue;
    const k = part.slice(0, i).trim(), v = part.slice(i + 1).trim();
    if (k) map.set(k, v);
  }
  return map;
}
function serializeCookie(map) {
  return [...map].filter(([k]) => k).map(([k, v]) => `${k}=${v}`).join("; ");
}
function mergeCookie(oldStr, newStr) {
  const map = parseCookie(oldStr);
  for (const [k, v] of parseCookie(newStr)) if (v) map.set(k, v);
  return serializeCookie(map);
}
function pickField(cookieStr, kind) {
  const map = parseCookie(cookieStr);
  for (const n of AUTH_FIELDS[kind]) if (map.get(n)) return { field: n, value: map.get(n) };
  return { field: "", value: "" };
}
function hasAuth(cookieStr) {
  return !!(pickField(cookieStr, "sess").value || pickField(cookieStr, "refresh").value);
}
function identityOf(cookieStr) {
  if (!cookieStr) return "";
  return pickField(cookieStr, "vuid").value + "|" + pickField(cookieStr, "refresh").value;
}
function mergeSetCookie(cookieStr, headers) {
  let sc = "";
  for (const k of Object.keys(headers || {})) if (k.toLowerCase() === "set-cookie") sc = headers[k];
  if (!sc) return cookieStr;
  const map = parseCookie(cookieStr);
  for (const line of (Array.isArray(sc) ? sc : String(sc).split(/\n/))) {
    const m = /^\s*([^=;\s]+)=([^;]*)/.exec(String(line));
    if (m && m[2] && !/^(expires|domain|path|max-age|samesite|secure|httponly)$/i.test(m[1])) map.set(m[1], m[2]);
  }
  return serializeCookie(map);
}
function saveMerged(merged, via) {
  const old = read(KEY.cookie);
  if (!hasAuth(merged) || merged === old) return;
  write(KEY.cookie, merged);
  const hasRt = !!pickField(merged, "refresh").value;
  const fields = [...parseCookie(merged).keys()].filter((n) => /vusession|refresh|vurefresh|vuserid/.test(n));
  console.log(`[腾讯视频] 已从${via}更新登录态（${hasRt ? "含续期令牌" : "只有会话令牌"}，字段 ${fields.join("/") || "无"}）`);
  if (identityOf(old) !== identityOf(merged)) {
    notify("腾讯视频 CK 已更新", hasRt ? "含续期令牌，抓完请关闭抓取模块" : "只有会话令牌，建议再进一次会员中心");
  }
}
function capture() {
  const url = $request.url || "";
  const headers = $request.headers || {};
  const incoming = headers.Cookie || headers.cookie || "";
  const host = (/^https?:\/\/([^/?#]+)/i.exec(url) || [])[1] || "";
  // 续期收割：App 自己续期时，把滚动后的令牌收下来，避免存的旧令牌被轮换作废
  if (typeof $response !== "undefined" && $response) {
    let merged = mergeSetCookie(mergeCookie(read(KEY.cookie), incoming), $response.headers);
    try {
      const obj = JSON.parse($response.body || "");
      const d = (obj && (obj.data || obj)) || {};
      const map = parseCookie(merged);
      if (d.vusession) for (const n of AUTH_FIELDS.sess) if (map.get(n)) map.set(n, d.vusession);
      const rt = d.vurefresh || d.refresh_token;
      if (rt) {
        const f = pickField(merged, "refresh").field || "vqq_refresh_token";
        map.set(f, rt);
      }
      merged = serializeCookie(map);
    } catch (e) { /* 响应非 JSON，只合并 Cookie */ }
    saveMerged(merged, "App 续期响应");
    return;
  }
  // 网页刷新请求体留一份作续期兜底
  if (/WebLoginTrpc\/NewRefresh(?:\?|$)/.test(url) && $request.body && hasAuth(incoming)) {
    write(KEY.refreshCookie, incoming);
    write(KEY.refreshBody, $request.body);
  }
  if (!hasAuth(incoming)) return; // 不带登录字段的普通请求,静默跳过
  saveMerged(mergeCookie(read(KEY.cookie), incoming), host);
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
const RENEW_HEADERS = {
  "Content-Type": "application/json",
  Accept: "application/json, text/plain, */*",
  "Accept-Language": "zh-CN,zh;q=0.9",
  Origin: "https://film.video.qq.com",
  Referer: "https://film.video.qq.com/",
  "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
};
// 三种登录形态的字段必须成套使用:合并抓取后旧形态的过期字段可能还留着,
// 混搭(新会话+旧令牌)会被服务端拒(实测返回码 20607),所以逐套尝试。
const LOGIN_FORMS = [
  { name: "QQ", vuid: "vqq_vuserid", sess: "vqq_vusession", rt: "vqq_refresh_token" },
  { name: "手机号", vuid: "v_vuserid", sess: "v_vusession", rt: "v_vurefresh" },
  { name: "微信/网页", vuid: "vuserid", sess: "vusession", rt: "refresh_token" },
];
async function refreshByApp() {
  const present = [...parseCookie(cookie).keys()].filter((n) => /vusession|refresh|vurefresh|vuserid/.test(n));
  console.log(`[腾讯视频] 现有登录字段：${present.join("/") || "无"}`);
  const preferred = read(KEY.renewForm);
  const forms = LOGIN_FORMS.filter((f) => cookieVal(f.vuid) && cookieVal(f.sess) && cookieVal(f.rt))
    .sort((a, b) => (b.name === preferred) - (a.name === preferred));
  if (!forms.length) {
    console.log("[腾讯视频] 没有成套的续期字段（vuid/vusession/refresh），跳过 App 续期");
    return false;
  }
  for (const f of forms) {
    try {
      const resp = await request("post",
        "https://pbaccess.video.qq.com/trpc.anywhere_door.account.Account/Refresh?vplatform=5",
        { Cookie: cookie, ...RENEW_HEADERS },
        JSON.stringify({ vuid: Number(cookieVal(f.vuid)) || cookieVal(f.vuid), vusession: cookieVal(f.sess), vurefresh: cookieVal(f.rt) }));
      let obj = {};
      try { obj = JSON.parse(resp.body); } catch (e) { /* 非 JSON 按失败处理 */ }
      cookie = mergeSetCookie(cookie, resp.headers);
      const d = obj.data || obj;
      if (!d || !d.vusession) {
        const err = (obj && (obj.ret ?? obj.errcode ?? (obj.data && obj.data.errcode))) ?? "无返回码";
        const msg = (obj && (obj.msg || obj.message || (obj.data && obj.data.msg))) || "";
        console.log(`[腾讯视频] ${f.name}形态续期失败（返回码 ${err}${msg ? "，" + msg : ""}）`);
        continue;
      }
      for (const n of AUTH_FIELDS.sess) if (cookieVal(n)) setCookieVal(n, d.vusession);
      const newRt = d.vurefresh || d.refresh_token;
      if (newRt) for (const n of AUTH_FIELDS.refresh) if (cookieVal(n)) setCookieVal(n, newRt);
      write(KEY.cookie, cookie);
      write(KEY.renewForm, f.name);
      console.log(`[腾讯视频] 登录态续期成功（${f.name}形态）`);
      return true;
    } catch (e) {
      console.log(`[腾讯视频] ${f.name}形态续期异常：${e.message}`);
    }
  }
  write(KEY.cookie, cookie);
  console.log("[腾讯视频] App 续期全失败，尝试网页刷新通道");
  return false;
}

async function refreshSession() {
  if (await refreshByApp()) return;
  const refreshCookie = read(KEY.refreshCookie);
  const refreshBody = read(KEY.refreshBody);
  if (!refreshCookie || !refreshBody) return;
  try {
    const resp = await request("post",
      "https://pbaccess.video.qq.com/trpc.video_account_login.web_login_trpc.WebLoginTrpc/NewRefresh",
      { Cookie: refreshCookie, ...RENEW_HEADERS },
      refreshBody);
    let obj = {};
    try { obj = JSON.parse(resp.body); } catch (e) { /* 非 JSON 按失败处理 */ }
    cookie = mergeSetCookie(cookie, resp.headers);
    write(KEY.cookie, cookie);
    const session = obj.data && obj.data.errcode === 0 && obj.data.vusession;
    if (!session) {
      const err = (obj.data && obj.data.errcode) ?? obj.ret ?? "无返回码";
      console.log(`[腾讯视频] 网页刷新也失败（返回码 ${err}），沿用原 Cookie`);
      return;
    }
    if (/vqq_vusession=/.test(cookie)) cookie = cookie.replace(/vqq_vusession=[^;]*/, `vqq_vusession=${session}`);
    else if (/(?:^|;\s*)vusession=/.test(cookie)) cookie = cookie.replace(/vusession=[^;]*/, `vusession=${session}`);
    else cookie = `${cookie}; vqq_vusession=${session}`;
    console.log("[腾讯视频] 网页刷新通道续期成功");
  } catch (e) {
    console.log(`[腾讯视频] 网页刷新异常，沿用原 Cookie：${e.message}`);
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
    console.log(obj.ret === -2003 ? "[腾讯视频] 观看任务还没完成，奖励暂未领取" : `[腾讯视频] 观看任务未领取（返回码 ${obj.ret}）`);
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
  console.log("[腾讯视频] 版本 v1.0.5，开始执行签到");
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
