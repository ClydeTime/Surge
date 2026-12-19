/*
喜马拉雅签到（自动获取 CK）— Surge 版
来源: yml2213、chavyleung 的喜马拉雅签到；青龙版参考 lzwme/ql-scripts
参考: https://github.com/lzwme/ql-scripts/blob/main/ql_xmlySign.ts
适配: MartinsKing，2026-12-20

用法: 装 ximalaya-AutoSign 模块（或签到合集 + GetCookie），后台退出后
重开喜马拉雅抓 CK，每天 08:35 自动签到并做积分任务。CK 失效会通知，
临时开启 GetCookie 重开 App 重抓即可。
*/

// 存储 key 与旧版一致，已抓 CK 直接可用
const HEADERS_KEY = "xmly_headers";
const WATCH_KEY = "xmly_watch";    // 看广告进度 {num, time}
const SPEC_KEY = "xmly_spec";      // 特殊任务进度 {num, time, tried, ids}
const SIGN_KEY = "xmly_last_sign"; // 最近签到日期 yyyy-MM-dd

const SIGN_URL = "https://hybrid.ximalaya.com/web-activity/signIn/v2/signIn?v=new";
const TASK_BASE = "https://m.ximalaya.com/web-activity/task/v2";
const POINT_URL = "https://m.ximalaya.com/web-hybrid-server/api/point/info?aid=87";
const MOBILE_BASE = "https://mobile.ximalaya.com";
const TRACK_ID = 423641159;         // 收藏、点赞用的声音
const COMMENT_TRACK_ID = 424771991; // 评论用的声音
const FEED_ID = 217014623;          // 动态点赞用的动态
const FOLLOW_UID = 2342717;         // 关注任务用的用户
const COMMENT_TEXTS = ["讲得真好，听完很有收获", "声音很好听，继续加油", "内容很扎实，值得一听", "每天都来听，感谢分享", "讲得很生动，推荐给大家", "听完意犹未尽，期待更新", "制作很用心，好评", "这期讲得特别清楚"];

// 任务动作表：旧硬编码 ID + 标题关键词双匹配，服务端列表里有哪个做哪个
const ACTIONS = [
  { id: 96,  key: "share",   match: /分享/,       label: "分享" },
  { id: 168, key: "collect", match: /收藏/,       label: "收藏声音" },
  { id: 169, key: "feed",    match: /动态.*赞|赞.*动态/, label: "动态点赞" },
  { id: 170, key: "track",   match: /声音.*赞|赞.*声音|点赞/, label: "声音点赞" },
  { id: 171, key: "follow",  match: /关注/,       label: "关注用户" },
  { id: 336, key: "comment", match: /评论/,       label: "声音评论" },
];
const WATCH_ID = 252; // 看广告任务旧 ID，列表里按 ID 或标题找

// ---------- 基础工具 ----------

function log(text) { console.log("[喜马拉雅] " + text); }
function notify(title, body) { $notification.post(title, "", body || ""); }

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

// 旧版进度 {num, time}；跨天清零。ids 记录当日已做过动作的任务，防重复点赞/评论
function loadProgress(key) {
  const p = loadJson(key);
  const sameDay = typeof p.time === "string" && p.time.slice(0, 10) === today();
  return {
    num: sameDay ? (Number(p.num) || 0) : 0,
    time: sameDay ? p.time : "",
    tried: sameDay && p.tried === today() ? p.tried : "",
    ids: sameDay && Array.isArray(p.ids) ? p.ids : [],
  };
}
function saveProgress(key, p) {
  const out = { num: p.num, time: nowText() };
  if (p.tried) out.tried = p.tried;
  if (p.ids && p.ids.length) out.ids = p.ids;
  saveJson(key, out);
}

function headerOf(headers, name) {
  for (const k of Object.keys(headers || {})) {
    if (k.toLowerCase() === name && headers[k]) return String(headers[k]);
  }
  return "";
}

// ---------- 请求 ----------

let cookie = "";
let userAgent = "";

function request(method, url, body, contentType) {
  return new Promise((resolve) => {
    const headers = { Cookie: cookie };
    if (userAgent) headers["User-Agent"] = userAgent;
    if (contentType) headers["Content-Type"] = contentType;
    const opts = { url, headers, timeout: 10 };
    if (body !== undefined) opts.body = body;
    $httpClient[method](opts, (err, resp, data) => {
      if (err) return resolve({ networkError: String((err && err.message) || err) });
      let json = null;
      try { json = JSON.parse(data || ""); } catch (e) { /* 非 JSON 按失败处理 */ }
      resolve({ status: resp ? (resp.status || resp.statusCode) : 0, json });
    });
  });
}
const postJson = (url, obj) => request("post", url, JSON.stringify(obj), "application/json");
const postForm = (url, body) => request("post", url, body, "application/x-www-form-urlencoded");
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
async function signIn() {
  let r = await postJson(SIGN_URL, { aid: 87 });
  if (r.networkError) {
    await new Promise((res) => setTimeout(res, 2000));
    r = await postJson(SIGN_URL, { aid: 87 });
  }
  if (r.networkError) { log("签到网络失败: " + r.networkError); return { state: "failed", reason: "网络失败" }; }
  if (isLoginExpired(r)) return { state: "expired" };
  const j = r.json;
  if (j && j.ret === 0) {
    const msg = msgOf(r);
    log("签到成功: " + (msg || "ok"));
    return { state: "ok", rewardFailed: /失败|未到账|异常/.test(msg) };
  }
  if (/已签到|已经签到|重复签到|今日已/.test(msgOf(r))) { log("今日已签到"); return { state: "already" }; }
  log("签到失败 ret=" + (j && j.ret) + " " + msgOf(r));
  return { state: "failed", reason: msgOf(r) || ("ret " + (j && j.ret)) };
}

async function pointInfo() {
  const r = await getReq(POINT_URL);
  if (r.json && r.json.ret === 0 && r.json.data && r.json.data.point !== undefined) return r.json.data.point;
  return null;
}

// ---------- 任务列表（动态） ----------

// taskRecords 返回当日任务列表；结构未公开，防御式解析：递归找带 taskId/id 的对象数组
function extractTasks(json) {
  const found = [];
  const seen = new Set();
  (function walk(node, depth) {
    if (!node || typeof node !== "object" || depth > 6) return;
    if (Array.isArray(node)) { node.forEach((n) => walk(n, depth + 1)); return; }
    const id = Number(node.taskId !== undefined ? node.taskId : node.id);
    if (id > 0 && !seen.has(id) &&
        (node.title !== undefined || node.name !== undefined || node.taskName !== undefined ||
         node.status !== undefined || node.state !== undefined)) {
      seen.add(id);
      found.push({
        id,
        title: String(node.title || node.name || node.taskName || ""),
        status: node.status !== undefined ? node.status : node.state,
        progress: Number(node.progress !== undefined ? node.progress : node.currentProgress) || 0,
        target: Number(node.target !== undefined ? node.target : (node.totalProgress || node.maxProgress)) || 0,
      });
    }
    Object.keys(node).forEach((k) => walk(node[k], depth + 1));
  })(json && json.data, 0);
  return found;
}

// 返回任务数组；null 表示没拿到列表（网络/登录/结构异常），调用方走旧硬编码兜底
async function fetchTasks() {
  const r = await postJson(TASK_BASE + "/taskRecords?tag=pc", { aid: 112 });
  if (r.networkError) { log("拉任务列表网络失败: " + r.networkError); return null; }
  if (isLoginExpired(r)) { log("拉任务列表: CK 已失效"); return null; }
  if (!r.json || r.json.ret !== 0) {
    log("拉任务列表失败 ret=" + (r.json && r.json.ret) + " " + msgOf(r));
    return null;
  }
  const tasks = extractTasks(r.json);
  log("任务列表 " + tasks.length + " 个: " +
    (tasks.map((t) => t.id + (t.title ? "(" + t.title + ")" : "") + " status=" + t.status).join(", ") || "空"));
  return tasks;
}

// 列表里找某个动作对应的任务：先按旧 ID，再按标题关键词
function findTask(tasks, action) {
  return tasks.find((t) => t.id === action.id) ||
    tasks.find((t) => t.title && action.match.test(t.title)) || null;
}

// ---------- 看广告任务 ----------

// 返回 {done, total, present}；present=false 表示服务端已无此任务
async function watchAds(progress, tasks) {
  let taskId = WATCH_ID;
  let total = 6;
  if (tasks) {
    const t = tasks.find((x) => x.id === WATCH_ID) ||
      tasks.find((x) => /广告|视频/.test(x.title));
    if (!t) { log("任务列表无看广告任务，跳过"); return { done: 0, total: 0, present: false }; }
    taskId = t.id;
    if (t.target > 0) total = t.target;
    if (t.progress > progress.num) progress.num = Math.min(t.progress, total);
  }
  for (let i = progress.num; i < total; i++) {
    const tokenRes = await postJson(TASK_BASE + "/genTaskToken", { aid: 112, taskId });
    const token = tokenRes.json && tokenRes.json.ret === 0 && tokenRes.json.data && tokenRes.json.data.token;
    if (!token) {
      log("看广告取 token 失败 ret=" + (tokenRes.json && tokenRes.json.ret) + " " + msgOf(tokenRes));
      break;
    }
    const r = await postJson(TASK_BASE + "/incrTaskProgress", { aid: 112, taskId, token, progress: 1 });
    const status = r.json && r.json.ret === 0 && r.json.data ? r.json.data.status : null;
    if (status === 0) {
      progress.num += 1;
      saveProgress(WATCH_KEY, progress);
    } else if (status === -1) { // 服务端判定今日已全部完成
      progress.num = total;
      saveProgress(WATCH_KEY, progress);
      break;
    } else {
      log("看广告交还失败 status=" + status + " ret=" + (r.json && r.json.ret) + " " + msgOf(r));
      break;
    }
  }
  return { done: Math.min(progress.num, total), total, present: true };
}

// ---------- 特殊任务动作 ----------

async function okRet(promise, label) {
  const r = await promise;
  const ok = !!(r.json && r.json.ret === 0);
  log(label + (ok ? "成功" : "失败 ret=" + (r.json && r.json.ret) + " " + msgOf(r) + (r.networkError ? " " + r.networkError : "")));
  return ok;
}

const DO_ACTION = {
  share: async () => {
    await okRet(getReq(MOBILE_BASE + "/thirdparty-share/share/content?srcId=422711158&srcType=7&subType=1098&tpName=weixin"), "分享");
  },
  collect: async () => {
    await okRet(postJson(MOBILE_BASE + "/general-relation-service/track/collect/add/1667873518984", { relatedId: TRACK_ID, businessType: 100 }), "收藏声音");
    await okRet(postJson(MOBILE_BASE + "/general-relation-service/track/collect/delete/1667873518984", { relatedId: TRACK_ID, businessType: 100 }), "取消收藏");
  },
  feed: async () => {
    await okRet(postJson(MOBILE_BASE + "/chaos/v2/feed/praise/create", { feedId: FEED_ID }), "动态点赞");
    await okRet(postJson(MOBILE_BASE + "/chaos/v2/feed/praise/delete", { feedId: FEED_ID }), "取消动态点赞");
  },
  track: async () => {
    await okRet(postForm(MOBILE_BASE + "/favourite-business/favorite/track", "favorite=1&trackId=" + TRACK_ID), "声音点赞");
    await okRet(postForm(MOBILE_BASE + "/favourite-business/favorite/track", "favorite=0&trackId=" + TRACK_ID), "取消声音点赞");
  },
  follow: async () => {
    await okRet(postForm(MOBILE_BASE + "/mobile/follow", "bizType=11&isFollow=1&toUid=" + FOLLOW_UID), "关注用户");
    await okRet(postForm(MOBILE_BASE + "/mobile/follow", "bizType=13&isFollow=0&toUid=" + FOLLOW_UID), "取消关注");
  },
  comment: async () => {
    const uidRes = await getReq("https://passport.ximalaya.com/user-http-app/v1/nickname/info");
    const uid = uidRes.json && uidRes.json.data && uidRes.json.data.uid;
    if (!uid) { log("获取 uid 失败，跳过评论任务"); return; }
    const text = COMMENT_TEXTS[new Date().getDate() % COMMENT_TEXTS.length];
    const create = await postForm(
      MOBILE_BASE + "/comment-mobile/v1/create",
      "content=" + encodeURIComponent(text) + "&source=0&synchaos=1&timeStampType=1&trackId=" + COMMENT_TRACK_ID + "&uid=" + uid
    );
    const commentId = create.json && create.json.ret === 0 ? create.json.id : 0;
    if (commentId) {
      await okRet(postForm(MOBILE_BASE + "/comment-mobile/delete", "commentId=" + commentId + "&trackId=" + COMMENT_TRACK_ID), "删除评论");
    } else {
      log("评论失败 ret=" + (create.json && create.json.ret) + " " + msgOf(create));
    }
  },
};

// 交还一个任务：status 0 交还成功 / 1 今日已交还 / -1 未完成 / -2 任务不存在或已下线（真机实测）
async function drawAward(taskId, label) {
  const r = await postJson(TASK_BASE + "/drawTaskAward", { aid: 112, taskId });
  const status = r.json && r.json.ret === 0 && r.json.data ? r.json.data.status : null;
  if (status === 0 || status === 1) return true;
  const why = status === -1 ? "未完成" : status === -2 ? "任务不存在/已下线" : "未知状态";
  log("交还任务 " + taskId + (label ? "(" + label + ")" : "") + " 失败 status=" + status +
    " " + why + " ret=" + (r.json && r.json.ret) + " " + msgOf(r));
  return false;
}

// 返回 {done, total, present}
async function specTasks(progress, tasks) {
  // 决定今天要交还的任务：有列表按列表（服务端没有的不硬交），没列表用旧硬编码兜底
  let plan; // [{taskId, action}]
  if (tasks) {
    plan = [];
    for (const action of ACTIONS) {
      const t = findTask(tasks, action);
      if (t) plan.push({ taskId: t.id, action });
      else log("任务列表无「" + action.label + "」，跳过");
    }
    if (!plan.length) return { done: 0, total: 0, present: false };
  } else {
    plan = ACTIONS.map((action) => ({ taskId: action.id, action }));
  }

  // 动作当日只做一遍（按任务 ID 记录），重跑只重复交还
  for (const item of plan) {
    if (progress.ids.includes(item.taskId)) continue;
    await DO_ACTION[item.action.key]();
    progress.ids.push(item.taskId);
    progress.tried = today();
    saveProgress(SPEC_KEY, progress);
  }
  await fetchTasks(); // 刷新任务记录，让服务端登记刚做的动作

  let done = 0;
  for (const item of plan) {
    if (await drawAward(item.taskId, item.action.label)) done += 1;
  }
  progress.num = done;
  saveProgress(SPEC_KEY, progress);
  return { done, total: plan.length, present: true };
}

// ---------- 主流程 ----------

async function main() {
  const headers = loadJson(HEADERS_KEY);
  cookie = headerOf(headers, "cookie");
  userAgent = headerOf(headers, "user-agent");
  if (!cookie) {
    notify("喜马拉雅签到失败", "未抓到 CK，开启 GetCookie 后重开 App");
    return;
  }

  const watch = loadProgress(WATCH_KEY);
  const spec = loadProgress(SPEC_KEY);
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

  const tasks = await fetchTasks();
  const watchResult = await watchAds(watch, tasks);
  const specResult = await specTasks(spec, tasks);
  const point = await pointInfo();

  const watchDone = !watchResult.present || watchResult.done >= watchResult.total;
  const specDone = !specResult.present || specResult.done >= specResult.total;
  if (alreadySignedToday && watchDone && specDone) {
    log("今日已全部完成，跳过通知");
    return;
  }
  const parts = [];
  if (point !== null) parts.push("积分 " + point);
  if (rewardFailed) parts.push("奖励下发失败");
  if (watchResult.present) parts.push("视频任务 " + watchResult.done + "/" + watchResult.total);
  if (specResult.present) parts.push("特殊任务 " + specResult.done + "/" + specResult.total);
  if (!watchResult.present && !specResult.present) parts.push("积分任务已下线");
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
