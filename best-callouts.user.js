// ==UserScript==
// @name         Sent from my Pumpfun App: best callouts
// @namespace    https://sentfrommypumpfun.app
// @version      1.0.0
// @description  Keeps the Feed of sentfrommypumpfun.app up to date: when you open pump.fun, it reads the best callouts of the day and of the week and sends them to the site.
// @match        https://pump.fun/*
// @run-at       document-idle
// @noframes
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// @connect      sentfrommypumpfun.app
// @updateURL    https://sentfrommypumpfun.app/best-callouts.user.js
// @downloadURL  https://sentfrommypumpfun.app/best-callouts.user.js
// ==/UserScript==

// How it works
//   pump.fun only lets its own pages read the callouts, so this runs in your browser, on pump.fun.
//   When a pump.fun page opens (and every 30 minutes while it stays open), it checks how old the Feed is.
//   Older than EVERY_HOURS: it reads the Callouts > Best lists (1D and 1W) and sends them to the site,
//   with the site password you typed once (kept by Tampermonkey in this browser, nowhere else).
//   Tampermonkey menu: "Update the Feed now" and "Change the site password".
(function () {
  "use strict";
  const SITE = "https://sentfrommypumpfun.app";
  const API = "https://frontend-api-v3.pump.fun";
  const EVERY_HOURS = 3;
  const page = typeof unsafeWindow !== "undefined" ? unsafeWindow : window;

  // ---------- a small message in the corner (built with DOM calls only: pump.fun's page rules may refuse injected HTML)
  let box;
  const el = (tag, css, text) => { const n = document.createElement(tag); if (css) n.style.cssText = css; if (text != null) n.textContent = text; return n; };
  function say(lines, { keep = false, bad = false } = {}) {
    if (box) box.remove();
    box = el("div", "position:fixed;right:16px;bottom:16px;z-index:2147483647;max-width:300px;padding:12px 14px;border-radius:12px;background:#141418;color:#e4e4e7;font:13px/1.4 system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.5);border:1px solid " + (bad ? "#7f1d1d" : "#26262c"));
    const head = el("div", "display:flex;justify-content:space-between;gap:12px;margin-bottom:2px");
    const close = el("span", "cursor:pointer;color:#8b8b94", "✕");
    close.addEventListener("click", () => { if (box) { box.remove(); box = null; } });
    head.append(el("b", "color:#86efac", "$App Feed"), close);
    box.append(head, ...[].concat(lines).map((t) => el("div", bad ? "color:#fca5a5" : "", t)));
    document.body.appendChild(box);
    clearTimeout(say.t);
    if (!keep) say.t = setTimeout(() => { if (box) { box.remove(); box = null; } }, 6000);
    return box;
  }

  // ---------- the site password, asked once
  function askPassword(then) {
    const b = say("Site password (asked once):", { keep: true });
    const input = el("input", "width:100%;box-sizing:border-box;margin:8px 0;padding:7px 9px;border-radius:8px;border:1px solid #26262c;background:#1b1b20;color:#e4e4e7;font:inherit");
    input.type = "password"; input.autocomplete = "off";
    const save = el("button", "padding:6px 12px;border-radius:999px;border:0;background:#86efac;color:#052e16;font:600 13px system-ui;cursor:pointer", "Save");
    const ok = () => { const v = input.value.trim(); if (!v) return; GM_setValue("secret", v); say("Password saved."); if (then) then(); };
    save.addEventListener("click", ok);
    input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") ok(); });
    b.append(input, save); input.focus();
  }

  // ---------- talking to the site (GM_xmlhttpRequest: pump.fun's own page could not reach another site)
  const site = (method, body) => new Promise((resolve, reject) => {
    GM_xmlhttpRequest({
      method, url: SITE + "/api/callouts" + (method === "GET" ? "?t=" + Date.now() : ""), timeout: 70000,
      headers: body ? { "Content-Type": "application/json" } : {}, data: body ? JSON.stringify(body) : undefined,
      onload: (r) => { let j = {}; try { j = JSON.parse(r.responseText); } catch {} resolve({ status: r.status, json: j }); },
      onerror: () => reject(new Error("the site did not answer")), ontimeout: () => reject(new Error("the site took too long"))
    });
  });

  // ---------- reading the best callouts on pump.fun (same lists as Callouts > Best, 1D and 1W)
  const clean = (s) => { s = (s || "").replace(/@\[([^\]]+)\]\([^)]*\)/g, "@$1").trim(); return s.length > 280 ? s.slice(0, 277).replace(/\s+\S*$/, "") + "…" : s; };
  const get = (path) => page.fetch(API + path).then((r) => { if (!r.ok) throw new Error("pump.fun " + r.status); return r.json(); });
  const pick = (list) => (list.entries || []).filter((e) => e.callout && e.callout.thesis).slice(0, 25);
  async function grab() {
    const [day, week] = await Promise.all([get("/pnl-leaderboard/positions?period=daily"), get("/pnl-leaderboard/positions?period=weekly")]);
    const D = pick(day), W = pick(week), coins = {};
    if (!D.length && !W.length) throw new Error("no callout found");
    await Promise.all([...new Set(D.concat(W).map((e) => e.coinMint))].map((m) => get("/coins-v3/" + m)
      .then((c) => { coins[m] = { mint: m, name: (c.name || "").slice(0, 40), symbol: (c.symbol || "").slice(0, 16), image: c.image_uri || null, mcap: Math.round(c.usd_market_cap || c.market_cap || 0) }; })
      .catch(() => { coins[m] = { mint: m, name: "", symbol: "", image: null, mcap: 0 }; })));
    const shape = (e, i) => {
      const c = e.callout, top = (c.updates || []).filter((u) => u.content).sort((a, b) => (b.likeCount || 0) - (a.likeCount || 0))[0];
      return { rank: i + 1, id: c.calloutId, user: e.username || e.walletAddress.slice(0, 6), x: e.xUsername || null, avatar: e.profileImage || null, wallet: e.walletAddress,
        thesis: clean(c.thesis), update: top ? clean(top.content) : null, at: c.calloutTimestamp, mcap: Math.round(c.calledOutAtMcap || 0),
        peak: +(c.maxMultiplier || c.multiple || 0).toFixed(1), pnl: Math.round(e.pnlUsd || 0),
        likes: c.likes || 0, views: c.viewCount || 0, replies: c.replyCount || 0, coin: coins[e.coinMint] };
    };
    return { updated: new Date().toISOString(), source: "pump.fun best callouts", day: D.map(shape), week: W.map(shape) };
  }

  // ---------- one update
  let busy = false;
  async function update(manual) {
    if (busy) return;
    const secret = GM_getValue("secret", "");
    if (!secret) return askPassword(() => update(true));
    busy = true;
    try {
      if (!manual) {
        // someone else (or another tab) may have just done it: the site knows
        const now = await site("GET");
        const age = now.json && now.json.updated ? Date.now() - Date.parse(now.json.updated) : Infinity;
        if (age < EVERY_HOURS * 3600e3) { GM_setValue("last", Date.now()); return; }
      }
      if (manual) say("Reading the best callouts…", { keep: true });
      const data = await grab();
      if (manual) say("Sending to the site… (up to a minute when new memes are written)", { keep: true });
      const r = await site("POST", { secret, data });
      if (r.status === 401) { GM_setValue("secret", ""); say("The site refused the password.", { bad: true }); return askPassword(() => update(true)); }
      if (r.status !== 200) throw new Error(r.json.error || "error " + r.status);
      GM_setValue("last", Date.now());
      const ai = r.json.ai || {};
      say([`Feed updated: ${r.json.day} today, ${r.json.week} this week.`].concat(ai.written ? `${ai.written} new meme texts.` : [], ai.error ? "Meme texts: " + ai.error : []));
    } catch (e) {
      // quiet on its own, so a bad day on pump.fun does not nag you on every page
      if (manual) say("Could not update: " + e.message, { bad: true });
      else GM_setValue("last", Date.now() - (EVERY_HOURS * 3600e3 - 20 * 60e3)); // try again in 20 minutes
    } finally { busy = false; }
  }
  const due = () => Date.now() - GM_getValue("last", 0) > EVERY_HOURS * 3600e3;

  GM_registerMenuCommand("Update the Feed now", () => update(true));
  GM_registerMenuCommand("Change the site password", () => askPassword());
  setTimeout(() => { if (due()) update(false); }, 6000);
  setInterval(() => { if (due() && !document.hidden) update(false); }, 30 * 60e3);
})();
