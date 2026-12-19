/*
喜马拉雅签到（自动获取 CK）— Surge 版
来源: yml2213、chavyleung 的喜马拉雅签到；青龙版参考 lzwme/ql-scripts
参考: https://github.com/lzwme/ql-scripts/blob/main/ql_xmlySign.ts
适配: MartinsKing
版本: v1.0.2（2026-12-20）

用法: 装 ximalaya-AutoSign 模块（或签到合集 + GetCookie），后台退出后
重开喜马拉雅抓 CK，每天 08:35 自动签到并做看视频/看广告任务。CK 失效
会通知，临时开启 GetCookie 重开 App 重抓即可。
*/

// 存储 key 与旧版一致，已抓 CK 直接可用
const HEADERS_KEY = "xmly_headers";
const WATCH_KEY = "xmly_watch";    // 看视频/广告当日进度 {num, time}
const SPEC_KEY = "xmly_spec";      // 旧特殊任务进度，已下线，启动时清理
const SIGN_KEY = "xmly_last_sign"; // 最近签到日期 yyyy-MM-dd

const SIGN_URL = "https://hybrid.ximalaya.com/web-activity/signIn/v2/signIn?v=new";
const POINT_URL = "https://m.ximalaya.com/web-hybrid-server/api/point/info?aid=87";
const BUNDLE_VERSION = "0.0.1284"; // 积分中心前端版本，任务列表接口参数
const LIST_QUERY = "?tag=pc&rn-credit-bundle-version=" + BUNDLE_VERSION;
// 两个任务活动：112 积分中心（看视频）、183 每日抢现金（看广告+每日挑战）
const ACTIVITIES = [
  { aid: 112, base: "https://m.ximalaya.com/web-activity/task/v2", listPath: "/taskRecords" },
  { aid: 183, base: "https://m.ximalaya.com/x-web-activity/task/v2", listPath: "/taskRecords/v2" },
];

// ---------- 基础工具 ----------

function log(text) { console.log("[喜马拉雅] " + text); }
function notify(title, body) { $notification.post(title, "", body || ""); }
function sleep(ms) { return new Promise((res) => setTimeout(res, ms)); }

function today() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}
function nowText() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return today() + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
}

function loadJson(key) {
  try {
    const obj = JSON.parse($persistentStore.read(key) || "{}");
    return obj && typeof obj === "object" ? obj : {};
  } catch (e) { return {}; }
}
function saveJson(key, obj) { $persistentStore.write(JSON.stringify(obj), key); }

function headerOf(headers, name) {
  for (const k of Object.keys(headers || {})) {
    if (k.toLowerCase() === name && headers[k]) return String(headers[k]);
  }
  return "";
}

// ---------- 请求 ----------

let cookie = "";
let userAgent = "";
let capturedHeaders = {};

// 复用抓 CK 时保存的整包请求头（App WebView 的特征头），只剔除逐跳/长度类
function baseHeaders() {
  const skip = { host: 1, "content-length": 1, connection: 1, "accept-encoding": 1, "content-type": 1 };
  const headers = {};
  for (const k of Object.keys(capturedHeaders || {})) {
    if (!skip[k.toLowerCase()] && capturedHeaders[k]) headers[k] = String(capturedHeaders[k]);
  }
  headers.Cookie = cookie;
  if (userAgent) headers["User-Agent"] = userAgent;
  if (!headerOf(headers, "accept")) headers.Accept = "application/json, text/plain, */*";
  if (!headerOf(headers, "referer")) headers.Referer = "https://m.ximalaya.com/";
  return headers;
}

function request(method, url, body) {
  return new Promise((resolve) => {
    const headers = baseHeaders();
    const opts = { url, headers, timeout: 10 };
    if (body !== undefined) {
      opts.body = JSON.stringify(body);
      headers["Content-Type"] = "application/json";
    }
    $httpClient[method](opts, (err, resp, data) => {
      if (err) return resolve({ networkError: String((err && err.message) || err) });
      let json = null;
      try { json = JSON.parse(data || ""); } catch (e) { /* 非 JSON 按失败处理 */ }
      resolve({ status: resp ? (resp.status || resp.statusCode) : 0, json,
        raw: json ? "" : String(data || "").slice(0, 120) });
    });
  });
}
const postJson = (url, obj) => request("post", url, obj);
const getReq = (url) => request("get", url);

// ret 50 / HTTP 401 / needLogin 为登录失效（无凭证实测 {"ret":50,"msg":"请登录"}）
function isLoginExpired(r) {
  if (!r || r.networkError) return false;
  if (r.status === 401) return true;
  const j = r.json;
  return !!j && (j.ret === 50 || j.ret === 303 || j.needLogin === true);
}
function msgOf(r) {
  const j = (r && r.json) || {};
  return j.msg || (j.data && j.data.msg) || "";
}

// ---------- 抓 CK ----------

function captureCookie() {
  const headers = ($request && $request.headers) || {};
  const newCookie = headerOf(headers, "cookie");
  if (!newCookie) { log("请求无 Cookie，未保存"); return; }
  const oldCookie = headerOf(loadJson(HEADERS_KEY), "cookie");
  saveJson(HEADERS_KEY, headers);
  if (newCookie !== oldCookie) {
    $persistentStore.write("", WATCH_KEY);
    $persistentStore.write("", SPEC_KEY);
    notify("喜马拉雅 CK 已更新", "可关闭 GetCookie，等待每日签到");
  } else {
    log("CK 未变化");
  }
}

// ---------- 签到与积分 ----------

// 返回 ok / already / expired / failed；rewardFailed 表示签到成功但奖励未下发
async function signInOnce() {
  const r = await postJson(SIGN_URL, { aid: 87 });
  if (r.networkError) return { state: "failed", reason: "网络失败", network: true };
  if (isLoginExpired(r)) return { state: "expired" };
  const j = r.json;
  if (j && j.ret === 0) {
    const msg = msgOf(r);
    log("签到成功: " + (msg || "ok"));
    return { state: "ok", rewardFailed: /失败|未到账|异常/.test(msg), msg };
  }
  if (/已签到|已经签到|重复签到|今日已/.test(msgOf(r))) { log("今日已签到"); return { state: "already" }; }
  log("签到失败 ret=" + (j && j.ret) + " " + msgOf(r));
  return { state: "failed", reason: msgOf(r) || ("ret " + (j && j.ret)) };
}

async function signIn() {
  let r = await signInOnce();
  if (r.network) { await sleep(2000); r = await signInOnce(); }
  // 奖励下发失败时隔几秒重试一次签到（签到本身幂等），仍失败如实报
  if (r.state === "ok" && r.rewardFailed) {
    await sleep(3000);
    const again = await signInOnce();
    if (again.state === "already" || (again.state === "ok" && !again.rewardFailed)) r.rewardFailed = false;
    else log("奖励下发重试仍失败: " + (again.msg || again.reason || again.state));
  }
  return r;
}

async function pointInfo() {
  const r = await getReq(POINT_URL);
  if (r.json && r.json.ret === 0 && r.json.data && r.json.data.point !== undefined) return r.json.data.point;
  return null;
}

// ---------- 任务列表 ----------

// 真实结构（2026-12-20 真机抓包）：data.taskItems[] + data.summaryTask，
// status 0=去完成 1=领取 2=已完成，progress=已完成次数，condition=目标次数
function normalizeTask(raw, act) {
  return {
    id: Number(raw.id),
    aid: act.aid,
    base: act.base,
    title: String(raw.title || ""),
    taskType: Number(raw.taskType) || 0,
    status: Number(raw.status) || 0,
    progress: Number(raw.progress) || 0,
    condition: Number(raw.condition) || 0,
  };
}

// 返回 {tasks, summary}；null 表示没拿到（网络/登录/结构异常）
async function fetchActivity(act) {
  let r = await getReq(act.base + act.listPath + LIST_QUERY);
  if (r.status === 405) r = await postJson(act.base + act.listPath + LIST_QUERY, { aid: act.aid });
  if (r.networkError) { log("拉任务列表(aid=" + act.aid + ")网络失败: " + r.networkError); return null; }
  if (isLoginExpired(r)) { log("拉任务列表(aid=" + act.aid + "): CK 已失效"); return null; }
  const data = r.json && r.json.ret === 0 ? r.json.data : null;
  if (!data || !Array.isArray(data.taskItems)) {
    log("拉任务列表(aid=" + act.aid + ")失败 HTTP=" + r.status + " ret=" + (r.json && r.json.ret) +
      " " + (msgOf(r) || r.raw || ""));
    return null;
  }
  const tasks = data.taskItems.map((t) => normalizeTask(t, act));
  const summary = data.summaryTask ? normalizeTask(data.summaryTask, act) : null;
  log("任务列表(aid=" + act.aid + ") " + tasks.length + " 个: " +
    tasks.map((t) => t.id + "(" + t.title + " type=" + t.taskType + " " + t.progress + "/" + t.condition + " status=" + t.status + ")").join(", "));
  return { tasks, summary };
}

// ---------- 看视频/看广告任务（taskType=109） ----------

// 领取奖励：status 0 领取成功 / 1 已领取 / -1 未完成 / -2 任务不存在
async function drawAward(task) {
  const r = await postJson(task.base + "/drawTaskAward" + LIST_QUERY, { aid: task.aid, taskId: task.id });
  const status = r.json && r.json.ret === 0 && r.json.data ? r.json.data.status : null;
  if (status === 0 || status === 1) { log("领取任务 " + task.id + "(" + task.title + ") 成功"); return true; }
  log("领取任务 " + task.id + "(" + task.title + ") 失败 status=" + status +
    " ret=" + (r.json && r.json.ret) + " " + msgOf(r));
  return false;
}

// 按服务端 progress 差额补次数：genTaskToken 取 token 后 incrTaskProgress 交还一次
async function doVideoTask(task) {
  if (task.status === 2) return task.condition;
  if (task.status === 1) { await drawAward(task); return task.condition; }
  let done = Math.min(task.progress, task.condition);
  while (done < task.condition) {
    const tokenRes = await postJson(task.base + "/genTaskToken" + LIST_QUERY, { aid: task.aid, taskId: task.id });
    const token = tokenRes.json && tokenRes.json.ret === 0 && tokenRes.json.data && tokenRes.json.data.token;
    if (!token) {
      log("任务 " + task.id + "(" + task.title + ") 取 token 失败 ret=" +
        (tokenRes.json && tokenRes.json.ret) + " " + msgOf(tokenRes));
      break;
    }
    const r = await postJson(task.base + "/incrTaskProgress" + LIST_QUERY,
      { aid: task.aid, taskId: task.id, token, progress: 1 });
    const status = r.json && r.json.ret === 0 && r.json.data ? r.json.data.status : null;
    if (status === 0) {
      done += 1;
    } else if (status === -1) { // 服务端判定今日已全部完成
      done = task.condition;
      break;
    } else {
      log("任务 " + task.id + "(" + task.title + ") 交还失败 status=" + status +
        " ret=" + (r.json && r.json.ret) + " " + msgOf(r));
      break;
    }
  }
  if (done >= task.condition) await drawAward(task);
  return done;
}

// 只做 taskType=109；导流(12/102)、每日收听(4)等不做不算分母
async function videoTasks(activities) {
  const result = { present: false, listOk: false, groups: [] };
  for (const act of ACTIVITIES) {
    const data = activities[act.aid];
    if (!data) continue;
    result.listOk = true;
    const tasks = data.tasks.filter((t) => t.taskType === 109 && t.condition > 0);
    if (!tasks.length) continue;
    result.present = true;
    let done = 0, total = 0;
    for (const task of tasks) {
      total += task.condition;
      done += await doVideoTask(task);
    }
    result.groups.push({ aid: act.aid, done, total });
  }
  return result;
}

// 每日挑战（aid=183 summaryTask）：做完广告任务后刷新，status=1 时领取
async function dailyChallenge(before) {
  if (!before) return null;
  const act = ACTIVITIES.find((a) => a.aid === 183);
  const fresh = await fetchActivity(act);
  const summary = (fresh && fresh.summary) || before;
  if (summary.status === 1) await drawAward(summary);
  return summary;
}

// ---------- 主流程 ----------

async function main() {
  log("版本 v1.0.2");
  const headers = loadJson(HEADERS_KEY);
  capturedHeaders = headers;
  cookie = headerOf(headers, "cookie");
  userAgent = headerOf(headers, "user-agent");
  if (!cookie) {
    notify("喜马拉雅签到失败", "未抓到 CK，开启 GetCookie 后重开 App");
    return;
  }
  if ($persistentStore.read(SPEC_KEY)) $persistentStore.write("", SPEC_KEY); // 清旧特殊任务残留

  const alreadySignedToday = $persistentStore.read(SIGN_KEY) === today();
  let signState = "already";
  let rewardFailed = false;
  if (!alreadySignedToday) {
    const sign = await signIn();
    signState = sign.state;
    rewardFailed = !!sign.rewardFailed;
    if (signState === "expired") {
      notify("喜马拉雅 CK 已失效", "开启 GetCookie 后重开 App 重抓");
      return;
    }
    if (signState === "failed") {
      notify("喜马拉雅签到失败", sign.reason || "稍后重试");
      return;
    }
    $persistentStore.write(today(), SIGN_KEY);
  }

  const activities = {};
  for (const act of ACTIVITIES) activities[act.aid] = await fetchActivity(act);
  const video = await videoTasks(activities);
  const challenge = await dailyChallenge(activities[183] && activities[183].summary);
  const point = await pointInfo();

  const doneNum = video.groups.reduce((s, g) => s + g.done, 0);
  saveJson(WATCH_KEY, { num: doneNum, time: nowText() });

  const videoDone = video.groups.every((g) => g.done >= g.total);
  const challengeDone = !challenge || challenge.status === 2 || challenge.progress >= challenge.condition;
  if (alreadySignedToday && videoDone && challengeDone && video.listOk) {
    log("今日已全部完成，跳过通知");
    return;
  }
  const parts = [];
  if (point !== null) parts.push("积分 " + point);
  if (rewardFailed) parts.push("奖励下发失败");
  for (const g of video.groups) {
    parts.push((g.aid === 112 ? "看视频 " : "看广告 ") + g.done + "/" + g.total);
  }
  if (challenge) parts.push("每日挑战 " + Math.min(challenge.progress, challenge.condition) + "/" + challenge.condition);
  if (!video.listOk) parts.push("任务列表拉取失败");
  else if (!video.present) parts.push("无看视频/广告任务");
  notify(signState === "ok" ? "喜马拉雅签到成功" : "喜马拉雅今日已签到", parts.join(" · "));
}

(async () => {
  try {
    if (typeof $request !== "undefined" && $request) captureCookie();
    else await main();
  } catch (e) {
    log("异常: " + ((e && e.stack) || e));
    if (typeof $request === "undefined") notify("喜马拉雅签到失败", "脚本异常，查看日志");
  } finally {
    $done({});
  }
})();
