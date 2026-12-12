/*
 * LocketGold â€” RevenueCat response rewrite (self-host)
 * ---------------------------------------------------------------
 * Chay o 2 tang:
 *   1) http-request  -> chan request POST /v1/receipts, tra luon JSON "da mua"
 *   2) http-response -> sua subs/entitlements/subscriptions -> luon con han
 *
 * Sua hanh vi: config/config.json  ->  key "script"
 * Build lai:   python3 run.py build
 *
 * KHONG phu thuoc server nao. Moi thu chay tren may.
 */

const CFG = {
  "debug": false,
  "product_id": "locket_1600_1y",
  "products": [
    "locket_1600_1y",
    "locket_3600_1y",
    "locket_gold_1y",
    "locket_gold_monthly",
    "locket_gold_lifetime"
  ],
  "entitlements": [
    "Gold",
    "gold",
    "locket_gold",
    "Locket Gold",
    "premium",
    "pro"
  ],
  "expires": "2099-12-31T00:00:00Z",
  "purchase": "2024-01-01T00:00:00Z",
  "store": "app_store",
  "transaction_id": "2000000000000001",
  "app_user_id": "locket_user",
  "overrides": {
    "is_premium": "true",
    "premium": "true",
    "gold": "true",
    "is_gold": "true",
    "show_ads": "false",
    "ads_enabled": "false",
    "max_video_length_sec": "60",
    "video_max_duration": "60",
    "max_video_duration_sec": "60",
    "unlock_all_frames": "true",
    "frames_locked": "false",
    "camera_styles_enabled": "true",
    "unlimited_friends": "true",
    "max_friends": "9999",
    "watermark": "false"
  },
  "flag_scan": true,
  "flag_pattern": "(gold|premium|vip|pro_|plus|subscri|unlock|paid|trial_active|unlimited)",
  "frames_append": []
};

function isoNow() {
  return new Date(CFG.debug && CFG.fake_now ? CFG.fake_now : Date.now()).toISOString();
}

function msOf(s) {
  const t = Date.parse(s);
  return isNaN(t) ? String(Date.now() + 86400000) : String(t);
}

/* 1 entitlement = 1 quyen. Locket doc "Gold"; may app khac doc ten khac. */
function makeEntitlement() {
  return {
    expires_date: CFG.expires,
    purchase_date: CFG.purchase,
    product_identifier: CFG.product_id,
    product_plan_identifier: CFG.product_id,
    store: CFG.store || "app_store",
    is_sandbox: false,
    ownership_type: "PURCHASED",
    period_type: "normal",
    store_transaction_id: CFG.transaction_id,
    original_purchase_date: CFG.purchase,
    original_application_version: "1.0",
    original_purchase_date_ms: msOf(CFG.purchase),
    expires_date_ms: msOf(CFG.expires),
    unsubscribe_detected_at: null,
    billing_issues_detected_at: null,
    grace_period_expires_date: null
  };
}

function makeSubscriber(appUserId) {
  const entitlements = {};
  const subscriptions = {};
  for (const name of CFG.entitlements) entitlements[name] = makeEntitlement();
  for (const pid of CFG.products) subscriptions[pid] = makeEntitlement();
  return {
    request_date: isoNow(),
    request_date_ms: String(Date.now()),
    subscriber: {
      entitlements: entitlements,
      subscriptions: subscriptions,
      other_purchases: {},
      non_subscriptions: {},
      first_seen: CFG.purchase,
      last_seen: isoNow(),
      management_url: null,
      original_app_user_id: appUserId || CFG.app_user_id,
      original_application_version: "1.0"
    }
  };
}

function patchSubscriber(sub, appUserId) {
  if (!sub || typeof sub !== "object") return sub;
  sub.entitlements = (sub.entitlements && typeof sub.entitlements === "object") ? sub.entitlements : {};
  sub.subscriptions = (sub.subscriptions && typeof sub.subscriptions === "object") ? sub.subscriptions : {};

  for (const name of CFG.entitlements) sub.entitlements[name] = makeEntitlement();
  for (const pid of CFG.products) sub.subscriptions[pid] = makeEntitlement();

  /* entitlement da het han -> cap ban moi, tranh app chon nham cai het han */
  for (const key of Object.keys(sub.entitlements)) {
    const e = sub.entitlements[key];
    if (e && e.expires_date && Date.parse(e.expires_date) < Date.now()) {
      sub.entitlements[key] = makeEntitlement();
    }
  }
  for (const key of Object.keys(sub.subscriptions)) {
    const e = sub.subscriptions[key];
    if (e && e.expires_date && Date.parse(e.expires_date) < Date.now()) {
      sub.subscriptions[key] = makeEntitlement();
    }
  }

  sub.original_app_user_id = sub.original_app_user_id || appUserId || CFG.app_user_id;
  sub.first_seen = sub.first_seen || CFG.purchase;
  sub.last_seen = isoNow();
  return sub;
}

function patchBody(body, appUserId) {
  let obj;
  try {
    obj = JSON.parse(body);
  } catch (e) {
    if (CFG.debug) console.log("[LocketGold] body khong phai JSON, bo qua");
    return null;
  }
  if (!obj || typeof obj !== "object") return null;
  if (obj.subscriber) patchSubscriber(obj.subscriber, appUserId);
  if (!obj.request_date) {
    obj.request_date = isoNow();
    obj.request_date_ms = String(Date.now());
  }
  return obj;
}

function appUserIdFrom(url) {
  const m = String(url || "").match(/\/v1\/subscribers\/([^/?#]+)/);
  return m ? decodeURIComponent(m[1]) : CFG.app_user_id;
}

const HEADERS = {
  "Content-Type": "application/json",
  "X-RevenueCat-ETag": "",
  "Cache-Control": "no-store"
};

/* $request co the khong ton tai o vai client -> truy cap an toan */
const REQ = (typeof $request !== "undefined" && $request) ? $request : {};

/* ---------- tang 1: chan request (receipts / refresh) ---------- */
if (typeof $response === "undefined" || !$response) {
  const uid = appUserIdFrom(REQ.url);
  if (CFG.debug) console.log("[LocketGold] REQ chan tai: " + (REQ.url || "?"));
  $done({
    response: {
      status: 200,
      headers: HEADERS,
      body: JSON.stringify(makeSubscriber(uid))
    }
  });
} else {
  /* ---------- tang 2: sua response ---------- */
  const uid = appUserIdFrom(REQ.url);
  const raw = $response.body;
  const status = $response.status || $response.statusCode || 200;

  if (status === 304 || !raw) {
    if (CFG.debug) console.log("[LocketGold] RES " + status + " rong -> tra JSON gia");
    $done({ status: 200, headers: HEADERS, body: JSON.stringify(makeSubscriber(uid)) });
  } else {
    const patched = patchBody(raw, uid);
    if (patched === null) {
      $done({});
    } else {
      if (CFG.debug) console.log("[LocketGold] RES da patch: " + patched.request_date);
      $done({ status: 200, headers: HEADERS, body: JSON.stringify(patched) });
    }
  }
}
