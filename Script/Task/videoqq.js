/*
腾讯视频会员 V力值任务 — Surge 版
来源: WowYiJiu
参考: https://raw.githubusercontent.com/WowYiJiu/Personal/main/Script/tenvideo.js
适配: MartinsKing
版本: v1.3.0（2026-12-20）

用法: 开启 GetCookie 进 App 会员中心抓取，抓完关闭；每天 05:00 自动续期并做活跃任务。
*/

// ---------- 配置 ----------
const VERSION = "v1.3.0";
const LOG_TAG = "[腾讯视频V力值]";
const STORAGE_KEYS = {
  cookie: "txspCookie",
  renewForm: "txspRenewForm",
  skipCheckIn: "isSkipTxspCheckIn",
  sportsSignDate: "txspLastSportsSignDate",
  monthTicketDay: "dayOfGetMonthTicket",
};
const URLS = {
  gradePage: "https://film.video.qq.com/x/grade/?ptag=user.apho&ovscroll=0&hidetitlebar=1&isDarkMode=1&uiType=REGULAR",
  sportsPage: "https://film.video.qq.com/x/sports-grade/?ovscroll=0&hidetitlebar=1&immersive=1",
  refresh: "https://pbaccess.video.qq.com/trpc.anywhere_door.account.Account/Refresh?vplatform=5",
  vipInfo: "https://vip.video.qq.com/rpc/trpc.query_vipinfo.vipinfo.QueryVipInfo/GetVipUserInfoH5",
  ticket: "https://activity.video.qq.com/fcgi-bin/asyn_activity",
};
// 可自动尝试完成的活跃任务（消费积分兑好物要花积分，只汇报）
const AUTO_ATTEMPT_TASKS = ["赠送好友福袋", "访问爱玩小游戏专区"];
const SHOP_TASK = "消费积分兑好物";

// ---------- 基础工具 ----------
const log = (message) => console.log(`${LOG_TAG} ${message}`);
const notify = (title, body) => $notification.post(title, "", body || "");
const readStorage = (key) => { const v = $persistentStore.read(key); return v == null ? "" : String(v); };
const writeStorage = (key, value) => $persistentStore.write(String(value), key);
const isEnabled = (value) => value === true || value === "true" || value === "1";
function todayString() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// ---------- HTTP ----------
function httpRequest(method, url, headers, body) {
  return new Promise((resolve, reject) => {
    const options = { url, headers: headers || {}, timeout: 10 };
    if (body !== undefined) options.body = body;
    $httpClient[method](options, (error, response, data) => {
      if (error) return reject(new Error(String(error)));
      resolve({
        status: response && response.status,
        headers: (response && response.headers) || {},
        body: data == null ? "" : String(data),
      });
    });
  });
}
async function httpJson(method, url, headers, body) {
  const { status, body: text } = await httpRequest(method, url, headers, body);
  let json = null;
  try { json = JSON.parse(text); } catch (e) { /* 非 JSON 按失败处理 */ }
  if (!json || typeof json !== "object") {
    // vusession 过期时接口返回 HTTP 200 空 body
    throw new Error(text.trim()
      ? `接口返回异常（HTTP ${status || "?"}）`
      : "登录态已过期（接口返回空响应），请重新抓 CK");
  }
  return json;
}
function taskRpcUrl(method, data) {
  const base = "https://vip.video.qq.com/rpc/trpc.new_task_system.task_system.TaskSystem";
  return `${base}/${method}?rpc_data=${encodeURIComponent(JSON.stringify(data))}`;
}

// ---------- Cookie 处理 ----------
// 三种登录形态的字段名不同，且合并抓取后可能同时存在。
const AUTH_FIELDS = {
  userId: ["vqq_vuserid", "v_vuserid", "vuserid"],
  session: ["vqq_vusession", "v_vusession", "vusession"],
  refreshToken: ["vqq_refresh_token", "v_vurefresh", "vurefresh", "refresh_token", "v_t_refresh_token"],
};
function parseCookie(cookieString) {
  const map = new Map();
  for (const part of String(cookieString || "").split(";")) {
    const index = part.indexOf("=");
    if (index <= 0) continue;
    const name = part.slice(0, index).trim();
    if (name) map.set(name, part.slice(index + 1).trim());
  }
  return map;
}
function serializeCookie(map) {
  return [...map].map(([name, value]) => `${name}=${value}`).join("; ");
}
// 增量合并：新字段覆盖、缺失字段保留，绝不整串覆盖冲掉续期令牌
function mergeCookies(oldCookie, newCookie) {
  const map = parseCookie(oldCookie);
  for (const [name, value] of parseCookie(newCookie)) if (value) map.set(name, value);
  return serializeCookie(map);
}
function mergeSetCookie(cookieString, headers) {
  let setCookie = "";
  for (const name of Object.keys(headers || {})) {
    if (name.toLowerCase() === "set-cookie") setCookie = headers[name];
  }
  if (!setCookie) return cookieString;
  const map = parseCookie(cookieString);
  for (const line of (Array.isArray(setCookie) ? setCookie : String(setCookie).split(/\n/))) {
    const match = /^\s*([^=;\s]+)=([^;]*)/.exec(String(line));
    if (match && match[2] && !/^(expires|domain|path|max-age|samesite|secure|httponly)$/i.test(match[1])) {
      map.set(match[1], match[2]);
    }
  }
  return serializeCookie(map);
}
function firstAuthValue(cookieString, kind) {
  const map = parseCookie(cookieString);
  for (const name of AUTH_FIELDS[kind]) if (map.get(name)) return map.get(name);
  return "";
}
function hasAuthFields(cookieString) {
  return !!(firstAuthValue(cookieString, "session") || firstAuthValue(cookieString, "refreshToken"));
}

// ---------- 抓 CK ----------
// 会员中心请求分散在 vip/film 两域名且未必带全字段（实测 ReadTaskList 不带 vusession），故增量合并。
function captureCookie() {
  const headers = $request.headers || {};
  const incoming = headers.Cookie || headers.cookie || "";
  if (!hasAuthFields(incoming)) return; // 不带登录字段的请求静默跳过
  const oldCookie = readStorage(STORAGE_KEYS.cookie);
  const merged = mergeCookies(oldCookie, incoming);
  if (merged === oldCookie) return;
  writeStorage(STORAGE_KEYS.cookie, merged);
  const identityChanged =
    firstAuthValue(oldCookie, "userId") + "|" + firstAuthValue(oldCookie, "refreshToken") !==
    firstAuthValue(merged, "userId") + "|" + firstAuthValue(merged, "refreshToken");
  if (identityChanged) {
    const hasRefreshToken = !!firstAuthValue(merged, "refreshToken");
    log(`登录态已更新（${hasRefreshToken ? "含续期令牌" : "只有会话令牌"}）`);
    notify("腾讯视频V力值 CK 已更新",
      hasRefreshToken ? "含续期令牌，抓完请关闭抓取模块" : "只有会话令牌，建议再进一次会员中心");
  }
}

// ---------- 登录态续期 ----------
// vusession 约 2 小时过期，签到前用 App 网关续期。三种登录形态必须成套使用，
// 混搭会被服务端拒（实测 20607），故逐套尝试并记住成功的那套。
const LOGIN_FORMS = [
  { name: "QQ", userId: "vqq_vuserid", session: "vqq_vusession", refreshToken: "vqq_refresh_token" },
  { name: "手机号", userId: "v_vuserid", session: "v_vusession", refreshToken: "v_vurefresh" },
  { name: "微信/网页", userId: "vuserid", session: "vusession", refreshToken: "refresh_token" },
];
const REFRESH_HEADERS = {
  "Content-Type": "application/json",
  Accept: "application/json, text/plain, */*",
  "Accept-Language": "zh-CN,zh;q=0.9",
  Origin: "https://film.video.qq.com",
  Referer: "https://film.video.qq.com/",
  "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
};
let cookie = readStorage(STORAGE_KEYS.cookie);

function cookieValue(name) {
  const match = new RegExp(`(?:^|;\\s*)${name}=([^;]*)`).exec(cookie || "");
  return match ? match[1] : "";
}
function setCookieValue(name, value) {
  const pattern = new RegExp(`(^|;\\s*)${name}=[^;]*`);
  cookie = pattern.test(cookie)
    ? cookie.replace(pattern, `$1${name}=${value}`)
    : `${cookie}; ${name}=${value}`;
}
async function refreshSession() {
  const preferredForm = readStorage(STORAGE_KEYS.renewForm);
  const usableForms = LOGIN_FORMS
    .filter((form) => cookieValue(form.userId) && cookieValue(form.session) && cookieValue(form.refreshToken))
    .sort((a, b) => (b.name === preferredForm) - (a.name === preferredForm));
  if (!usableForms.length) {
    log("登录态不完整，无法续期，请重新抓 CK");
    return;
  }
  let lastError = "";
  for (const form of usableForms) {
    try {
      const response = await httpRequest("post", URLS.refresh,
        { Cookie: cookie, ...REFRESH_HEADERS },
        JSON.stringify({
          vuid: Number(cookieValue(form.userId)) || cookieValue(form.userId),
          vusession: cookieValue(form.session),
          vurefresh: cookieValue(form.refreshToken),
        }));
      cookie = mergeSetCookie(cookie, response.headers);
      let result = {};
      try { result = JSON.parse(response.body); } catch (e) { /* 非 JSON 按失败处理 */ }
      const data = result.data || result;
      if (!data || !data.vusession) {
        lastError = result.ret ?? result.errcode ?? (result.data && result.data.errcode) ?? "无返回码";
        continue;
      }
      for (const name of AUTH_FIELDS.session) if (cookieValue(name)) setCookieValue(name, data.vusession);
      const newRefreshToken = data.vurefresh || data.refresh_token;
      if (newRefreshToken) {
        for (const name of AUTH_FIELDS.refreshToken) if (cookieValue(name)) setCookieValue(name, newRefreshToken);
      }
      writeStorage(STORAGE_KEYS.cookie, cookie);
      writeStorage(STORAGE_KEYS.renewForm, form.name);
      log("登录态续期成功");
      return;
    } catch (e) {
      lastError = e.message;
    }
  }
  writeStorage(STORAGE_KEYS.cookie, cookie);
  log(`登录态续期失败（${lastError}），沿用原登录态`);
}

// ---------- 会员信息与任务列表 ----------
async function fetchVipInfo() {
  const result = await httpJson("post", URLS.vipInfo,
    { Cookie: cookie, "Content-Type": "application/json" },
    JSON.stringify({ geticon: 1, viptype: "svip|sports|nfl", platform: 5 }));
  if (!result.servicetype) return null; // 无会员信息字段视为 CK 失效
  return {
    isVip: result.vip === 1 || !!(result.svip_info && result.svip_info.vip === 1),
    isSportsVip: !!((result.sports && result.sports.vip && result.sports.vip.vip === 1) ||
      (result.sports && result.sports.svip && result.sports.svip.vip === 1)),
    level: result.level,
  };
}
async function fetchTaskList(businessId, channelId, referer) {
  const data = { business_id: businessId, platform: 5 };
  if (channelId) data.channel_id = channelId;
  const result = await httpJson("get", taskRpcUrl("ReadTaskList", data), { Cookie: cookie, Referer: referer });
  if (result.ret !== 0) throw new Error(result.msg || `任务列表 ret=${result.ret}`);
  return result;
}
function findTask(taskListResult, title) {
  const list = Array.isArray(taskListResult.task_list) ? taskListResult.task_list : [];
  return list.find((task) => task && task.task_maintitle === title) || null;
}
function taskIdOf(task) {
  return task && (task.task_id ?? task.taskId ?? task.id);
}
function taskJumpUrlOf(task) {
  if (!task) return "";
  for (const key of ["task_jump_url", "jump_url", "task_url", "url", "link", "jumpUrl"]) {
    const value = task[key];
    if (typeof value === "string" && /^https:\/\/[a-z0-9.-]*qq\.com\//i.test(value)) return value;
  }
  return "";
}
// 领取任务奖励，成功返回 V力值，失败（含空响应=未达条件）返回 null
async function claimTaskAward(taskId) {
  try {
    const result = await httpJson("get", taskRpcUrl("ProvideAward", { task_id: taskId }),
      { Cookie: cookie, Referer: URLS.gradePage });
    if (result.ret === 0 && result.check_in_score != null) return result.check_in_score;
  } catch (e) { /* 按未完成处理 */ }
  return null;
}

// ---------- V力值活跃任务 ----------
async function runVScoreTasks() {
  const lines = [];
  let state = "already";
  const report = (line, logLine) => { lines.push(line); log(logLine || line); };

  let taskList = null;
  try {
    taskList = await fetchTaskList("1", null, URLS.gradePage);
  } catch (e) {
    log(`任务列表获取失败，直接尝试签到：${e.message}`);
  }
  const limit = (taskList && taskList.limit_info) || {};
  const monthLimitReached = typeof limit.month_limit === "number" && limit.month_limit > 0 &&
    typeof limit.month_received_score === "number" && limit.month_received_score >= limit.month_limit;

  // 每日签到
  const signTask = taskList && findTask(taskList, "VIP会员每日签到");
  if (isEnabled(readStorage(STORAGE_KEYS.skipCheckIn))) {
    report("每日签到已按设置跳过");
  } else if (monthLimitReached) {
    report(`本月 V力值已满 ${limit.month_limit}，签到跳过`);
  } else if (signTask && signTask.task_status) {
    report("每日签到已完成");
  } else {
    const result = await httpJson("get", taskRpcUrl("CheckIn", {}), { Cookie: cookie, Referer: URLS.gradePage });
    if (result.ret === 0 && result.check_in_score != null) {
      report(`每日签到 +${result.check_in_score} V力值`);
      state = "success";
    } else if (result.ret === -2002) {
      report("每日签到已完成");
    } else {
      report(`每日签到失败${result.msg ? `：${result.msg}` : `（返回码 ${result.ret}）`}`);
      state = "fail";
    }
  }

  // 手机看视频：每次都尝试领取并汇报，不因签到已完成而跳过
  const watchTask = taskList && findTask(taskList, "手机看视频");
  if (watchTask && watchTask.task_status) {
    report("手机看视频已完成", "手机看视频：已完成");
  } else {
    const candidateIds = [...new Set([(watchTask && taskIdOf(watchTask)) || 1, 1])];
    let claimedScore = null;
    for (const taskId of candidateIds) {
      claimedScore = await claimTaskAward(taskId);
      if (claimedScore != null) break;
    }
    if (claimedScore != null) {
      report(`手机看视频 +${claimedScore} V力值`, `手机看视频：已领取 +${claimedScore} V力值`);
      if (state !== "fail") state = "success";
    } else {
      report("手机看视频未完成", "手机看视频：未完成（看满60分钟+5，120分钟+10）");
    }
  }

  // 其余活跃任务
  if (!taskList) {
    lines.push("其余活跃任务状态未知（任务列表获取失败）");
    return { state, text: lines.join("\n") };
  }
  // 福袋/爱玩未完成时真尝试：访问任务跳转页触发，再领取奖励
  const pendingTasks = AUTO_ATTEMPT_TASKS
    .map((title) => [title, findTask(taskList, title)])
    .filter(([, task]) => task && !task.task_status);
  const claimedScores = {};
  for (const [title, task] of pendingTasks) {
    const jumpUrl = taskJumpUrlOf(task);
    if (jumpUrl) {
      try { await httpRequest("get", jumpUrl, { Cookie: cookie, Referer: URLS.gradePage }); }
      catch (e) { /* 访问失败继续尝试领取 */ }
    }
    const taskId = taskIdOf(task);
    if (taskId != null) {
      const score = await claimTaskAward(taskId);
      if (score != null) claimedScores[title] = score;
    }
  }
  // 尝试后重查任务列表，确认是否真完成
  let latestList = taskList;
  if (pendingTasks.length) {
    try { latestList = await fetchTaskList("1", null, URLS.gradePage); }
    catch (e) { /* 重查失败沿用原列表 */ }
  }
  for (const title of AUTO_ATTEMPT_TASKS) {
    const task = findTask(latestList, title) || findTask(taskList, title);
    if (!task) continue;
    if (claimedScores[title] != null) {
      report(`${title} +${claimedScores[title]} V力值`, `${title}：已自动完成 +${claimedScores[title]} V力值`);
      if (state !== "fail") state = "success";
    } else if (task.task_status) {
      report(`${title}已完成`, `${title}：已完成`);
    } else {
      report(`${title}未完成`, `${title}：自动尝试后仍未完成，需在 App 里操作`);
    }
  }
  const shopTask = findTask(latestList, SHOP_TASK);
  if (shopTask) {
    if (shopTask.task_status) report(`${SHOP_TASK}已完成`, `${SHOP_TASK}：已完成`);
    else report(`${SHOP_TASK}未完成（月限1次）`, `${SHOP_TASK}：未完成（月限1次，要花积分，不自动兑换）`);
  }
  return { state, text: lines.join("\n") };
}

// ---------- 体育会员 ----------
async function runSportsCheckIn() {
  if (readStorage(STORAGE_KEYS.sportsSignDate) === todayString()) {
    return { state: "already", text: "体育今日已签到" };
  }
  try {
    const taskList = await fetchTaskList(3, 4, URLS.sportsPage);
    const task = findTask(taskList, "每日签到");
    if (task && task.task_status) {
      writeStorage(STORAGE_KEYS.sportsSignDate, todayString());
      return { state: "already", text: "体育今日已签到" };
    }
  } catch (e) {
    log(`体育任务列表获取失败，直接尝试签到：${e.message}`);
  }
  const result = await httpJson("get", taskRpcUrl("CheckIn", { task_id: 8006 }),
    { Cookie: cookie, Referer: URLS.sportsPage });
  if (result.ret === 0 && result.check_in_score != null) {
    writeStorage(STORAGE_KEYS.sportsSignDate, todayString());
    return { state: "success", text: `体育签到 +${result.check_in_score} 热爱值` };
  }
  if (result.ret === -2002) {
    writeStorage(STORAGE_KEYS.sportsSignDate, todayString());
    return { state: "already", text: "体育今日已签到" };
  }
  return { state: "fail", text: `体育签到失败${result.msg ? `：${result.msg}` : `（ret=${result.ret}）`}` };
}
async function claimSportsTicket(monthly) {
  const query = monthly
    ? "otype=xjson&act_id=118561&module_id=165163&type=100160&option=100"
    : "otype=xjson&act_id=118561&module_id=158089&type=90&option=5";
  const name = monthly ? "每月球票" : "每日球票";
  const result = await httpJson("get", `${URLS.ticket}?${query}`, {
    Cookie: cookie,
    Origin: "https://film.video.qq.com",
    Referer: "https://film.video.qq.com/x/sports-vip-channel/?from=tab",
  });
  if (result.ret === 0) return { state: "success", text: `${name}已领取` };
  if (result.ret === -2021 || result.ret === -903) return { state: "already", text: `${name}已领过` };
  return { state: "fail", text: `${name}领取失败${result.msg ? `：${result.msg}` : `（ret=${result.ret}）`}` };
}

// ---------- 主流程 ----------
function statusEmoji(line) {
  if (/失败/.test(line)) return "❌";
  if (/未完成/.test(line)) return "⏳";
  if (/未知|异常/.test(line)) return "⚠️";
  if (/跳过|已满/.test(line)) return "➖";
  return "✅";
}
async function main() {
  log(`版本 ${VERSION}，开始执行 V力值任务`);
  if (!cookie) {
    notify("腾讯视频V力值任务失败", "未抓取 CK，请开启抓取模块后打开 App 会员中心");
    return;
  }
  await refreshSession();
  let vipInfo;
  try {
    vipInfo = await fetchVipInfo();
  } catch (e) {
    notify("腾讯视频V力值任务失败", `网络或接口异常：${e.message}`);
    return;
  }
  if (!vipInfo) {
    notify("腾讯视频V力值 CK 已失效", "请开启抓取模块重新抓取，抓完关闭");
    return;
  }
  if (!vipInfo.isVip && !vipInfo.isSportsVip) {
    notify("腾讯视频V力值任务跳过", "当前账号不是视频或体育会员");
    return;
  }
  const results = [];
  const runStep = async (step, failLabel) => {
    try { results.push(await step()); }
    catch (e) { results.push({ state: "fail", text: `${failLabel}：${e.message}` }); }
  };
  if (vipInfo.isVip) await runStep(runVScoreTasks, "V力值任务失败");
  if (vipInfo.isSportsVip) {
    await runStep(runSportsCheckIn, "体育签到失败");
    await runStep(() => claimSportsTicket(false), "每日球票失败");
    const monthTicketDay = parseInt(readStorage(STORAGE_KEYS.monthTicketDay), 10) || 1;
    if (new Date().getDate() === monthTicketDay) {
      await runStep(() => claimSportsTicket(true), "每月球票失败");
    }
  }
  const hasFailure = results.some((result) => result.state === "fail");
  const levelLine = vipInfo.isVip && vipInfo.level != null
    ? `🏅 您当前的会员等级为 V${vipInfo.level}\n` : "";
  const body = results
    .flatMap((result) => result.text.split("\n"))
    .map((line) => `${statusEmoji(line)} ${line}`)
    .join("\n");
  notify(hasFailure ? "腾讯视频V力值任务失败" : "腾讯视频V力值任务", levelLine + body);
}

// ---------- 入口 ----------
if (typeof $request !== "undefined" && $request && $request.url) {
  try { captureCookie(); } catch (e) { log(`抓 CK 异常：${e.message}`); }
  $done({});
} else {
  main()
    .catch((e) => notify("腾讯视频V力值任务失败", e.message))
    .finally(() => $done({}));
}
