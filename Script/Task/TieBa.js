/*
百度贴吧签到 — Surge 版
来源: sazs34 BDTB_DailyBonus、MartinsKing 原版（参考 Nobyda、chavyleung）
参考: https://github.com/mickeu/surge/commit/b6aae91f1a972f4fad2ee0a74bfa2acb2ea935a7
适配: MartinsKing
版本: v1.0.0（2026-12-19）

用法: 装 TieBa-AutoSign 模块（或签到合集 + GetCookie），打开贴吧 App 一次抓 CK，
每天 09:00 自动签到全部关注贴吧。CK 失效会通知，临时开启 GetCookie 打开贴吧重抓。
*/

const COOKIE_KEY = "tieba_cookie"; // 与原版一致，已抓 CK 直接可用
const STATE_KEY = "tieba_sign_state";
const LIST_URL = "https://tieba.baidu.com/mo/q/newmoindex";
const SIGN_URL = "https://tieba.baidu.com/sign/add";
const USER_AGENT = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
const SIGN_DELAY = 250;   // 逐吧间隔，防 340011 类频控
const RETRY_DELAY = 1000; // 单吧失败重试间隔

// ---------- 基础工具 ----------

function loadState() {
  try {
    const obj = JSON.parse($persistentStore.read(STATE_KEY) || "{}");
    return obj && typeof obj === "object" ? obj : {};
  } catch (e) {
    return {};
  }
}

function saveState(state) {
  $persistentStore.write(JSON.stringify(state), STATE_KEY);
}

function notify(title, body) {
  $notification.post(title, "", body || "");
}

function log(text) {
  console.log("[贴吧签到] " + text);
}

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

function today() {
  const d = new Date();
  const pad = function (n) { return String(n).padStart(2, "0"); };
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}

function httpRequest(method, url, headers, body) {
  return new Promise(function (resolve, reject) {
    const options = { url: url, headers: headers };
    if (body !== undefined) options.body = body;
    $httpClient[method](options, function (error, response, data) {
      if (error) return reject(error);
      resolve({ status: response && (response.status || response.statusCode), body: data || "" });
    });
  });
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch (e) {
    return null;
  }
}

// ---------- 抓 CK ----------

function captureCookie() {
  const headers = ($request && $request.headers) || {};
  let cookie = "";
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === "cookie") cookie = String(headers[key] || "").trim();
  }
  // 必须含 BDUSS（BDUSS_BFESS 为其加密变体，一并接受）；整串保存以保留 STOKEN 等
  if (!/(?:^|;\s*)BDUSS(?:_BFESS)?=[^;]+/.test(cookie)) {
    log("请求 Cookie 无 BDUSS，跳过");
    return $done({});
  }
  if ($persistentStore.read(COOKIE_KEY) === cookie) {
    log("CK 未变化，跳过");
    return $done({});
  }
  if (!$persistentStore.write(cookie, COOKIE_KEY)) {
    notify("贴吧 CK 保存失败", "持久化写入失败，请重试打开贴吧");
    return $done({});
  }
  // 换了 CK（可能换账号）：清当日完成/失效提醒标记，允许当天重新签
  saveState({});
  notify("贴吧 CK 已更新", "可关闭 GetCookie，等待每日自动签到");
  $done({});
}

// ---------- 签到 ----------

async function fetchForums(cookie) {
  const res = await httpRequest("get", LIST_URL, {
    Referer: "https://tieba.baidu.com/index/tbwise/forum",
    Cookie: cookie,
    "User-Agent": USER_AGENT
  });
  const data = parseJson(res.body);
  if (!data || typeof data !== "object") {
    throw new Error("列表接口返回非 JSON（HTTP " + (res.status || "?") + "）");
  }
  return data;
}

async function signOne(cookie, tbs, forumName) {
  const body = "tbs=" + encodeURIComponent(tbs) +
    "&kw=" + encodeURIComponent(forumName) + "&ie=utf-8";
  const res = await httpRequest("post", SIGN_URL, {
    "Content-Type": "application/x-www-form-urlencoded",
    Cookie: cookie,
    "User-Agent": USER_AGENT
  }, body);
  const data = parseJson(res.body);
  if (!data || typeof data !== "object") {
    throw new Error("签到接口返回非 JSON（HTTP " + (res.status || "?") + "）");
  }
  const code = Number(data.no);
  const message = String(data.error || "");
  if (code === 0) return { status: "success" };
  if (code === 160002 || /已经签|已签到/.test(message)) return { status: "already" };
  return { status: "failed", reason: message || ("错误码 " + data.no), code: code };
}

async function signWithRetry(cookie, tbs, forumName) {
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const result = await signOne(cookie, tbs, forumName);
      // 频控类错误等一会儿重试一次，其余失败直接记账
      if (result.status === "failed" && (result.code === 340011 || result.code === 340006) && attempt === 0) {
        await sleep(RETRY_DELAY);
        continue;
      }
      return result;
    } catch (e) {
      lastError = e;
      if (attempt === 0) await sleep(RETRY_DELAY);
    }
  }
  return { status: "failed", reason: "网络错误：" + ((lastError && lastError.message) || lastError || "未知") };
}

async function runSign() {
  const cookie = $persistentStore.read(COOKIE_KEY);
  if (!cookie) {
    notify("贴吧签到失败", "未抓到 CK，请开启 GetCookie 打开贴吧一次");
    return $done({});
  }
  const state = loadState();
  if (state.doneDate === today()) {
    log("今日已签完，跳过");
    return $done({});
  }

  let list;
  try {
    list = await fetchForums(cookie);
  } catch (e) {
    notify("贴吧签到失败", "获取关注列表失败：" + ((e && e.message) || e));
    return $done({});
  }

  const data = list.data || {};
  const forums = Array.isArray(data.like_forum) ? data.like_forum : null;
  if (Number(list.no) !== 0 || !data.tbs || !forums) {
    // 拿不到 tbs 基本是 BDUSS 失效；同日只提醒一次
    log("列表接口异常 no=" + list.no + " error=" + (list.error || ""));
    if (state.authNotifyDate !== today()) {
      state.authNotifyDate = today();
      saveState(state);
      notify("贴吧签到失败", "CK 可能已失效，请开启 GetCookie 打开贴吧重抓");
    }
    return $done({});
  }
  if (forums.length === 0) {
    notify("贴吧签到失败", "未找到关注的贴吧");
    return $done({});
  }

  let success = 0;
  let already = 0;
  const failures = [];
  for (const forum of forums) {
    const name = String(forum.forum_name || "");
    if (!name) continue;
    if (Number(forum.is_sign) === 1) {
      already++;
      log(name + " 已签到");
      continue;
    }
    const result = await signWithRetry(cookie, data.tbs, name);
    if (result.status === "success") {
      success++;
      log(name + " 签到成功");
    } else if (result.status === "already") {
      already++;
      log(name + " 已签到");
    } else {
      failures.push(name + "（" + result.reason + "）");
      log(name + " 签到失败：" + result.reason);
    }
    await sleep(SIGN_DELAY);
  }

  const total = success + already + failures.length;
  if (failures.length === 0) {
    state.doneDate = today();
    delete state.authNotifyDate;
    saveState(state);
    notify("贴吧签到完成 " + total + "/" + total,
      "成功 " + success + " · 已签 " + already);
  } else {
    const shown = failures.slice(0, 3).join("、") + (failures.length > 3 ? " 等" : "");
    notify("贴吧签到" + (success + already > 0 ? "部分失败 " : "失败 ") +
      (success + already) + "/" + total,
      "成功 " + success + " · 已签 " + already + " · 失败 " + failures.length + "：" + shown);
  }
  $done({});
}

// ---------- 入口 ----------

if (typeof $request !== "undefined" && $request) {
  captureCookie();
} else {
  runSign().catch(function (e) {
    log("未捕获异常：" + ((e && e.stack) || e));
    notify("贴吧签到失败", "脚本异常：" + ((e && e.message) || e));
    $done({});
  });
}
