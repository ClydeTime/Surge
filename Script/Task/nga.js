/*
NGA签到（刮墙）— Surge 版
来源: chouchoui/QuanX（NGA刮墙）
参考: https://github.com/agluo/ql-script-hub（nga_checkin.py，青龙版接口）
适配: MartinsKing
版本: v1.0.0（2026-12-19）

用法: 开启 GetCookie 模块，打开 NGA 玩家社区 App 点任务页抓 CK，抓完关闭；
每天 08:40 自动签到并领取每日任务。CK 失效会通知，临时开启 GetCookie 重抓即可。
*/

const API_URL = "https://ngabbs.com/nuke.php";
// 沿用旧版存储 key，已抓 CK 无需重抓
const KEY_COOKIE = "nga_cookie";
const KEY_CONTENT_TYPE = "nga_contentType";
const KEY_USER_AGENT = "nga_userAgent";
const KEY_BODY = "nga_body";
const KEY_LAST_DATE = "nga_last_checkin_date"; // 新增：当日防重

// ---------- 基础工具 ----------

function notify(title, body) {
  $notification.post(title, "", body || "");
}

function log(text) {
  console.log("[NGA签到] " + text);
}

function today() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}

function lowerHeaders(headers) {
  const map = {};
  Object.keys(headers || {}).forEach((key) => {
    map[key.toLowerCase()] = String(headers[key] || "");
  });
  return map;
}

function postForm(fields, headers) {
  const body = Object.keys(fields)
    .map((k) => encodeURIComponent(k) + "=" + encodeURIComponent(fields[k] == null ? "" : fields[k]))
    .join("&");
  return new Promise((resolve) => {
    $httpClient.post({ url: API_URL, headers: headers, body: body }, (err, resp, data) => {
      if (err) return resolve({ ok: false, error: String((err && err.message) || err) });
      const status = resp && (resp.status || resp.statusCode);
      let json = null;
      try { json = JSON.parse(data); } catch (e) { /* 非 JSON 按失败处理 */ }
      resolve({ ok: status === 200 && !!json, status: status, json: json, raw: data });
    });
  });
}

// ---------- 请求体解析（multipart / urlencoded 均可） ----------

function parseBody(body, contentType, url) {
  const fields = {};
  // __lib/__act 可能在 URL query 里（新版 App 签名通道）
  const qIndex = String(url || "").indexOf("?");
  if (qIndex >= 0) {
    String(url).slice(qIndex + 1).split("&").forEach((pair) => {
      const i = pair.indexOf("=");
      if (i > 0) fields[decodeURIComponent(pair.slice(0, i))] = decodeURIComponent(pair.slice(i + 1));
    });
  }
  const text = String(body || "");
  if (/multipart\/form-data/i.test(contentType || "") || text.indexOf("Content-Disposition: form-data") >= 0) {
    const re = /Content-Disposition: form-data; name="([^"]+)"\r?\n\r?\n([^\r\n]*)/g;
    let m;
    while ((m = re.exec(text)) !== null) fields[m[1]] = m[2];
  } else if (text.indexOf("=") >= 0) {
    text.split("&").forEach((pair) => {
      const i = pair.indexOf("=");
      if (i > 0) {
        try {
          fields[decodeURIComponent(pair.slice(0, i).replace(/\+/g, " "))] =
            decodeURIComponent(pair.slice(i + 1).replace(/\+/g, " "));
        } catch (e) { /* 跳过坏字段 */ }
      }
    });
  }
  return fields;
}

// ---------- CK 抓取（http-request） ----------

function capture(req) {
  const headers = lowerHeaders(req && req.headers);
  const fields = parseBody(req && req.body, headers["content-type"], req && req.url);
  // 只在任务页请求上抓：该请求同时带 access_uid/access_token 与完整公共参数
  const isMission = fields.__lib === "mission" && fields.__act === "get_default";
  if (!isMission) return;
  if (!fields.access_uid || !fields.access_token) {
    log("任务页请求缺少 access_uid/access_token，未保存");
    return;
  }
  const changed = $persistentStore.read(KEY_BODY) !== JSON.stringify(fields);
  $persistentStore.write(headers.cookie || "", KEY_COOKIE);
  $persistentStore.write(headers["content-type"] || "", KEY_CONTENT_TYPE);
  $persistentStore.write(headers["user-agent"] || "", KEY_USER_AGENT);
  $persistentStore.write(JSON.stringify(fields), KEY_BODY);
  if (changed) notify("NGA Cookie获取成功", "可关闭 GetCookie 模块");
  log("Cookie 已保存，uid=" + fields.access_uid);
}

// ---------- 签到（cron） ----------

function loadConfig() {
  let fields = {};
  try { fields = JSON.parse($persistentStore.read(KEY_BODY) || "{}"); } catch (e) { fields = {}; }
  return {
    cookie: $persistentStore.read(KEY_COOKIE) || "",
    userAgent: $persistentStore.read(KEY_USER_AGENT) || "",
    fields: fields && typeof fields === "object" ? fields : {},
  };
}

// 用抓到的公共参数拼请求：刷新时间戳，sign 置空（上游实现均如此）
function buildFields(base, lib, act, output, extra) {
  const fields = Object.assign({}, base, extra || {});
  fields.__lib = lib;
  fields.__act = act;
  fields.__output = String(output);
  fields.t = String(Math.floor(Date.now() / 1000));
  if (!fields.app_id) fields.app_id = "1010";
  if ("sign" in fields) fields.sign = "";
  delete fields.mid;
  if (extra && extra.mid) fields.mid = extra.mid;
  return fields;
}

function requestHeaders(config) {
  const headers = {
    "Content-Type": "application/x-www-form-urlencoded",
    "User-Agent": config.userAgent || "Nga_Official",
  };
  if (config.cookie) headers.Cookie = config.cookie;
  return headers;
}

// 归一化新旧响应：{code,msg,result} 与 {data:[...]} / {error:[...]}
function classify(json) {
  if (!json || typeof json !== "object") return { state: "fail", message: "响应异常" };
  const errText = Array.isArray(json.error) ? json.error.join(";") : (json.error || "");
  const msg = String(json.msg || errText || "");
  if (/已经|已签|重复/.test(msg)) return { state: "already", message: msg };
  if (/登录|token|CLIENT|未登录|过期|失效/i.test(msg)) return { state: "auth", message: msg };
  if (json.code === 0) return { state: "success", message: msg, json: json };
  if (json.code === 1) return { state: "already", message: msg, json: json };
  if (Array.isArray(json.data) && json.data.length) {
    const text = String(json.data[0] || "");
    return { state: /已经|已签|重复/.test(text) ? "already" : "success", message: text, json: json };
  }
  if (msg) return { state: "fail", message: msg };
  if (json.code !== undefined) return { state: "fail", message: "code=" + json.code };
  return { state: "fail", message: "响应异常" };
}

function statText(json) {
  // 旧版 data[1] / 新版 result[0] 均含 continued、sum
  const candidates = [
    json && Array.isArray(json.data) && json.data[1],
    json && Array.isArray(json.result) && json.result[0],
    json && json.result,
  ];
  for (const c of candidates) {
    if (c && c.continued !== undefined && c.sum !== undefined) {
      return "连续刮墙" + c.continued + "天 · 累计" + c.sum + "天";
    }
  }
  return "";
}

async function fetchStat(config, headers) {
  const res = await postForm(buildFields(config.fields, "check_in", "get_stat", 14), headers);
  return res.ok ? statText(res.json) : "";
}

// 每日任务：拉列表后逐个 checkin_count_add，失败不影响签到结果
async function runMissions(config, headers) {
  const list = await postForm(
    buildFields(config.fields, "mission", "get_default", 11, { get_success_repeat: "1", no_compatible_fix: "1" }),
    headers
  );
  const items = list.ok && list.json && Array.isArray(list.json.data) && Array.isArray(list.json.data[0])
    ? list.json.data[0] : [];
  let done = 0;
  for (const item of items) {
    const mid = item && (item.id !== undefined ? item.id : item.mid);
    if (mid === undefined || mid === null || mid === "") continue;
    const res = await postForm(
      buildFields(config.fields, "mission", "checkin_count_add", 11, { no_compatible_fix: "1", mid: String(mid) }),
      headers
    );
    if (res.ok && classify(res.json).state !== "auth") done++;
  }
  log("每日任务完成 " + done + "/" + items.length);
  return done;
}

async function signIn() {
  if ($persistentStore.read(KEY_LAST_DATE) === today()) {
    log("今日已处理，跳过");
    return;
  }
  const config = loadConfig();
  if (!config.fields.access_uid || !config.fields.access_token) {
    notify("NGA签到失败", "未抓到 CK，请开启 GetCookie 打开 NGA 任务页");
    return;
  }
  const headers = requestHeaders(config);
  const res = await postForm(buildFields(config.fields, "check_in", "check_in", 12), headers);
  if (!res.ok) {
    notify("NGA签到失败", res.error ? "网络错误：" + res.error : "HTTP " + (res.status || "异常"));
    return;
  }
  const result = classify(res.json);
  if (result.state === "auth") {
    notify("NGA Cookie已失效", "请开启 GetCookie 打开 NGA 任务页重抓");
    return;
  }
  if (result.state === "fail") {
    notify("NGA签到失败", result.message || "未知错误");
    return;
  }
  // success / already
  const missions = await runMissions(config, headers).catch(() => 0);
  let stat = statText(res.json);
  if (!stat) stat = await fetchStat(config, headers).catch(() => "");
  $persistentStore.write(today(), KEY_LAST_DATE);
  const parts = [stat, missions ? "每日任务" + missions + "个" : ""].filter(Boolean);
  notify(result.state === "already" ? "NGA今日已签到" : "NGA签到成功", parts.join(" · ") || "刮墙完成");
}

// ---------- 入口 ----------

(async () => {
  try {
    if (typeof $request !== "undefined" && $request) capture($request);
    else await signIn();
  } catch (e) {
    log("异常：" + ((e && e.message) || e));
    if (typeof $request === "undefined") notify("NGA签到失败", "脚本异常，详见日志");
  }
  $done({});
})();
