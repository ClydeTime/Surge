/*
喜马拉雅签到（自动获取 CK）— Surge 版
来源: yml2213、chavyleung 的喜马拉雅签到；青龙版参考 lzwme/ql-scripts
参考: https://github.com/lzwme/ql-scripts/blob/main/ql_xmlySign.ts
适配: MartinsKing，2026-12-19

用法: 装 ximalaya-AutoSign 模块（或签到合集 + GetCookie），后台退出后
重开喜马拉雅抓 CK，每天 08:35 自动签到并做积分任务。CK 失效会通知，
临时开启 GetCookie 重开 App 重抓即可。
*/

// 存储 key 与旧版一致，已抓 CK 直接可用；xmly_last_sign 为新增当日防重记录
const HEADERS_KEY = "xmly_headers";
const WATCH_KEY = "xmly_watch";   // 看广告进度 {num, time}
const SPEC_KEY = "xmly_spec";     // 特殊任务进度 {num, time, tried}
const SIGN_KEY = "xmly_last_sign"; // 最近签到日期 yyyy-MM-dd

const SIGN_URL = "https://hybrid.ximalaya.com/web-activity/signIn/v2/signIn?v=new";
const TASK_BASE = "https://m.ximalaya.com/web-activity/task/v2";
const POINT_URL = "https://m.ximalaya.com/web-hybrid-server/api/point/info?aid=87";
const MOBILE_BASE = "https://mobile.ximalaya.com";
const WATCH_TASK_ID = 252;                 // 看广告任务
const SPEC_TASK_IDS = [96, 168, 169, 170, 171, 336]; // 分享/收藏/动态赞/声音赞/关注/评论
const TRACK_ID = 423641159;                // 收藏、点赞用的声音
const COMMENT_TRACK_ID = 424771991;        // 评论用的声音
const FEED_ID = 217014623;                 // 动态点赞用的动态
const FOLLOW_UID = 2342717;                // 关注任务用的用户
const COMMENT_TEXTS = ["讲得真好，听完很有收获", "声音很好听，继续加油", "内容很扎实，值得一听", "每天都来听，感谢分享", "讲得很生动，推荐给大家", "听完意犹未尽，期待更新", "制作很用心，好评", "这期讲得特别清楚"];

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

// 旧版进度 {num, time:"yyyy-MM-dd HH:mm:ss"}；跨天清零
function loadProgress(key) {
  const p = loadJson(key);
  const num = Number(p.num) || 0;
  const sameDay = typeof p.time === "string" && p.time.slice(0, 10) === today();
  return { num: sameDay ? num : 0, time: sameDay ? p.time : "", tried: p.tried === today() ? p.tried : "" };
}
function saveProgress(key, p) {
  const out = { num: p.num, time: nowText() };
  if (p.tried) out.tried = p.tried;
  saveJson(key, out);
}

function cookieOf(headers) {
  if (!headers || typeof headers !== "object") return "";
  for (const k of Object.keys(headers)) {
    if (k.toLowerCase() === "cookie" && headers[k]) return String(headers[k]);
  }
  return "";
}
function userAgentOf(headers) {
  for (const k of Object.keys(headers || {})) {
    if (k.toLowerCase() === "user-agent" && headers[k]) return String(headers[k]);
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

// ret 50 / HTTP 401 / needLogin 为登录失效（无凭证实测返回 {"ret":50,"msg":"请登录"}）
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
  const newCookie = cookieOf(headers);
  if (!newCookie) { log("请求无 Cookie，未保存"); return; }
  const oldCookie = cookieOf(loadJson(HEADERS_KEY));
  saveJson(HEADERS_KEY, headers);
  if (newCookie !== oldCookie) {
    // 换账号才清任务进度；同账号重抓不打断当日进度
    $persistentStore.write("", WATCH_KEY);
    $persistentStore.write("", SPEC_KEY);
    notify("喜马拉雅 CK 已更新", "可关闭 GetCookie，等待每日签到");
  } else {
    log("CK 未变化");
  }
}

// ---------- 签到与积分 ----------

// 返回 ok / already / expired / failed
async function signIn() {
  let r = await postJson(SIGN_URL, { aid: 87 });
  if (r.networkError) { // 网络抖动重试一次
    await new Promise((res) => setTimeout(res, 2000));
    r = await postJson(SIGN_URL, { aid: 87 });
  }
  if (r.networkError) { log("签到网络失败: " + r.networkError); return { state: "failed", reason: "网络失败" }; }
  if (isLoginExpired(r)) return { state: "expired" };
  const j = r.json;
  if (j && j.ret === 0) { log("签到成功: " + (msgOf(r) || "ok")); return { state: "ok" }; }
  if (/已签到|已经签到|重复签到|今日已/.test(msgOf(r))) { log("今日已签到"); return { state: "already" }; }
  log("签到失败 ret=" + (j && j.ret) + " " + msgOf(r));
  return { state: "failed", reason: msgOf(r) || ("ret " + (j && j.ret)) };
}

async function pointInfo() {
  const r = await getReq(POINT_URL);
  if (r.json && r.json.ret === 0 && r.json.data && r.json.data.point !== undefined) {
    return r.json.data.point;
  }
  return null; // 积分查询失败不影响签到结果
}

// ---------- 看广告任务 ----------

async function watchAds(progress) {
  for (let i = progress.num; i < 6; i++) {
    const tokenRes = await postJson(TASK_BASE + "/genTaskToken", { aid: 112, taskId: WATCH_TASK_ID });
    const token = tokenRes.json && tokenRes.json.ret === 0 && tokenRes.json.data && tokenRes.json.data.token;
    if (!token) { log("看广告取 token 失败"); break; }
    const r = await postJson(TASK_BASE + "/incrTaskProgress", { aid: 112, taskId: WATCH_TASK_ID, token, progress: 1 });
    const status = r.json && r.json.ret === 0 && r.json.data ? r.json.data.status : null;
    if (status === 0) {
      progress.num += 1;
      saveProgress(WATCH_KEY, progress);
    } else if (status === -1) {
      progress.num = 6;
      saveProgress(WATCH_KEY, progress);
      break;
    } else {
      log("看广告交还失败 ret=" + (r.json && r.json.ret));
      break;
    }
  }
  return progress.num >= 6;
}

// ---------- 特殊任务 ----------

async function okRet(promise, label) {
  const r = await promise;
  const ok = !!(r.json && r.json.ret === 0);
  log(label + (ok ? "成功" : "失败 ret=" + (r.json && r.json.ret) + (r.networkError ? " " + r.networkError : "")));
  return ok;
}

async function doSpecActions() {
  await okRet(getReq(MOBILE_BASE + "/thirdparty-share/share/content?srcId=422711158&srcType=7&subType=1098&tpName=weixin"), "分享");
  await okRet(postJson(MOBILE_BASE + "/general-relation-service/track/collect/add/1667873518984", { relatedId: TRACK_ID, businessType: 100 }), "收藏声音");
  await okRet(postJson(MOBILE_BASE + "/general-relation-service/track/collect/delete/1667873518984", { relatedId: TRACK_ID, businessType: 100 }), "取消收藏");
  await okRet(postJson(MOBILE_BASE + "/chaos/v2/feed/praise/create", { feedId: FEED_ID }), "动态点赞");
  await okRet(postJson(MOBILE_BASE + "/chaos/v2/feed/praise/delete", { feedId: FEED_ID }), "取消动态点赞");
  await okRet(postForm(MOBILE_BASE + "/favourite-business/favorite/track", "favorite=1&trackId=" + TRACK_ID), "声音点赞");
  await okRet(postForm(MOBILE_BASE + "/favourite-business/favorite/track", "favorite=0&trackId=" + TRACK_ID), "取消声音点赞");
  await okRet(postForm(MOBILE_BASE + "/mobile/follow", "bizType=11&isFollow=1&toUid=" + FOLLOW_UID), "关注用户");
  await okRet(postForm(MOBILE_BASE + "/mobile/follow", "bizType=13&isFollow=0&toUid=" + FOLLOW_UID), "取消关注");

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
    log("评论失败 ret=" + (create.json && create.json.ret));
  }
}

async function specTasks(progress) {
  if (progress.num >= SPEC_TASK_IDS.length) return true;
  if (!progress.tried) {
    await doSpecActions();
    await postJson(TASK_BASE + "/taskRecords?tag=pc", { aid: 112 }); // 刷新任务记录
    progress.tried = today();
    progress.num = 0;
    saveProgress(SPEC_KEY, progress);
  }
  // 当日重跑只重复交还（服务端 status=1 表示已交还），不再重复点赞/评论等动作
  let done = 0;
  for (const taskId of SPEC_TASK_IDS) {
    const r = await postJson(TASK_BASE + "/drawTaskAward", { aid: 112, taskId });
    const status = r.json && r.json.ret === 0 && r.json.data ? r.json.data.status : null;
    if (status === 0 || status === 1) done += 1;
    else log("交还任务 " + taskId + " 失败 status=" + status + " ret=" + (r.json && r.json.ret));
  }
  progress.num = done;
  saveProgress(SPEC_KEY, progress);
  return done >= SPEC_TASK_IDS.length;
}

// ---------- 主流程 ----------

async function main() {
  const headers = loadJson(HEADERS_KEY);
  cookie = cookieOf(headers);
  userAgent = userAgentOf(headers);
  if (!cookie) {
    notify("喜马拉雅签到失败", "未抓到 CK，开启 GetCookie 后重开 App");
    return;
  }

  const watch = loadProgress(WATCH_KEY);
  const spec = loadProgress(SPEC_KEY);
  const alreadySignedToday = $persistentStore.read(SIGN_KEY) === today();

  let signState = "already";
  if (!alreadySignedToday) {
    const sign = await signIn();
    signState = sign.state;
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

  const watchDone = await watchAds(watch);
  const specDone = await specTasks(spec);
  const point = await pointInfo();

  if (alreadySignedToday && watchDone && specDone) {
    log("今日已全部完成，跳过通知");
    return;
  }
  const parts = [];
  if (point !== null) parts.push("积分 " + point);
  parts.push("视频任务 " + Math.min(watch.num, 6) + "/6");
  parts.push("特殊任务 " + spec.num + "/" + SPEC_TASK_IDS.length);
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
