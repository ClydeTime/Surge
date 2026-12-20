/*
腾讯视频会员 V力值任务 — Surge 版
来源: WowYiJiu
参考: https://raw.githubusercontent.com/WowYiJiu/Personal/main/Script/tenvideo.js
适配: MartinsKing
版本: v1.2.2（2026-12-20）

用法: 开启 GetCookie，进 App 会员中心抓取，抓完关闭；
每天 05:00 自动续期，做 V力值活跃任务并汇报每一项。
*/

const KEY = {
  cookie: "txspCookie",
  monthTicketDay: "dayOfGetMonthTicket",
  skipCheckIn: "isSkipTxspCheckIn",
  lastSportsDate: "txspLastSportsSignDate",
  renewForm: "txspRenewForm",
};
const GRADE_REFERER = "https://film.video.qq.com/x/grade/?ptag=user.apho&ovscroll=0&hidetitlebar=1&isDarkMode=1&uiType=REGULAR";
const SPORTS_REFERER = "https://film.video.qq.com/x/sports-grade/?ovscroll=0&hidetitlebar=1&immersive=1";

// ---------- 存储与通知 ----------
function read(key) {
  const value = $persistentStore.read(key);
  return value == null ? "" : String(value);
}
function write(key, value) {
  return $persistentStore.write(String(value), key);
}
function notify(title, body) {
  $notification.post(title, "", body || "");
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
    $httpClient[method](options, (error, response, data) => {
      if (error) return reject(new Error(String(error)));
      resolve({ status: response && response.status, headers: (response && response.headers) || {}, body: data == null ? "" : String(data) });
    });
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
function capture() {
  const headers = $request.headers || {};
  const incoming = headers.Cookie || headers.cookie || "";
  if (!hasAuth(incoming)) return; // 不带登录字段的请求静默跳过,不打日志
  const old = read(KEY.cookie);
  const merged = mergeCookie(old, incoming);
  if (merged === old) return;
  write(KEY.cookie, merged);
  if (identityOf(old) !== identityOf(merged)) {
    const hasRt = !!pickField(merged, "refresh").value;
    console.log(`[腾讯视频V力值] 登录态已更新（${hasRt ? "含续期令牌" : "只有会话令牌"}）`);
    notify("腾讯视频V力值 CK 已更新", hasRt ? "含续期令牌，抓完请关闭抓取模块" : "只有会话令牌，建议再进一次会员中心");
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
  const preferred = read(KEY.renewForm);
  const forms = LOGIN_FORMS.filter((f) => cookieVal(f.vuid) && cookieVal(f.sess) && cookieVal(f.rt))
    .sort((a, b) => (b.name === preferred) - (a.name === preferred));
  if (!forms.length) {
    console.log("[腾讯视频V力值] 登录态不完整，无法续期，请重新抓 CK");
    return false;
  }
  let lastErr = "";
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
        lastErr = (obj && (obj.ret ?? obj.errcode ?? (obj.data && obj.data.errcode))) ?? "无返回码";
        continue;
      }
      for (const n of AUTH_FIELDS.sess) if (cookieVal(n)) setCookieVal(n, d.vusession);
      const newRt = d.vurefresh || d.refresh_token;
      if (newRt) for (const n of AUTH_FIELDS.refresh) if (cookieVal(n)) setCookieVal(n, newRt);
      write(KEY.cookie, cookie);
      write(KEY.renewForm, f.name);
      console.log("[腾讯视频V力值] 登录态续期成功");
      return true;
    } catch (e) {
      lastErr = e.message;
    }
  }
  write(KEY.cookie, cookie);
  console.log(`[腾讯视频V力值] 登录态续期失败（${lastErr}），沿用原登录态`);
  return false;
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

// V力值活跃任务:签到/手机看视频自动完成,福袋/爱玩自动尝试(访问跳转页+领取),
// 消费积分兑好物要花积分,只汇报不自动兑换
const AUTO_TASKS = ["赠送好友福袋", "访问爱玩小游戏专区"];
function taskIdOf(t) {
  return t && (t.task_id ?? t.taskId ?? t.id);
}
function taskUrlOf(t) {
  if (!t) return "";
  for (const k of ["task_jump_url", "jump_url", "task_url", "url", "link", "jumpUrl"]) {
    const v = t[k];
    if (typeof v === "string" && /^https:\/\/[a-z0-9.-]*qq\.com\//i.test(v)) return v;
  }
  return "";
}
// 未完成时真尝试:先访问任务跳转页(访问类任务靠这个触发),再领取奖励
async function attemptTask(title, t) {
  const url = taskUrlOf(t);
  if (url) {
    try { await request("get", url, { Cookie: cookie, Referer: GRADE_REFERER }); } catch (e) { /* 访问失败继续尝试领取 */ }
  }
  const taskId = taskIdOf(t);
  if (taskId == null) return null;
  try {
    const obj = await requestJson("get", rpc("ProvideAward", { task_id: taskId }), { Cookie: cookie, Referer: GRADE_REFERER });
    if (obj.ret === 0 && obj.check_in_score != null) return obj.check_in_score;
  } catch (e) { /* 领取异常按未完成汇报 */ }
  return null;
}
async function vScoreTasks() {
  const parts = [];
  let state = "already";
  let list = null;
  try {
    list = await readTaskList("1", null, GRADE_REFERER);
  } catch (e) {
    console.log(`[腾讯视频V力值] 任务列表获取失败，直接尝试签到：${e.message}`);
  }
  const limit = (list && list.limit_info) || {};
  const monthFull = typeof limit.month_limit === "number" && limit.month_limit > 0 &&
    typeof limit.month_received_score === "number" && limit.month_received_score >= limit.month_limit;

  // VIP会员每日签到
  const signTask = list && findTask(list, "VIP会员每日签到");
  let signText;
  if (parseBool(read(KEY.skipCheckIn))) {
    signText = "每日签到已按设置跳过";
  } else if (monthFull) {
    signText = `本月 V力值已满 ${limit.month_limit}，签到跳过`;
  } else if (signTask && signTask.task_status) {
    signText = "每日签到已完成";
  } else {
    const obj = await requestJson("get", rpc("CheckIn", {}), { Cookie: cookie, Referer: GRADE_REFERER });
    if (obj.ret === 0 && obj.check_in_score != null) {
      signText = `每日签到 +${obj.check_in_score} V力值`;
      state = "success";
    } else if (obj.ret === -2002) {
      signText = "每日签到已完成";
    } else {
      signText = `每日签到失败${obj.msg ? `：${obj.msg}` : `（返回码 ${obj.ret}）`}`;
      state = "fail";
    }
  }
  parts.push(signText);
  console.log(`[腾讯视频V力值] ${signText}`);

  // 手机看视频:每次都尝试领取并汇报,不因签到已完成而跳过
  const watchTask = list && findTask(list, "手机看视频");
  if (watchTask && watchTask.task_status) {
    parts.push("手机看视频已完成");
    console.log("[腾讯视频V力值] 手机看视频：已完成");
  } else {
    const taskIds = [...new Set([(watchTask && taskIdOf(watchTask)) || 1, 1])];
    let claimed = null;
    for (const taskId of taskIds) {
      try {
        const obj = await requestJson("get", rpc("ProvideAward", { task_id: taskId }), { Cookie: cookie, Referer: GRADE_REFERER });
        if (obj.ret === 0 && obj.check_in_score != null) { claimed = obj.check_in_score; break; }
      } catch (e) { /* 空响应表示未达领取条件,换下一个 task_id 再试 */ }
    }
    if (claimed != null) {
      parts.push(`手机看视频 +${claimed} V力值`);
      console.log(`[腾讯视频V力值] 手机看视频：已领取 +${claimed} V力值`);
      if (state !== "fail") state = "success";
    } else {
      parts.push("手机看视频未完成");
      console.log("[腾讯视频V力值] 手机看视频：未完成（看满60分钟+5，120分钟+10）");
    }
  }

  // 福袋/爱玩:未完成就自动尝试,尝试后重查任务列表确认是否真完成
  if (!list) {
    parts.push("其余活跃任务状态未知（任务列表获取失败）");
  } else {
    const pending = AUTO_TASKS.map((title) => [title, findTask(list, title)])
      .filter(([, t]) => t && !t.task_status);
    const claimed = {};
    for (const [title, t] of pending) {
      const score = await attemptTask(title, t);
      if (score != null) claimed[title] = score;
    }
    let fresh = list;
    if (pending.length) {
      try { fresh = await readTaskList("1", null, GRADE_REFERER); } catch (e) { /* 重查失败沿用原列表 */ }
    }
    for (const title of AUTO_TASKS) {
      const t = findTask(fresh, title) || findTask(list, title);
      if (!t) continue;
      if (claimed[title] != null) {
        parts.push(`${title} +${claimed[title]} V力值`);
        console.log(`[腾讯视频V力值] ${title}：已自动完成 +${claimed[title]} V力值`);
        if (state !== "fail") state = "success";
      } else if (t.task_status) {
        parts.push(`${title}已完成`);
        console.log(`[腾讯视频V力值] ${title}：已完成`);
      } else {
        parts.push(`${title}未完成`);
        console.log(`[腾讯视频V力值] ${title}：自动尝试后仍未完成，需在 App 里操作`);
      }
    }
    const shop = findTask(fresh, "消费积分兑好物");
    if (shop) {
      const done = !!shop.task_status;
      parts.push(`消费积分兑好物${done ? "已完成" : "未完成（月限1次）"}`);
      console.log(`[腾讯视频V力值] 消费积分兑好物：${done ? "已完成" : "未完成（月限1次，要花积分，不自动兑换）"}`);
    }
  }
  return { state, text: parts.join("\n") };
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
    console.log(`[腾讯视频V力值] 体育任务列表获取失败，直接尝试签到：${e.message}`);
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
  console.log("[腾讯视频V力值] 版本 v1.2.2，开始执行 V力值任务");
  if (!cookie) {
    notify("腾讯视频V力值任务失败", "未抓取 CK，请开启抓取模块后打开 App 会员中心");
    return;
  }
  await refreshByApp();
  let vip;
  try {
    vip = await getVipInfo();
  } catch (e) {
    notify("腾讯视频V力值任务失败", `网络或接口异常：${e.message}`);
    return;
  }
  if (!vip) {
    notify("腾讯视频V力值 CK 已失效", "请开启抓取模块重新抓取，抓完关闭");
    return;
  }
  if (!vip.isVip && !vip.isSportsVip) {
    notify("腾讯视频V力值任务跳过", "当前账号不是视频或体育会员");
    return;
  }
  const results = [];
  if (vip.isVip) {
    try { results.push(await vScoreTasks()); }
    catch (e) { results.push({ state: "fail", text: `V力值任务失败：${e.message}` }); }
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
  const title = failed ? "腾讯视频V力值任务失败" : "腾讯视频V力值任务";
  const vipLine = vip.isVip && vip.level != null ? `🏅 您当前的会员等级为 V${vip.level}\n` : "";
  const mark = (line) => /失败/.test(line) ? `❌ ${line}`
    : /未完成/.test(line) ? `⏳ ${line}`
    : /未知|异常/.test(line) ? `⚠️ ${line}`
    : /跳过|已满/.test(line) ? `➖ ${line}`
    : `✅ ${line}`;
  const body = results.map((r) => r.text.split("\n").map(mark).join("\n")).join("\n");
  notify(title, vipLine + body);
}

// ---------- 入口 ----------
if (typeof $request !== "undefined" && $request && $request.url) {
  try { capture(); } catch (e) { console.log(`[腾讯视频V力值] 抓 CK 异常：${e.message}`); }
  $done({});
} else {
  run().catch((e) => notify("腾讯视频V力值任务失败", e.message)).finally(() => $done({}));
}
