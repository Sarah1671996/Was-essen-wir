import { createStore, hasFirebase, randomCode } from "./store.js";
import { STARTER_DISHES } from "./starter-dishes.js";
import { weekOf, weekPlus, choreState, responsibleFor, rhythmText } from "./cleaning-logic.js";
import { vapidKey } from "./firebase-config.js";

// Die Beispielgerichte der ersten Version. Sie werden beim Übernehmen der neuen Liste entfernt.
const OLD_STARTER_NAMES = new Set(["Spaghetti Carbonara", "Pizza Margherita", "Lasagne", "Pilz-Risotto", "Sushi", "Ramen",
  "Tacos", "Burrito", "Chili sin Carne", "Burger mit Pommes", "Chicken Tikka Masala", "Pad Thai", "Käsespätzle",
  "Schnitzel mit Kartoffelsalat", "Flammkuchen", "Falafel-Bowl", "Dumplings", "Poke Bowl", "Paella", "Raclette",
  "Döner", "Kürbissuppe", "Shakshuka", "Pancakes", "Salat mit Ziegenkäse", "Ofenlachs mit Gemüse"]);

const $ = s => document.querySelector(s);
const ls = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} }
};

const S = {
  uid: null, code: null, name: "",
  dishes: [], members: [], wishes: [], shopping: [], chores: [], cleaning: {},
  todos: [], myTodos: [], // gemeinsame bzw. private To-dos
  myVotes: {}, history: [], salt: ls.get("em.salt") || "1",
  votesLoaded: false,
  // Runden: Wer "Neue Runde" startet, erhöht round. Jedes Handy leert dann seine eigenen Swipes.
  round: 0, myRound: 0, roundLoaded: false
};
let store, room, unsubs = [];

/* ---------- kleine Helfer ---------- */
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function hash(s) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619); return h >>> 0; }
function hueFor(s) { return hash(s || "x") % 360; }
function paint(node, d, emojiClass = "emo") {
  node.textContent = "";
  if (d.image) {
    node.style.background = "";
    node.style.backgroundImage = `url("${d.image}")`;
  } else {
    const h = hueFor(d.cuisine || d.name);
    node.style.backgroundImage = "";
    node.style.background = `radial-gradient(circle at 30% 25%, hsl(${h} 75% 86%), hsl(${(h + 20) % 360} 55% 62%))`;
    node.appendChild(el("span", emojiClass, d.emoji || "🍽️"));
  }
}
function metaChips(d) {
  const box = el("div", "meta");
  if (d.course) box.appendChild(el("span", "chip", d.course));
  if (d.cuisine) box.appendChild(el("span", "chip", d.cuisine));
  if (d.mins) box.appendChild(el("span", "chip", `ca. ${d.mins} Min.`));
  if (d.ingredients || d.steps || d.link) box.appendChild(el("span", "chip", "Rezept"));
  return box;
}
function toast(msg, match = false) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.toggle("match", match);
  t.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove("show"), 2400);
}
function avatar(m) {
  const a = el("span", "avatar", (m.name || "?").trim().charAt(0).toUpperCase());
  a.style.background = `hsl(${hueFor(m.id)} 45% 42%)`;
  a.title = m.name || "";
  return a;
}
const others = () => S.members.filter(m => m.id !== S.uid);
const nameOf = uid => uid === S.uid ? "Du" : (S.members.find(m => m.id === uid)?.name || "Jemand");
const inRound = m => (m.round || 0) === S.round;
const likersOf = id => others().filter(m => inRound(m) && m.votes?.[id] === 1);
function fmtDate(ts) { return ts ? new Date(ts).toLocaleDateString("de-DE", { day: "numeric", month: "short" }) : ""; }

/* ---------- Einrichtung ---------- */
async function boot() {
  try {
    store = await createStore();
  } catch (e) {
    console.error(e);
    showSetup();
    $("#setupError").textContent = "Verbindung zu Firebase fehlgeschlagen. Prüfe die Internetverbindung und die Werte in firebase-config.js.";
    return;
  }
  S.uid = store.uid;
  $("#demoNote").hidden = hasFirebase;

  const invite = new URLSearchParams(location.search).get("k");
  S.name = ls.get("em.name") || "";
  const saved = ls.get("em.code");
  if (S.name && (saved || invite)) {
    const code = invite || saved;
    if (await tryEnter(code, false)) return;
  }
  showSetup(invite);
}

function showSetup(invite) {
  $("#app").hidden = true;
  $("#setup").hidden = false;
  $("#setupName").value = S.name;
  $("#setupInvite").hidden = !invite;
  $("#setupChoice").hidden = !!invite;
  $("#setupJoinInvite").onclick = () => withName(() => tryEnter(invite, false));
  $("#setupCreate").onclick = () => withName(() => tryEnter(randomCode(), true));
  $("#setupJoin").onclick = () => withName(() => tryEnter($("#setupCode").value.trim().toLowerCase(), false));
}
async function withName(fn) {
  const n = $("#setupName").value.trim();
  if (!n) { $("#setupError").textContent = "Bitte gib zuerst deinen Namen ein."; $("#setupName").focus(); return; }
  S.name = n; ls.set("em.name", n);
  $("#setupError").textContent = "";
  document.querySelectorAll("#setup button").forEach(b => b.disabled = true);
  const ok = await fn();
  document.querySelectorAll("#setup button").forEach(b => b.disabled = false);
  if (!ok && !$("#setupError").textContent) $("#setupError").textContent = "Das hat nicht geklappt. Versuch es nochmal.";
}

async function tryEnter(code, create) {
  if (!code) { $("#setupError").textContent = "Bitte gib den Einladungscode ein."; return false; }
  try {
    if (create) {
      await store.createRoom(code);
      const now = Date.now();
      await store.room(code).addMany("dishes", STARTER_DISHES.map((d, i) => ({ ...d, starter: true, createdAt: now + i, createdBy: S.uid })));
    } else if (!(await store.roomExists(code))) {
      $("#setupError").textContent = hasFirebase
        ? "Diesen Code gibt es nicht. Prüf ihn nochmal oder lass dir den Link schicken."
        : "Im Demo-Modus gibt es nur Küchen auf diesem Gerät. Leg eine neue an.";
      return false;
    }
  } catch (e) {
    console.error(e);
    $("#setupError").textContent = "Keine Verbindung. Prüfe dein Internet und versuch es nochmal.";
    return false;
  }
  S.code = code;
  ls.set("em.code", code);
  if (location.search) history.replaceState(null, "", location.pathname);
  enterRoom();
  return true;
}

function enterRoom() {
  $("#setup").hidden = true;
  $("#app").hidden = false;
  unsubs.forEach(u => u());
  S.votesLoaded = false;
  S.roundLoaded = false;
  starterSynced = false;
  room = store.room(S.code);
  const onErr = e => { console.error(e); toast("Verbindung unterbrochen. Lade die App neu."); };
  unsubs = [
    room.watch("dishes", list => { S.dishes = list; syncStarterData(); renderAll(); }, { field: "createdAt" }, onErr),
    room.watch("members", list => {
      S.members = list;
      const mine = list.find(m => m.id === S.uid);
      if (!S.votesLoaded) {
        S.votesLoaded = true;
        S.myVotes = { ...(mine?.votes || {}), ...S.myVotes };
        S.myRound = mine?.round || 0;
        if (!mine || mine.name !== S.name) saveMe();
        checkRound();
      }
      renderAll();
    }, null, onErr),
    room.watch("wishes", list => { S.wishes = list; renderWishes(); }, { field: "at", dir: "desc" }, onErr),
    room.watch("shopping", list => { S.shopping = list; renderShopping(); }, { field: "at" }, onErr),
    room.watch("chores", list => { S.chores = list; renderCleaning(); }, { field: "createdAt" }, onErr),
    room.watch("cleanhist", list => { S.cleanHist = list; renderCleaning(); }, null, () => {}),
    room.watch("cleaning", list => { S.cleaning = list.find(x => x.id === "config") || {}; renderCleaning(); }, null, onErr),
    room.watch("todos", list => { S.todos = list; renderTodos(); }, { field: "at" }, onErr),
    room.watch(privateTodos(), list => { S.myTodos = list.map(t => ({ ...t, priv: true })); renderTodos(); }, { field: "at" }, onErr),
    room.watch("meta", list => {
      S.round = list.find(x => x.id === "round")?.n || 0;
      S.einkauf = list.find(x => x.id === "einkauf") || null;
      S.pushTest = list.find(x => x.id === "pushtest_" + S.uid) || null;
      S.remind = list.find(x => x.id === "remind_" + S.uid) || null;
      if ($("#roomDlg").open) renderLinkBox();
      S.roundLoaded = true;
      checkRound();
      renderAll();
    }, null, onErr)
  ];
  renderAll();
  initPush();
}

// Startgerichte, die vor dem Zutaten-Import angelegt wurden, bekommen Kategorie und Zutaten nachgetragen.
// Läuft einmal pro Start; selbst eingetragene Zutaten werden nie überschrieben.
let starterSynced = false;
function syncStarterData() {
  if (starterSynced || !S.dishes.length) return;
  starterSynced = true;
  const byName = new Map(STARTER_DISHES.map(d => [d.name, d]));
  const changes = S.dishes
    .filter(d => d.starter && d.course === undefined && byName.has(d.name))
    .map(d => {
      const s = byName.get(d.name);
      const data = { course: s.course || "" };
      if (!d.ingredients && s.ingredients) data.ingredients = s.ingredients;
      return { id: d.id, data };
    });
  if (changes.length) room.updateMany("dishes", changes).catch(e => console.error(e));
}

// Hat jemand eine neue Runde gestartet, leert dieses Handy seine eigenen Swipes
function checkRound() {
  if (!S.votesLoaded || !S.roundLoaded || S.myRound >= S.round) return;
  const fresh = S.myRound > 0 || Object.keys(S.myVotes).length;
  S.myRound = S.round;
  S.myVotes = {}; S.history = []; S.front = null;
  S.salt = String(Date.now()); ls.set("em.salt", S.salt);
  saveMe();
  renderDeck(true);
  if (fresh) toast("Neue Runde! Alle Gerichte sind wieder im Stapel.", true);
}

/* ---------- eigene Swipes speichern (immer nur ein Schreibvorgang gleichzeitig) ---------- */
let saving = false, again = false;
async function saveMe() {
  if (saving) { again = true; return; }
  saving = true;
  try {
    await room.setMember({ name: S.name, votes: { ...S.myVotes }, round: S.myRound, updatedAt: Date.now() });
  } catch (e) {
    console.error(e);
    toast("Speichern hat nicht geklappt.");
  }
  saving = false;
  if (again) { again = false; saveMe(); }
}

/* ---------- Swipen ---------- */
/* Kategorie-Filter für den Stapel (pro Gerät gespeichert) */
const NO_COURSE = "Ohne Kategorie";
const courseOf = d => (d.course || "").trim() || NO_COURSE;
let filter = ls.get("em.filter") || "Alle";
function renderFilter() {
  const bar = $("#filterBar");
  const counts = {};
  S.dishes.forEach(d => { const c = courseOf(d); counts[c] = (counts[c] || 0) + 1; });
  const courses = Object.keys(counts).sort((a, b) =>
    (a === NO_COURSE) - (b === NO_COURSE) || (b === "Hauptgericht") - (a === "Hauptgericht") || a.localeCompare(b, "de"));
  if (filter !== "Alle" && !counts[filter]) filter = "Alle";
  bar.hidden = courses.length < 2;
  bar.textContent = "";
  ["Alle", ...courses].forEach(c => {
    const open = S.dishes.filter(d => !(d.id in S.myVotes) && (c === "Alle" || courseOf(d) === c)).length;
    const b = el("button", "fchip", `${c} · ${open}`);
    b.setAttribute("aria-pressed", c === filter);
    b.onclick = () => { filter = c; ls.set("em.filter", c); renderFilter(); renderDeck(true); };
    bar.appendChild(b);
  });
}
function deckQueue() {
  return S.dishes
    .filter(d => !(d.id in S.myVotes))
    .filter(d => filter === "Alle" || courseOf(d) === filter)
    .sort((a, b) => (b.id === S.front) - (a.id === S.front) || hash(S.salt + a.id) - hash(S.salt + b.id));
}
let deckKey = "";
function renderDeck(force = false) {
  const q = deckQueue();
  const key = q.slice(0, 2).map(d => d.id + ":" + (d.updatedAt || 0)).join("|");
  if (!force && key === deckKey && $("#deck").children.length) return;
  deckKey = key;
  const deck = $("#deck");
  deck.textContent = "";
  $("#votebar").hidden = q.length === 0;
  if (!q.length) {
    const box = el("div", "empty");
    if (!S.dishes.length) {
      box.append(el("strong", null, "Noch keine Gerichte"), el("span", null, "Leg unter „Gerichte“ das erste an."));
    } else if (filter !== "Alle" && S.dishes.some(d => !(d.id in S.myVotes))) {
      box.append(el("strong", null, `${filter}: alles durchgeswipt`),
        el("span", null, "In anderen Kategorien warten noch Gerichte."));
      const b = el("button", "btn", "Alle Kategorien zeigen");
      b.onclick = () => { filter = "Alle"; ls.set("em.filter", filter); renderFilter(); renderDeck(true); };
      box.appendChild(b);
    } else {
      box.append(el("strong", null, "Alles durchgeswipt"),
        el("span", null, "Schau bei den Matches, was ihr beide wollt, oder leg neue Gerichte an."));
      const b = el("button", "btn", "Matches ansehen");
      b.onclick = () => showTab("match");
      box.appendChild(b);
    }
    deck.appendChild(box);
    return;
  }
  q.slice(0, 2).reverse().forEach((d, i, arr) => {
    const top = i === arr.length - 1;
    const card = el("div", "card" + (top ? "" : " behind"));
    const pic = el("div", "pic");
    paint(pic, d);
    pic.append(el("span", "stamp yes", "Lecker"), el("span", "stamp no", "Nö"));
    const info = el("div", "info");
    info.append(el("h2", null, d.name), metaChips(d));
    if (d.ingredients || d.steps) info.appendChild(el("span", "more", "Tippen für das Rezept"));
    card.append(pic, info);
    if (top) { card.dataset.id = d.id; attachDrag(card, d); }
    deck.appendChild(card);
  });
}
function attachDrag(card, d) {
  let x0 = 0, dx = 0, t0 = 0, active = false;
  const yes = card.querySelector(".stamp.yes"), no = card.querySelector(".stamp.no");
  card.addEventListener("pointerdown", e => {
    active = true; x0 = e.clientX; dx = 0; t0 = Date.now();
    card.setPointerCapture(e.pointerId); card.classList.add("dragging");
  });
  card.addEventListener("pointermove", e => {
    if (!active) return;
    dx = e.clientX - x0;
    card.style.transform = `translateX(${dx}px) rotate(${dx / 18}deg)`;
    yes.style.opacity = Math.max(0, Math.min(1, dx / 90));
    no.style.opacity = Math.max(0, Math.min(1, -dx / 90));
  });
  const end = () => {
    if (!active) return;
    active = false; card.classList.remove("dragging");
    if (Math.abs(dx) > 100) return fling(card, dx > 0);
    card.style.transform = ""; yes.style.opacity = 0; no.style.opacity = 0;
    if (Math.abs(dx) < 6 && Date.now() - t0 < 400) openDetail(d.id);
  };
  card.addEventListener("pointerup", end);
  card.addEventListener("pointercancel", end);
}
function fling(card, like) {
  if (card.dataset.gone) return;
  card.dataset.gone = "1";
  card.querySelector(like ? ".stamp.yes" : ".stamp.no").style.opacity = 1;
  card.style.transform = `translateX(${like ? 600 : -600}px) rotate(${like ? 30 : -30}deg)`;
  setTimeout(() => vote(card.dataset.id, like), 180);
}
function vote(id, like) {
  S.myVotes[id] = like ? 1 : 0;
  S.history.push(id);
  if (S.front === id) S.front = null;
  if (like) {
    const fans = likersOf(id);
    if (fans.length) toast(`Match mit ${fans.map(m => m.name).join(" & ")}! 🎉`, true);
  }
  saveMe();
  renderAll();
}
const topCard = () => $("#deck .card:not(.behind)");
$("#btnYes").onclick = () => { const c = topCard(); if (c) fling(c, true); };
$("#btnNo").onclick = () => { const c = topCard(); if (c) fling(c, false); };
$("#btnUndo").onclick = () => {
  const id = S.history.pop();
  if (!id) { toast("Nichts zum Rückgängigmachen"); return; }
  delete S.myVotes[id];
  S.front = id; // zurückgeholte Karte liegt wieder oben
  saveMe();
  renderAll();
};
document.addEventListener("keydown", e => {
  if ($("#view-swipe").hidden || document.querySelector("dialog[open]") || /input|textarea/i.test(e.target.tagName)) return;
  if (e.key === "ArrowRight") $("#btnYes").click();
  if (e.key === "ArrowLeft") $("#btnNo").click();
});

/* ---------- Matches ---------- */
function dishRow(d, sub, onClick) {
  const r = el(onClick ? "button" : "div", "row");
  const th = el("div", "thumb");
  paint(th, d, "");
  const txt = el("div", "txt");
  txt.append(el("div", "t", d.name), el("div", "s", sub));
  r.append(th, txt);
  if (onClick) r.onclick = onClick;
  return r;
}
// Namen der anderen, die mindestens eins dieser Gerichte mögen ("Olli" oder "Olli & Tom")
function fansText(dishes) {
  const names = [...new Set(dishes.flatMap(d => likersOf(d.id).map(m => m.name)))];
  return names.join(" & ") || "Jemand";
}
// Zeile mit Schnell-Entscheidung: ✕ = Nö, ♥ = will ich auch (gibt sofort ein Match)
function quickRow(d) {
  const r = el("div", "row");
  const th = el("div", "thumb");
  paint(th, d, "");
  const txt = el("button", "txt linkish");
  const sub = [courseOf(d), others().length > 1 ? "♥ " + likersOf(d.id).map(m => m.name).join(", ") : ""].filter(Boolean).join(" · ");
  txt.append(el("div", "t", d.name), el("div", "s", sub));
  txt.onclick = () => openDetail(d.id);
  const acts = el("div", "actions");
  const no = el("button", "btn mini ghost", "✕");
  no.setAttribute("aria-label", d.name + ": will ich nicht");
  no.onclick = () => vote(d.id, false);
  const yes = el("button", "btn mini", "♥");
  yes.setAttribute("aria-label", d.name + ": will ich auch");
  yes.onclick = () => vote(d.id, true);
  if (S.myVotes[d.id] === 0) acts.append(yes); else acts.append(no, yes);
  r.append(th, txt, acts);
  return r;
}
function renderMatches() {
  const list = $("#matchList");
  list.textContent = "";
  const both = S.dishes.filter(d => S.myVotes[d.id] === 1 && likersOf(d.id).length);
  const waiting = S.dishes.filter(d => !(d.id in S.myVotes) && likersOf(d.id).length);
  const onlyMe = S.dishes.filter(d => S.myVotes[d.id] === 1 && !likersOf(d.id).length);
  $("#matchCount").textContent = both.length || "";
  $("#essenCount").textContent = both.length || "";

  if (!others().length) {
    const n = el("div", "notice");
    n.append("Noch ist niemand außer dir in der Küche. ");
    const b = el("button", "btn mini", "Jemanden einladen");
    b.onclick = openRoom;
    n.appendChild(b);
    list.appendChild(n);
  }
  list.appendChild(el("div", "sectlabel", `Ihr wollt beide (${both.length})`));
  if (both.length) {
    both.forEach(d => {
      const who = others().length > 1 ? "Mit " + likersOf(d.id).map(m => m.name).join(", ") : [d.cuisine, d.mins && `ca. ${d.mins} Min.`].filter(Boolean).join(" · ");
      list.appendChild(dishRow(d, who || "Match", () => openDetail(d.id)));
    });
  } else {
    list.appendChild(el("div", "notice", "Noch kein Match. Weiterswipen!"));
  }
  // Was die anderen schon wollen: direkt hier mit ♥ oder ✕ entscheiden, ohne alles durchzuswipen
  if (waiting.length) {
    list.appendChild(el("div", "sectlabel", `${fansText(waiting)} will – du hast noch nicht entschieden (${waiting.length})`));
    waiting.forEach(d => list.appendChild(quickRow(d)));
  }
  const declined = S.dishes.filter(d => S.myVotes[d.id] === 0 && likersOf(d.id).length);
  if (declined.length) {
    const det = el("details", "panel");
    det.appendChild(el("summary", null, `${fansText(declined)} will, du hast „Nö“ gesagt (${declined.length})`));
    declined.forEach(d => det.appendChild(quickRow(d)));
    list.appendChild(det);
  }
  if (onlyMe.length) {
    list.appendChild(el("div", "sectlabel", `Nur du willst (${onlyMe.length})`));
    onlyMe.forEach(d => list.appendChild(dishRow(d, "Wartet auf ein zweites Herz", () => openDetail(d.id))));
  }
  const roundBox = el("div", "panel round");
  list.appendChild(roundBox);
  renderRoundBox(roundBox);
}

/* ---------- Neue Runde: Swipes und Matches für alle löschen ---------- */
function renderRoundBox(box) {
  box.textContent = "";
  box.appendChild(el("p", "small", "Neue Woche, neue Runde: Die Swipes und Matches von euch allen werden gelöscht, und ihr swipt wieder von vorn. Gerichte, Wünsche und Einkaufsliste bleiben."));
  const b = el("button", "btn ghost", "Neue Runde starten");
  b.onclick = () => {
    box.textContent = "";
    box.appendChild(el("p", "small", "Wirklich alle Swipes und Matches löschen?"));
    const row = el("div", "joinrow");
    const yes = el("button", "btn danger", "Ja, neue Runde");
    const no = el("button", "btn ghost", "Abbrechen");
    yes.onclick = async () => {
      yes.disabled = no.disabled = true;
      try {
        await room.set("meta", "round", { n: S.round + 1, at: Date.now(), by: S.uid });
        showTab("swipe");
      } catch (e) {
        console.error(e);
        toast("Das hat nicht geklappt. Versuch es nochmal.");
        renderRoundBox(box);
      }
    };
    no.onclick = () => renderRoundBox(box);
    row.append(yes, no);
    box.appendChild(row);
  };
  box.appendChild(b);
}

/* ---------- Einkaufsliste ---------- */
function shopRow(item) {
  const r = el("div", "row" + (item.done ? " done" : ""));
  const c = el("button", "check", item.done ? "✓" : "");
  c.setAttribute("aria-label", item.done ? "Wieder offen" : "Abhaken");
  c.onclick = () => room.update("shopping", item.id, { done: !item.done, doneBy: S.uid, doneAt: Date.now() })
    .catch(() => toast("Konnte nicht speichern"));
  const txt = el("div", "txt");
  const who = item.done
    ? (item.doneElsewhere || !item.doneBy ? "in der Einkaufs-App abgehakt" : `abgehakt von ${item.doneBy === S.uid ? "dir" : nameOf(item.doneBy)}`)
    : `${nameOf(item.by)}${item.from ? " · für " + item.from : ""}${item.extId ? ` · ↗ auch bei ${S.einkauf?.storeName || "Kaufland"}` : ""}`;
  txt.append(el("div", "t", item.text), el("div", "s", who));
  const del = el("button", "iconbtn", "✕");
  del.setAttribute("aria-label", "Eintrag löschen");
  del.onclick = () => room.remove("shopping", item.id).catch(() => toast("Löschen hat nicht geklappt"));
  r.append(c, txt, del);
  return r;
}
function renderShopping() {
  homeLater();
  const open = S.shopping.filter(i => !i.done), done = S.shopping.filter(i => i.done);
  $("#shopCount").textContent = open.length || "";
  const list = $("#shopList"), doneList = $("#shopDone");
  list.textContent = ""; doneList.textContent = "";
  if (!S.shopping.length) {
    list.appendChild(el("div", "notice", "Die Einkaufsliste ist leer. Trag oben ein, was fehlt. Ihr seht beide sofort alle Änderungen."));
  }
  open.forEach(i => list.appendChild(shopRow(i)));
  if (done.length) {
    const head = el("div", "toolbar");
    head.style.alignItems = "center";
    const lbl = el("div", "sectlabel", `Erledigt (${done.length})`);
    lbl.style.flex = "1";
    const clear = el("button", "btn mini ghost", "Erledigte löschen");
    clear.onclick = () => room.replace("shopping", done.map(i => i.id), []).catch(() => toast("Löschen hat nicht geklappt"));
    head.append(lbl, clear);
    doneList.appendChild(head);
    done.forEach(i => doneList.appendChild(shopRow(i)));
  }
}
$("#shopForm").addEventListener("submit", async e => {
  e.preventDefault();
  const text = $("#shopText").value.trim();
  if (!text) return;
  $("#shopText").value = "";
  try { await room.add("shopping", { text, by: S.uid, at: Date.now(), done: false }); }
  catch { $("#shopText").value = text; toast("Konnte nicht speichern"); }
  $("#shopText").focus();
});
async function addIngredientsToShopping(d) {
  const lines = (d.ingredients || "").split("\n").map(x => x.trim()).filter(Boolean);
  const have = new Set(S.shopping.filter(i => !i.done).map(i => i.text.toLowerCase()));
  const now = Date.now();
  const items = lines.filter(l => !have.has(l.toLowerCase()))
    .map((text, i) => ({ text, by: S.uid, at: now + i, done: false, from: d.name }));
  if (!items.length) { toast("Steht schon alles auf der Liste"); return; }
  try { await room.addMany("shopping", items); toast(`${items.length} Zutaten auf der Einkaufsliste`); }
  catch { toast("Konnte nicht speichern"); }
}

/* ---------- Gerichte-Liste ---------- */
function renderDishes() {
  const q = $("#dishSearch").value.trim().toLowerCase();
  const list = $("#dishList");
  list.textContent = "";
  const items = S.dishes.filter(d => !q || (d.name + " " + (d.cuisine || "")).toLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
  if (!items.length) {
    list.appendChild(el("div", "notice", q ? "Nichts gefunden." : "Noch keine Gerichte. Tipp auf „+ Neu“."));
    return;
  }
  items.forEach(d => {
    const v = S.myVotes[d.id];
    const mine = v === 1 ? "♥ von dir" : v === 0 ? "✕ von dir" : "noch nicht geswipt";
    const sub = [d.cuisine, mine].filter(Boolean).join(" · ");
    list.appendChild(dishRow(d, sub, () => openDetail(d.id)));
  });
}
$("#dishSearch").addEventListener("input", renderDishes);
$("#newDishBtn").onclick = () => openForm();

/* ---------- Was kann ich mit meinen Zutaten kochen? ---------- */
const norm = s => (s || "").toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss");
// Grober Wortstamm, damit "Zwiebel" auch "Zwiebeln" findet und "Tomaten" auch "Tomate"
const stem = s => norm(s).trim().replace(/(en|n|e|s)$/, "");
$("#cookBtn").onclick = () => { $("#cookResults").textContent = ""; $("#cookDlg").showModal(); $("#cookText").focus(); };
$("#cookClose").onclick = () => $("#cookDlg").close();
$("#cookForm").addEventListener("submit", e => {
  e.preventDefault();
  const terms = $("#cookText").value.split(/[,;\n]+/).map(t => t.trim()).filter(t => t.length > 1);
  const out = $("#cookResults");
  out.textContent = "";
  if (!terms.length) { out.appendChild(el("p", "small", "Gib mindestens eine Zutat ein.")); return; }

  const hits = S.dishes.map(d => {
    const hay = norm(d.name + "\n" + (d.ingredients || ""));
    const found = terms.filter(t => hay.includes(stem(t)));
    const total = (d.ingredients || "").split("\n").filter(x => x.trim()).length;
    return { d, found, total };
  }).filter(h => h.found.length)
    .sort((a, b) => b.found.length - a.found.length || (a.total || 99) - (b.total || 99));

  out.appendChild(el("div", "sectlabel", `Aus euren Gerichten (${hits.length})`));
  if (!hits.length) out.appendChild(el("p", "small", "Keins eurer Gerichte enthält diese Zutaten. Schau auf Chefkoch."));
  hits.slice(0, 15).forEach(h => {
    const sub = `${h.found.length} von ${terms.length} Zutaten: ${h.found.join(", ")}`;
    out.appendChild(dishRow(h.d, sub, () => { $("#cookDlg").close(); openDetail(h.d.id); }));
  });

  const q = terms.map(t => encodeURIComponent(t)).join("+");
  const a = el("a", "ext-link", "Rezepte mit diesen Zutaten auf Chefkoch.de ↗");
  a.href = `https://www.chefkoch.de/rs/s0/${q}/Rezepte.html`;
  a.target = "_blank"; a.rel = "noopener";
  out.appendChild(a);

  if (store.suggestRecipes) {
    const box = el("div", "stack");
    out.appendChild(el("div", "sectlabel", "Neue Ideen von der KI"));
    out.appendChild(box);
    const b = el("button", "btn", "✨ Rezepte erfinden lassen");
    b.type = "button";
    b.onclick = () => askAi(box, terms);
    box.appendChild(b);
  }
});

let aiBusy = false;
async function askAi(box, terms) {
  if (aiBusy) return;
  aiBusy = true;
  box.textContent = "";
  box.appendChild(el("p", "small", "Die KI überlegt sich Rezepte … das dauert ein paar Sekunden."));
  const known = S.dishes.map(d => d.name).slice(0, 80).join(", ");
  const prompt = [
    "Du bist ein Koch für eine deutsche Haushalts-App. Antworte auf Deutsch.",
    `Vorhandene Zutaten: ${terms.join(", ")}.`,
    "Schlage 3 unterschiedliche, alltagstaugliche Gerichte vor, die vor allem diese Zutaten verwenden.",
    "Grundzutaten wie Salz, Pfeffer, Öl, Butter, Mehl, Zucker, Gewürze und Wasser darf man voraussetzen.",
    "Alles, was darüber hinaus gekauft werden müsste, gehört in 'missing' (möglichst wenig, gern leer).",
    "'ingredients' enthält alle Zutaten mit Mengen für 2 Personen, 'steps' kurze Arbeitsschritte, 'mins' die Gesamtzeit in Minuten,",
    "'description' einen Satz, warum das Gericht gut passt.",
    `Diese Gerichte kennen wir schon, schlage bitte etwas anderes vor: ${known}.`
  ].join("\n");
  try {
    const { recipes = [] } = await store.suggestRecipes(prompt);
    box.textContent = "";
    if (!recipes.length) throw new Error("leer");
    recipes.forEach(r => box.appendChild(aiCard(r)));
    const again = el("button", "btn ghost", "Andere Vorschläge");
    again.type = "button";
    again.onclick = () => askAi(box, terms);
    box.appendChild(again);
  } catch (e) {
    console.error(e);
    box.textContent = "";
    const msg = String(e?.code || "") + " " + String(e?.message || e);
    box.appendChild(el("p", "notice", /api-not-enabled|requires the Firebase AI API|PERMISSION_DENIED|403/i.test(msg)
      ? "Die KI ist im Firebase-Projekt noch nicht eingeschaltet."
      : /quota|429|RESOURCE_EXHAUSTED/i.test(msg)
        ? "Das kostenlose KI-Kontingent ist gerade aufgebraucht. Versuch es später nochmal."
        : "Die KI hat gerade nicht geantwortet. Versuch es nochmal."));
    const retry = el("button", "btn ghost", "Nochmal versuchen");
    retry.type = "button";
    retry.onclick = () => askAi(box, terms);
    box.appendChild(retry);
  }
  aiBusy = false;
}

function aiCard(r) {
  const card = el("div", "panel");
  card.appendChild(el("h3", null, r.name || "Rezeptidee"));
  const meta = el("div", "meta");
  if (r.mins) meta.appendChild(el("span", "chip", `ca. ${r.mins} Min.`));
  meta.appendChild(el("span", "chip", r.missing?.length ? `${r.missing.length} Zutat${r.missing.length > 1 ? "en" : ""} fehlen` : "Alles da"));
  card.appendChild(meta);
  if (r.description) card.appendChild(el("p", "small", r.description));
  if (r.missing?.length) card.appendChild(el("p", "small", "Fehlt noch: " + r.missing.join(", ")));

  const det = el("details");
  det.appendChild(el("summary", null, "Rezept anzeigen"));
  det.appendChild(el("h3", null, "Zutaten"));
  const ul = el("ul"); (r.ingredients || []).forEach(x => ul.appendChild(el("li", null, x))); det.appendChild(ul);
  det.appendChild(el("h3", null, "Zubereitung"));
  const ol = el("ol"); (r.steps || []).forEach(x => ol.appendChild(el("li", null, x))); det.appendChild(ol);
  card.appendChild(det);

  const row = el("div", "sheet-actions");
  const save = el("button", "btn", "Zu unseren Gerichten");
  save.type = "button";
  save.onclick = async () => {
    save.disabled = true;
    try {
      await room.add("dishes", {
        name: (r.name || "Rezeptidee").slice(0, 60), emoji: "✨", cuisine: "KI-Idee", course: "Hauptgericht",
        mins: Number(r.mins) || null, ingredients: (r.ingredients || []).join("\n"), steps: (r.steps || []).join("\n"),
        link: "", image: null, createdAt: Date.now(), updatedAt: Date.now(), createdBy: S.uid
      });
      save.textContent = "Gespeichert ✓";
      toast("Gericht ist im Stapel");
    } catch { save.disabled = false; toast("Konnte nicht speichern"); }
  };
  row.appendChild(save);
  if (r.missing?.length) {
    const shop = el("button", "btn ghost", "Fehlendes auf die Einkaufsliste");
    shop.type = "button";
    shop.onclick = async () => {
      shop.disabled = true;
      const now = Date.now();
      try {
        await room.addMany("shopping", r.missing.map((text, i) => ({ text, by: S.uid, at: now + i, done: false, from: r.name })));
        shop.textContent = "Auf der Liste ✓";
      } catch { shop.disabled = false; toast("Konnte nicht speichern"); }
    };
    row.appendChild(shop);
  }
  card.appendChild(row);
  return card;
}

/* ---------- Detailansicht ---------- */
let detailId = null;
function openDetail(id) {
  const d = S.dishes.find(x => x.id === id);
  if (!d) return;
  detailId = id;
  paint($("#detailPic"), d);
  $("#detailName").textContent = d.name;
  $("#detailMeta").replaceWith(Object.assign(metaChips(d), { id: "detailMeta" }));

  const votes = [];
  const mv = S.myVotes[id];
  votes.push(`Du: ${mv === 1 ? "♥" : mv === 0 ? "✕" : "–"}`);
  others().forEach(m => {
    const ov = m.votes?.[id];
    // Stimmen der anderen erst zeigen, wenn du selbst geswipt hast
    const shown = inRound(m) ? ov : undefined;
    votes.push(`${m.name}: ${mv === undefined ? "?" : shown === 1 ? "♥" : shown === 0 ? "✕" : "–"}`);
  });
  $("#detailVotes").textContent = votes.join("   ");

  const r = $("#detailRecipe");
  r.textContent = "";
  const lines = s => (s || "").split("\n").map(x => x.trim()).filter(Boolean);
  const ing = lines(d.ingredients), steps = lines(d.steps);
  if (ing.length) {
    r.appendChild(el("h3", null, "Zutaten"));
    const ul = el("ul"); ing.forEach(x => ul.appendChild(el("li", null, x))); r.appendChild(ul);
  }
  if (steps.length) {
    r.appendChild(el("h3", null, "Zubereitung"));
    const ol = el("ol"); steps.forEach(x => ol.appendChild(el("li", null, x))); r.appendChild(ol);
  }
  if (d.link && /^https?:\/\//i.test(d.link)) {
    const a = el("a", "recipe-link", "Rezept öffnen ↗");
    a.href = d.link; a.target = "_blank"; a.rel = "noopener";
    r.appendChild(a);
  }
  if (!ing.length && !steps.length && !d.link) r.appendChild(el("p", "small", "Noch kein Rezept hinterlegt. Über „Bearbeiten“ kannst du eins eintragen."));
  if (d.createdBy && S.members.length > 1) r.appendChild(el("p", "small", `Angelegt von ${nameOf(d.createdBy)}`));
  $("#detailShop").hidden = !ing.length;
  $("#detailShop").onclick = () => addIngredientsToShopping(d);
  $("#detailDlg").showModal();
}
$("#detailClose").onclick = () => $("#detailDlg").close();
$("#detailEdit").onclick = () => { $("#detailDlg").close(); openForm(detailId); };

/* ---------- Gericht anlegen / bearbeiten ---------- */
let formId = null, formImage = null, fromWish = null;
function openForm(id = null, preset = {}) {
  formId = id;
  const d = id ? S.dishes.find(x => x.id === id) : { ...preset };
  formImage = d.image || null;
  $("#formTitle").textContent = id ? "Gericht bearbeiten" : "Neues Gericht";
  $("#dishName").value = d.name || "";
  $("#dishEmoji").value = d.emoji || "";
  $("#dishCuisine").value = d.cuisine || "";
  $("#dishCourse").value = d.course || "";
  $("#dishMins").value = d.mins || "";
  $("#dishIngredients").value = d.ingredients || "";
  $("#dishSteps").value = d.steps || "";
  $("#dishLink").value = d.link || "";
  $("#dishPhoto").value = "";
  $("#formError").textContent = "";
  resetDeleteBtn();
  $("#formDelete").hidden = !id;
  updatePreview();
  $("#formDlg").showModal();
}
function updatePreview() {
  paint($("#photoPreview"), {
    image: formImage, emoji: $("#dishEmoji").value.trim() || "🍽️",
    cuisine: $("#dishCuisine").value, name: $("#dishName").value
  }, "");
  $("#photoRemove").hidden = !formImage;
}
["#dishEmoji", "#dishCuisine"].forEach(s => $(s).addEventListener("input", updatePreview));
$("#photoRemove").onclick = () => { formImage = null; updatePreview(); };
$("#dishPhoto").addEventListener("change", async e => {
  const f = e.target.files[0];
  if (!f) return;
  $("#formError").textContent = "";
  $("#formSave").disabled = true;
  try {
    formImage = await compressImage(f);
    updatePreview();
  } catch (err) {
    console.error(err);
    $("#formError").textContent = "Dieses Bild konnte nicht gelesen werden. Versuch ein JPG oder PNG.";
  }
  $("#formSave").disabled = false;
});
$("#formCancel").onclick = () => $("#formDlg").close();
$("#dishForm").addEventListener("submit", async e => {
  e.preventDefault();
  const name = $("#dishName").value.trim();
  if (!name) { $("#formError").textContent = "Bitte gib einen Namen ein."; return; }
  const data = {
    name,
    emoji: $("#dishEmoji").value.trim() || "🍽️",
    cuisine: $("#dishCuisine").value.trim(),
    course: $("#dishCourse").value.trim(),
    mins: Number($("#dishMins").value) || null,
    ingredients: $("#dishIngredients").value.trim(),
    steps: $("#dishSteps").value.trim(),
    link: $("#dishLink").value.trim(),
    image: formImage || null,
    updatedAt: Date.now()
  };
  $("#formSave").disabled = true;
  try {
    if (formId) {
      await room.update("dishes", formId, data);
      toast("Gespeichert");
    } else {
      await room.add("dishes", { ...data, createdAt: Date.now(), createdBy: S.uid });
      toast("Gericht ist im Stapel");
      if (fromWish) { await room.remove("wishes", fromWish).catch(() => {}); }
    }
    fromWish = null;
    $("#formDlg").close();
  } catch (err) {
    console.error(err);
    $("#formError").textContent = hasFirebase
      ? "Speichern hat nicht geklappt. Ist das Foto vielleicht sehr groß? Versuch es nochmal."
      : "Speichern hat nicht geklappt. Im Demo-Modus ist der Speicher für Fotos knapp.";
  }
  $("#formSave").disabled = false;
});
function resetDeleteBtn() {
  const b = $("#formDelete");
  b.textContent = "Löschen";
  b.dataset.armed = "";
}
$("#formDelete").onclick = async () => {
  const b = $("#formDelete");
  if (!b.dataset.armed) { b.dataset.armed = "1"; b.textContent = "Wirklich löschen?"; return; }
  try {
    await room.remove("dishes", formId);
    delete S.myVotes[formId];
    saveMe();
    toast("Gericht gelöscht");
    $("#formDlg").close();
  } catch { $("#formError").textContent = "Löschen hat nicht geklappt."; }
};

// Fotos verkleinern, damit sie in die Datenbank passen (max. ca. 600 KB)
function compressImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      let side = 1100;
      for (let tries = 0; tries < 6; tries++) {
        const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement("canvas");
        c.width = Math.round(img.naturalWidth * scale);
        c.height = Math.round(img.naturalHeight * scale);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        for (const q of [0.82, 0.72, 0.62]) {
          const out = c.toDataURL("image/jpeg", q);
          if (out.length < 600_000) return resolve(out);
        }
        side = Math.round(side * 0.75);
      }
      reject(new Error("Bild zu groß"));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Bild nicht lesbar")); };
    img.src = url;
  });
}

/* ---------- Wünsche (Freitext) ---------- */
function renderWishes() {
  const box = $("#wishList");
  box.textContent = "";
  $("#wishCount").textContent = S.wishes.length || "";
  if (!S.wishes.length) {
    box.appendChild(el("div", "notice", "Noch keine Wünsche. Schreib oben rein, worauf du Lust hast, auch wenn es nicht im Stapel ist."));
    return;
  }
  S.wishes.forEach(w => {
    const r = el("div", "row");
    const txt = el("div", "txt");
    txt.append(el("div", "t", w.text), el("div", "s", `${nameOf(w.by)} · ${fmtDate(w.at)}`));
    const actions = el("div", "actions");
    const add = el("button", "btn mini ghost", "Zum Stapel");
    add.title = "Als Gericht zum Swipen anlegen";
    add.onclick = () => { fromWish = w.id; openForm(null, { name: w.text.slice(0, 60) }); };
    const del = el("button", "iconbtn", "🗑");
    del.setAttribute("aria-label", "Wunsch löschen");
    del.onclick = async () => {
      if (!del.dataset.armed) { del.dataset.armed = "1"; del.textContent = "Löschen?"; del.classList.add("btn", "mini", "danger"); return; }
      try { await room.remove("wishes", w.id); } catch { toast("Löschen hat nicht geklappt"); }
    };
    actions.append(add, del);
    r.append(txt, actions);
    box.appendChild(r);
  });
}
$("#wishForm").addEventListener("submit", async e => {
  e.preventDefault();
  const text = $("#wishText").value.trim();
  if (!text) return;
  $("#wishText").value = "";
  try {
    await room.add("wishes", { text, by: S.uid, at: Date.now() });
    toast("Wunsch eingetragen");
  } catch {
    $("#wishText").value = text;
    toast("Konnte nicht speichern");
  }
});

/* ---------- Küche / Einstellungen ---------- */
function inviteUrl() {
  return location.origin + location.pathname + "?k=" + S.code;
}
function openRoom() {
  const list = $("#memberList");
  list.textContent = "";
  S.members.forEach(m => {
    const r = el("div", "row");
    const swiped = Object.keys(m.votes || {}).length;
    const txt = el("div", "txt");
    txt.append(el("div", "t", m.id === S.uid ? `${m.name} (du)` : m.name), el("div", "s", `${swiped} von ${S.dishes.length} geswipt`));
    r.append(avatar(m), txt);
    list.appendChild(r);
  });
  $("#inviteLink").value = inviteUrl();
  $("#roomCode").textContent = S.code;
  $("#nameEdit").value = S.name;
  $("#modeLine").textContent = hasFirebase ? "" : "Demo-Modus: Daten bleiben nur auf diesem Gerät, bis Firebase eingerichtet ist.";
  renderResetBox();
  renderListBox();
  renderPushBox();
  renderLinkBox();
  $("#roomDlg").showModal();
}

/* ---------- Verbindung zur Einkaufs-App ---------- */
function renderLinkBox() {
  const box = $("#linkBox");
  if (!box || box.dataset.busy) return;
  box.textContent = "";
  const st = S.einkauf;
  if (!store.pushToken) { // Demo-Modus ohne Firebase
    box.appendChild(el("p", "small", "Nur mit Firebase verfügbar."));
    return;
  }
  if (st?.connected) {
    box.appendChild(el("p", "small", `✓ Verbunden: Neue Einträge landen automatisch auf der ${st.storeName || "Kaufland"}-Liste der Einkaufs-App. Abhaken wird in beide Richtungen übernommen.`));
    const b = el("button", "btn ghost", "Verbindung trennen");
    b.onclick = () => {
      if (!b.dataset.armed) { b.dataset.armed = "1"; b.textContent = "Wirklich trennen?"; return; }
      sendLink("");
    };
    box.appendChild(b);
  } else {
    box.appendChild(el("p", "small", "Gib den Code deiner Einkaufs-App ein (dort unter ⚙ → Code). Dann landet alles, was hier auf die Einkaufsliste kommt, auch auf der Kaufland-Liste. Der Code wird nur auf dem Server gespeichert, nicht auf den anderen Handys."));
    const row = el("div", "joinrow");
    const inp = el("input"); inp.id = "linkCode"; inp.maxLength = 40; inp.placeholder = "Code der Einkaufs-App";
    inp.autocomplete = "off"; inp.setAttribute("autocapitalize", "off"); inp.spellcheck = false;
    const b = el("button", "btn", "Verbinden");
    b.onclick = () => { if (inp.value.trim()) sendLink(inp.value.trim()); };
    row.append(inp, b);
    box.appendChild(row);
  }
  if (st?.error) box.appendChild(el("p", "error", st.error));
}
async function sendLink(house) {
  const box = $("#linkBox");
  box.dataset.busy = "1";
  box.textContent = "";
  box.appendChild(el("p", "small", house ? "Verbinde …" : "Trenne …"));
  try {
    await room.add("linkRequests", { house, by: S.uid, at: Date.now() });
  } catch { toast("Das hat nicht geklappt"); }
  // Der Server antwortet über meta/einkauf; spätestens nach 20 s wieder bedienbar
  setTimeout(() => { delete box.dataset.busy; renderLinkBox(); }, 20000);
  const was = S.einkauf?.at || 0;
  const check = setInterval(() => {
    if ((S.einkauf?.at || 0) > was) { clearInterval(check); delete box.dataset.busy; renderLinkBox(); }
  }, 500);
  setTimeout(() => clearInterval(check), 20000);
}

// Alte Beispielgerichte gegen die aktuelle Startliste tauschen. Selbst angelegte oder
// bearbeitete Gerichte (mit Foto oder Rezept) bleiben erhalten.
function listUpdate() {
  const remove = S.dishes.filter(d => !d.starter &&
    OLD_STARTER_NAMES.has(d.name) && !d.image && !d.ingredients && !d.steps && !d.link);
  const removeIds = new Set(remove.map(d => d.id));
  const keptNames = new Set(S.dishes.filter(d => !removeIds.has(d.id)).map(d => d.name.toLowerCase()));
  const add = STARTER_DISHES.filter(d => !keptNames.has(d.name.toLowerCase()));
  return { remove, add };
}
function renderListBox(box = $("#listBox")) {
  box.textContent = "";
  box.dataset.confirming = "";
  const { remove, add } = listUpdate();
  // Nur anbieten, solange noch alte Beispielgerichte da sind
  const current = !remove.length;
  if (box.id === "listNotice") box.hidden = current || !S.dishes.length;
  if (current) return;
  box.appendChild(el("p", "small", `Es gibt eine neue Gerichteliste mit ${STARTER_DISHES.length} Gerichten.`));
  const b = el("button", "btn", "Neue Gerichteliste übernehmen");
  b.onclick = () => {
    box.textContent = "";
    box.dataset.confirming = "1";
    box.appendChild(el("p", "small",
      `${remove.length} alte Beispielgerichte werden entfernt, ${add.length} Gerichte kommen dazu. Eure eigenen Gerichte und Wünsche bleiben.`));
    const row = el("div", "joinrow");
    const yes = el("button", "btn", "Übernehmen");
    const no = el("button", "btn ghost", "Abbrechen");
    yes.onclick = async () => {
      yes.disabled = no.disabled = true;
      try {
        const now = Date.now();
        await room.replace("dishes", remove.map(d => d.id),
          add.map((d, i) => ({ ...d, starter: true, createdAt: now + i, createdBy: S.uid })));
        remove.forEach(d => { delete S.myVotes[d.id]; });
        saveMe();
        renderListBox(box);
        $("#roomDlg").close();
        showTab("swipe");
        toast("Neue Gerichte sind da!");
      } catch (e) {
        console.error(e);
        yes.disabled = no.disabled = false;
        toast("Das hat nicht geklappt. Versuch es nochmal.");
      }
    };
    no.onclick = () => renderListBox(box);
    row.append(yes, no);
    box.appendChild(row);
  };
  box.appendChild(b);
}
$("#peopleBtn").onclick = openRoom;
$("#roomClose").onclick = () => $("#roomDlg").close();
$("#inviteShare").onclick = async () => {
  const url = inviteUrl();
  if (navigator.share) {
    try { await navigator.share({ title: "Planer", text: "Komm in unseren Planer!", url }); return; } catch (e) { if (e.name === "AbortError") return; }
  }
  try { await navigator.clipboard.writeText(url); toast("Link kopiert"); }
  catch { $("#inviteLink").select(); toast("Link markiert, jetzt kopieren"); }
};
$("#nameSave").onclick = () => {
  const n = $("#nameEdit").value.trim();
  if (!n) return;
  S.name = n; ls.set("em.name", n); saveMe(); toast("Name geändert");
};
function renderResetBox() {
  const box = $("#resetBox");
  box.textContent = "";
  const b = el("button", "btn ghost", "Meine Swipes zurücksetzen");
  b.onclick = () => {
    box.textContent = "";
    box.appendChild(el("p", "small", "Alle deine Swipes löschen und neu anfangen?"));
    const row = el("div", "joinrow");
    const yes = el("button", "btn danger", "Ja, zurücksetzen");
    const no = el("button", "btn ghost", "Abbrechen");
    yes.onclick = () => {
      S.myVotes = {}; S.history = [];
      S.salt = String(Date.now()); ls.set("em.salt", S.salt);
      saveMe(); renderAll(); $("#roomDlg").close(); showTab("swipe"); toast("Neue Runde!");
    };
    no.onclick = renderResetBox;
    row.append(yes, no);
    box.appendChild(row);
  };
  box.appendChild(b);
}
$("#leaveBtn").onclick = () => {
  const b = $("#leaveBtn");
  if (!b.dataset.armed) { b.dataset.armed = "1"; b.textContent = "Wirklich verlassen?"; return; }
  b.dataset.armed = ""; b.textContent = "Küche verlassen";
  unsubs.forEach(u => u()); unsubs = [];
  ls.del("em.code");
  S.code = null; S.myVotes = {}; S.history = []; S.members = []; S.dishes = []; S.wishes = []; S.shopping = [];
  S.chores = []; S.cleaning = {}; S.todos = []; S.myTodos = [];
  S.round = 0; S.myRound = 0;
  $("#roomDlg").close();
  showSetup();
};

/* ---------- Tabs & Rendern ---------- */
// Unten 4 Reiter. „Essen“ umfasst Swipen, Matches und Gerichte (mit Wünschen), oben umschaltbar.
const ESSEN_VIEWS = ["swipe", "match", "dishes", "wish"];
function showTab(t) {
  if (t === "essen") t = ls.get("em.essenSub") || "swipe";
  const essen = ESSEN_VIEWS.includes(t);
  if (essen) ls.set("em.essenSub", t);
  document.querySelectorAll(".tabbar button").forEach(b => b.setAttribute("aria-selected", b.dataset.tab === (essen ? "essen" : t)));
  $("#essenSeg").hidden = !essen;
  const sub = t === "wish" ? "dishes" : t; // Wünsche gehören zu „Gerichte“
  document.querySelectorAll("#essenSeg button").forEach(b => b.setAttribute("aria-selected", b.dataset.sub === sub));
  for (const v of ["home", "swipe", "match", "dishes", "shop", "clean", "todo", "wish"]) $("#view-" + v).hidden = v !== t;
  if (t === "home") renderHome();
  ls.set("em.tab", t);
}
document.querySelectorAll(".tabbar button").forEach(b => b.onclick = () => showTab(b.dataset.tab));
document.querySelectorAll("#essenSeg button").forEach(b => b.onclick = () => showTab(b.dataset.sub));

function renderPeople() {
  const box = $("#avatars");
  box.textContent = "";
  const ms = S.members.length ? S.members : [{ id: S.uid, name: S.name }];
  ms.slice(0, 4).forEach(m => box.appendChild(avatar(m)));
}
function renderAll() {
  renderFilter();
  renderDeck();
  renderMatches();
  renderDishes();
  renderWishes();
  renderShopping();
  renderCleaning();
  renderTodos();
  renderPeople();
  if (!$("#listNotice").dataset.confirming) renderListBox($("#listNotice"));
  homeLater();
}

/* ---------- Heute: alles auf einen Blick ---------- */
let homeTimer = null;
function homeLater() { // nach Datenänderungen neu zeichnen, aber nur wenn sichtbar
  if ($("#view-home").hidden) return;
  clearTimeout(homeTimer);
  homeTimer = setTimeout(renderHome, 60);
}
function homeCard({ icon, title, num, lines = [], tab, hot }) {
  const c = el("button", "hcard" + (hot ? " hot" : ""));
  const head = el("div", "hhead");
  head.append(el("span", "hicon", icon), el("span", "htitle", title));
  if (num !== undefined && num !== null) head.appendChild(el("span", "hnum", String(num)));
  c.appendChild(head);
  lines.filter(Boolean).forEach(l => {
    const p = el("div", "hlist");
    if (typeof l === "string") p.textContent = l; else p.append(...l);
    c.appendChild(p);
  });
  c.onclick = () => showTab(tab);
  return c;
}
function renderHome() {
  if (!room) return;
  const box = $("#homeCards");
  box.textContent = "";
  const h = new Date().getHours();
  const hi = h < 11 ? "Guten Morgen" : h < 17 ? "Hallo" : "Guten Abend";
  box.appendChild(el("div", "hello", `${hi}, ${S.name || "du"}!`));
  box.appendChild(el("p", "small", new Date().toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" }) + ` · KW ${weekOf().week}`));

  // Putzen
  const wk = weekOf();
  const who = responsibleFor(S.cleaning, wk);
  const open = S.chores.filter(c => choreState(c, wk).state === "due");
  box.appendChild(homeCard({
    icon: "✧", tab: "clean", hot: who === S.uid && open.length,
    title: !who ? "Putzplan einrichten" : who === S.uid ? "Du bist mit Putzen dran" : `${memberName(who)} ist mit Putzen dran`,
    num: who ? open.length || "✓" : null,
    lines: [who ? (open.length ? "Offen: " + open.map(c => c.title).join(", ") : "Alles erledigt für diese Woche") : "Leg fest, wer in welchen Wochen dran ist"]
  }));

  // To-dos (meine + gemeinsame), Fälliges zuerst
  const today = todayKey();
  const mine = [...S.todos, ...S.myTodos].filter(t => !t.done && (t.for === S.uid || !t.for));
  const urgent = mine.filter(t => t.due && t.due <= today).sort((a, b) => a.due.localeCompare(b.due));
  const rest = mine.filter(t => !t.due || t.due > today);
  const todoLine = urgent.length
    ? urgent.slice(0, 3).flatMap((t, i) => [i ? ", " : "", t.due < today ? Object.assign(el("span", "late"), { textContent: t.text }) : t.text])
    : rest.slice(0, 3).map(t => t.text).join(", ") || "Nichts zu tun 🎉";
  box.appendChild(homeCard({
    icon: "✎", tab: "todo", hot: urgent.length, num: mine.length,
    title: urgent.length ? `${urgent.length} To-do${urgent.length > 1 ? "s" : ""} für heute` : "Deine To-dos",
    lines: [todoLine]
  }));

  // Essen
  const both = S.dishes.filter(d => S.myVotes[d.id] === 1 && likersOf(d.id).length);
  const left = S.dishes.filter(d => !(d.id in S.myVotes)).length;
  box.appendChild(homeCard({
    icon: "♥", tab: both.length ? "match" : "swipe", num: both.length,
    title: both.length ? "Eure Matches" : "Was essen wir?",
    lines: [
      both.length ? both.slice(0, 3).map(d => d.name).join(", ") + (both.length > 3 ? " …" : "") : "Noch keine Matches",
      left ? `Noch ${left} Gerichte zu swipen` : ""
    ]
  }));

  // Einkauf
  const shop = S.shopping.filter(i => !i.done);
  box.appendChild(homeCard({
    icon: "☑", tab: "shop", num: shop.length,
    title: "Einkaufsliste",
    lines: [shop.length ? shop.slice(0, 5).map(i => i.text).join(", ") + (shop.length > 5 ? " …" : "") : "Alles da"]
  }));
}

/* ---------- Putzplan ---------- */
const memberName = uid => uid ? (uid === S.uid ? "Du" : (S.members.find(m => m.id === uid)?.name || "Jemand")) : null;
// Ergebnis der letzten „nochmal erinnern“-Nachricht (vom Server in meta/remind_<uid>)
let remindPending = 0;
function remindInfo(who) {
  const r = S.remind, name = memberName(who);
  if (remindPending && !(r && r.at >= remindPending - 60000)) return "⏳ Wird verschickt …";
  remindPending = 0;
  if (!r || Date.now() - r.at > 7 * 864e5) return "";
  const when = new Date(r.at).toLocaleString("de-DE", { weekday: "short", hour: "2-digit", minute: "2-digit" });
  if (r.sent > 0) return `✅ Letzte Erinnerung (${when}) ist an ${name} rausgegangen.`;
  if (r.reason === "keine Benachrichtigungen erlaubt") return `⚠️ Letzte Erinnerung (${when}) kam nicht an: ${name} hat auf dem Handy keine Benachrichtigungen eingeschaltet.`;
  if (r.reason === "ausgeschaltet") return `⚠️ Letzte Erinnerung (${when}) kam nicht an: ${name} hat Putz-Benachrichtigungen ausgeschaltet.`;
  if (r.reason === "nichts offen") return `ℹ️ Letzte Erinnerung (${when}) war nicht nötig, es ist nichts mehr offen.`;
  if (r.failed) return `⚠️ Letzte Erinnerung (${when}) wurde von Google abgelehnt (${(r.errors || []).join(", ")}).`;
  return "";
}

function renderCleaning() {
  homeLater();
  if (!room) return;
  const wk = weekOf();
  const next = weekOf(Date.now() + 7 * 864e5);
  const who = responsibleFor(S.cleaning, wk);
  const whoNext = responsibleFor(S.cleaning, next);
  const states = S.chores.map(c => ({ c, ...choreState(c, wk) }));
  const now = states.filter(x => x.state === "due" || x.state === "done");
  const open = states.filter(x => x.state === "due");
  const later = states.filter(x => x.state === "later" || x.state === "skipped")
    .sort((a, b) => (a.in || 0) - (b.in || 0));
  $("#cleanCount").textContent = who === S.uid && open.length ? open.length : "";

  // Wer ist dran?
  const card = $("#dutyCard");
  card.textContent = "";
  card.classList.toggle("mine", who === S.uid);
  card.appendChild(el("div", "kw", `KW ${wk.week} · ${wk.week % 2 ? "ungerade" : "gerade"} Woche`));
  if (!who) {
    card.appendChild(el("div", "who-big", "Noch nicht festgelegt, wer dran ist"));
    card.appendChild(el("p", "small", "Stell unten unter „Wer ist wann dran?“ ein, wer in geraden und ungeraden Wochen putzt."));
    $("#dutySetup").open = true;
  } else {
    card.appendChild(el("div", "who-big", who === S.uid ? "Du bist diese Woche dran" : `${memberName(who)} ist diese Woche dran`));
    card.appendChild(el("p", "small", open.length
      ? `Noch ${open.length} von ${now.length} Aufgaben offen.`
      : now.length ? "Alles erledigt 🎉" : "Diese Woche ist nichts fällig."));
    if (whoNext) card.appendChild(el("p", "small", `Nächste Woche: ${memberName(whoNext)}`));
    if (who !== S.uid && open.length && store.pushToken) {
      const b = el("button", "btn ghost", `🔔 ${memberName(who)} nochmal erinnern`);
      b.onclick = async () => {
        b.disabled = true;
        try {
          const at = Date.now();
          await room.add("pings", { to: who, by: S.uid, at, kind: "cleaning" });
          toast(`Erinnerung an ${memberName(who)} ist unterwegs`);
          remindPending = at;
          renderCleaning();
          setTimeout(() => { if (remindPending === at) { remindPending = 0; renderCleaning(); } }, 30000);
        } catch { toast("Konnte die Erinnerung nicht senden"); }
        setTimeout(() => { b.disabled = false; }, 5000);
      };
      card.appendChild(b);
      const info = remindInfo(who);
      if (info) card.appendChild(el("p", "small", info));
    }
  }

  // Diese Woche
  const list = $("#cleanNow");
  list.textContent = "";
  if (!S.chores.length) list.appendChild(el("div", "notice", "Noch keine Aufgaben. Leg unten die erste an, z. B. „Bad putzen“ jede Woche."));
  else if (!now.length) list.appendChild(el("div", "notice", "Diese Woche ist nichts fällig."));
  now.sort((a, b) => (a.state === "done") - (b.state === "done")).forEach(x => list.appendChild(choreRow(x, wk)));

  renderPrevWeek(wk);

  const ll = $("#cleanLater");
  ll.textContent = "";
  $("#cleanLaterLabel").hidden = !later.length;
  later.forEach(x => ll.appendChild(choreRow(x, wk)));

  // Wer ist wann dran?
  for (const [sel, key] of [["#dutyOdd", "odd"], ["#dutyEven", "even"]]) {
    const s = $(sel);
    if (document.activeElement === s) continue;
    s.textContent = "";
    s.appendChild(new Option("– niemand –", ""));
    S.members.forEach(m => s.appendChild(new Option(m.id === S.uid ? `${m.name} (du)` : m.name, m.id)));
    s.value = S.cleaning[key] || "";
  }
}
// Verlauf: wer war in den letzten Wochen dran und welche Aufgaben standen an.
// Gespeichert vom Server in cleanhist/<Woche>. Für die Woche vor dem Start des Verlaufs
// wird der Stand aus lastDone/prevDone geschätzt.
const HIST_STEP = 4;
let histShown = HIST_STEP;
function estimatePrevWeek(wk) {
  const prev = weekOf(wk.monday - 7 * 864e5 + 864e5 / 2);
  const chores = S.chores
    .filter(c => (c.createdAt || 0) < wk.monday)
    .filter(c => c.every || !(c.postponedAt >= wk.monday))
    .map(c => {
      let asOf = c;
      if (c.lastDone && weekOf(c.lastDone).key === wk.key) asOf = { ...asOf, lastDone: c.prevDone ?? null, doneBy: c.prevDoneBy ?? null };
      if (c.every && c.postponedAt >= wk.monday) asOf = { ...asOf, postpone: null, skipWeek: null };
      const st = choreState(asOf, prev).state;
      return { title: c.title, state: st, doneBy: st === "done" ? asOf.doneBy : null };
    })
    .filter(x => x.state === "due" || x.state === "done" || x.state === "skipped");
  return { week: prev.key, kw: prev.week, who: responsibleFor(S.cleaning, prev), chores, estimated: true };
}
function renderPrevWeek(wk) {
  const weeks = (S.cleanHist || []).filter(h => h.week < wk.key).sort((a, b) => b.week.localeCompare(a.week));
  const prevKey = weekOf(wk.monday - 7 * 864e5 + 864e5 / 2).key;
  if (!weeks.some(h => h.week === prevKey)) {
    // letzte Woche immer zeigen (geschätzt), sobald es Aufgaben oder eine Einteilung gibt
    const est = estimatePrevWeek(wk);
    if (est.chores.length || est.who || S.chores.length) weeks.unshift(est);
  }
  const box = $("#cleanPrev");
  box.hidden = !weeks.length;
  if (!weeks.length) return;
  $("#cleanPrevSum").textContent = "Letzte Wochen";
  const list = $("#cleanPrevList");
  list.textContent = "";
  weeks.slice(0, histShown).forEach(h => {
    const wkBox = el("div", "histweek");
    const head = el("div", "histhead");
    const label = (h.week === prevKey ? "Letzte Woche · " : "") + `KW ${h.kw}`;
    head.append(el("strong", null, label), el("span", null, h.who ? (h.who === S.uid ? "du" : memberName(h.who)) : "niemand eingeteilt"));
    wkBox.appendChild(head);
    if (!h.chores.length) wkBox.appendChild(el("div", "s", "Nichts eingetragen"));
    h.chores.forEach(c => {
      const line = el("div", "histline");
      line.appendChild(el("span", null, c.title));
      const tag = c.state === "done" ? `✓ ${c.doneBy === S.uid ? "du" : memberName(c.doneBy)}` : c.state === "skipped" ? "verschoben" : "";
      if (tag) line.appendChild(el("span", "histtag " + c.state, tag));
      wkBox.appendChild(line);
    });
    list.appendChild(wkBox);
  });
  if (weeks.length > histShown) {
    const more = el("button", "btn ghost mini", "Ältere Wochen anzeigen");
    more.onclick = () => { histShown += HIST_STEP; renderPrevWeek(wk); };
    list.appendChild(more);
  }
}

function choreRow(x, wk) {
  const { c, state } = x;
  const r = el("div", "row" + (state === "done" ? " done" : ""));
  if (state === "due" || state === "done") {
    const chk = el("button", "check", state === "done" ? "✓" : "");
    chk.setAttribute("aria-label", state === "done" ? "Wieder offen" : "Erledigt");
    chk.onclick = () => {
      const data = state === "done"
        ? { lastDone: c.prevDone ?? null, doneBy: c.prevDoneBy ?? null }
        : { lastDone: Date.now(), doneBy: S.uid, prevDone: c.lastDone ?? null, prevDoneBy: c.doneBy ?? null };
      room.update("chores", c.id, data).catch(() => toast("Konnte nicht speichern"));
    };
    r.appendChild(chk);
  }
  const txt = el("button", "txt");
  txt.style.cssText = "border:0;background:none;text-align:left;color:inherit;padding:0;cursor:pointer;font:inherit";
  let sub = rhythmText(c.every);
  if (state === "done") sub += ` · erledigt von ${memberName(c.doneBy) === "Du" ? "dir" : memberName(c.doneBy)}`;
  else if (c.lastDone && c.every) sub += ` · zuletzt ${fmtDate(c.lastDone)}`;
  if (state === "skipped") sub = (c.every ? sub : "einmalig") + " · verschoben";
  txt.append(el("div", "t", c.title), el("div", "s", sub));
  txt.onclick = () => openChore(c);
  r.appendChild(txt);
  if (state === "later" || state === "skipped") r.appendChild(el("span", "later-in", x.in === 1 ? "nächste Woche" : `in ${x.in} Wochen`));
  if (state === "due") {
    const skip = el("button", "iconbtn", "⏭");
    skip.title = "Verschieben";
    skip.setAttribute("aria-label", "Auf eine spätere Woche verschieben");
    skip.onclick = () => showPostpone(r, c, wk);
    r.appendChild(skip);
  }
  if (state === "skipped") {
    const back = el("button", "iconbtn", "↩");
    back.title = "Doch diese Woche";
    back.setAttribute("aria-label", "Doch diese Woche erledigen");
    back.onclick = () => room.update("chores", c.id, c.every ? { skipWeek: null, postpone: null } : { week: wk.key })
      .catch(() => toast("Konnte nicht speichern"));
    r.appendChild(back);
  }
  return r;
}
// Auswahl, um wie viele Wochen eine fällige Aufgabe verschoben wird
function showPostpone(r, c, wk) {
  r.textContent = "";
  const head = el("div", "txt");
  head.appendChild(el("div", "t", `„${c.title}“ verschieben auf …`));
  r.appendChild(head);
  const acts = el("div", "postpone");
  [[1, "nächste Woche"], [2, "in 2 Wochen"], [3, "in 3 Wochen"], [4, "in 4 Wochen"]].forEach(([n, label]) => {
    const target = weekPlus(n, wk);
    const b = el("button", "btn mini", `${label} (KW ${Number(target.split("-W")[1])})`);
    b.onclick = () => room.update("chores", c.id, c.every ? { postpone: target, skipWeek: null, postponedAt: Date.now() } : { week: target, postponedAt: Date.now() })
      .then(() => toast(`„${c.title}“ verschoben`))
      .catch(() => { toast("Konnte nicht speichern"); renderCleaning(); });
    acts.appendChild(b);
  });
  const cancel = el("button", "btn mini ghost", "Abbrechen");
  cancel.onclick = () => renderCleaning();
  acts.appendChild(cancel);
  r.appendChild(acts);
}
$("#choreForm").addEventListener("submit", async e => {
  e.preventDefault();
  const title = $("#choreTitle").value.trim();
  if (!title) return;
  const every = Number($("#choreEvery").value);
  $("#choreTitle").value = "";
  try {
    await room.add("chores", {
      title, every, week: every ? null : weekOf().key, lastDone: null, doneBy: null,
      skipWeek: null, createdAt: Date.now(), createdBy: S.uid
    });
  } catch { $("#choreTitle").value = title; toast("Konnte nicht speichern"); }
});
for (const [sel, key] of [["#dutyOdd", "odd"], ["#dutyEven", "even"]]) {
  $(sel).addEventListener("change", e => {
    room.set("cleaning", "config", { odd: S.cleaning.odd || null, even: S.cleaning.even || null, [key]: e.target.value || null })
      .catch(() => toast("Konnte nicht speichern"));
  });
}
let choreId = null;
function openChore(c) {
  choreId = c.id;
  $("#choreEditTitle").value = c.title;
  $("#choreEditEvery").value = String(c.every || 0);
  $("#choreEditInfo").textContent = c.lastDone
    ? `Zuletzt erledigt am ${fmtDate(c.lastDone)} von ${memberName(c.doneBy) === "Du" ? "dir" : memberName(c.doneBy)}.`
    : "Noch nie erledigt.";
  const del = $("#choreDelete");
  del.textContent = "Löschen"; del.dataset.armed = "";
  $("#choreDlg").showModal();
}
$("#choreCancel").onclick = () => $("#choreDlg").close();
$("#choreEditForm").addEventListener("submit", async e => {
  e.preventDefault();
  const every = Number($("#choreEditEvery").value);
  const c = S.chores.find(x => x.id === choreId);
  try {
    await room.update("chores", choreId, {
      title: $("#choreEditTitle").value.trim() || c.title, every,
      week: every ? null : (c.week || weekOf().key)
    });
    $("#choreDlg").close();
  } catch { toast("Konnte nicht speichern"); }
});
$("#choreDelete").onclick = async () => {
  const b = $("#choreDelete");
  if (!b.dataset.armed) { b.dataset.armed = "1"; b.textContent = "Wirklich löschen?"; return; }
  try { await room.remove("chores", choreId); $("#choreDlg").close(); } catch { toast("Löschen hat nicht geklappt"); }
};

/* ---------- To-dos ---------- */
// Gemeinsam sichtbare To-dos liegen in "todos" (for: null = uns beide, sonst die Person),
// private nur unter private/<eigene id>/todos, das kann das Handy des anderen gar nicht lesen.
const privateTodos = () => `private/${S.uid}/todos`;
const todoCol = t => t.priv ? privateTodos() : "todos";
let todoFilter = ls.get("em.todoFilter") || "alle";
const todayKey = () => new Date().toLocaleDateString("sv-SE"); // JJJJ-MM-TT
function fmtDue(key) {
  const d = new Date(key + "T12:00:00");
  const diff = Math.round((new Date(key) - new Date(todayKey())) / 864e5);
  if (diff === 0) return "heute";
  if (diff === 1) return "morgen";
  return "bis " + d.toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "numeric" });
}
// Wiederkehrende To-dos: "d3" = alle 3 Tage, "w2" = alle 2 Wochen, "m1" = jeden Monat
const REPEAT_TEXT = { d1: "jeden Tag", d3: "alle 3 Tage", w1: "jede Woche", w2: "alle 2 Wochen", m1: "jeden Monat" };
function addInterval(key, rep) {
  const d = new Date(key + "T12:00:00");
  const n = Number(rep.slice(1));
  if (rep[0] === "d") d.setDate(d.getDate() + n);
  else if (rep[0] === "w") d.setDate(d.getDate() + 7 * n);
  else d.setMonth(d.getMonth() + n);
  return d.toLocaleDateString("sv-SE");
}
function nextDue(t) {
  let next = addInterval(t.due || todayKey(), t.repeat);
  while (next <= todayKey()) next = addInterval(next, t.repeat); // überfällige springen in die Zukunft
  return next;
}
function renderTodos() {
  homeLater();
  if (!room) return;
  const all = [...S.todos, ...S.myTodos];
  const others_ = S.members.filter(m => m.id !== S.uid);

  // Für-wen-Auswahl im Formular
  const sel = $("#todoFor");
  if (document.activeElement !== sel) {
    const keep = sel.value;
    sel.textContent = "";
    sel.appendChild(new Option("👥 Uns beide", ""));
    sel.appendChild(new Option("🙋 Mich", S.uid));
    others_.forEach(m => sel.appendChild(new Option(`👤 ${m.name}`, m.id)));
    sel.value = [...sel.options].some(o => o.value === keep) ? keep : "";
  }
  $("#todoPrivWrap").hidden = sel.value !== S.uid;

  // Filter
  const filters = [["alle", "Alle"], ["mine", "Meine"], ...others_.map(m => [m.id, m.name]), ["shared", "Gemeinsam"]];
  if (!filters.some(f => f[0] === todoFilter)) todoFilter = "alle";
  const match = t => todoFilter === "alle" ? true
    : todoFilter === "mine" ? t.for === S.uid
      : todoFilter === "shared" ? !t.for
        : t.for === todoFilter;
  const bar = $("#todoFilter");
  bar.textContent = "";
  filters.forEach(([key, label]) => {
    const n = all.filter(t => !t.done).filter(t => key === "alle" || (key === "mine" ? t.for === S.uid : key === "shared" ? !t.for : t.for === key)).length;
    const b = el("button", "fchip", `${label} · ${n}`);
    b.setAttribute("aria-pressed", key === todoFilter);
    b.onclick = () => { todoFilter = key; ls.set("em.todoFilter", key); renderTodos(); };
    bar.appendChild(b);
  });

  const mineOpen = all.filter(t => !t.done && (t.for === S.uid || !t.for)).length;
  $("#todoCount").textContent = mineOpen || "";

  const shown = all.filter(match);
  const open = shown.filter(t => !t.done)
    .sort((a, b) => (a.due || "9999") .localeCompare(b.due || "9999") || a.at - b.at);
  const done = shown.filter(t => t.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));

  const list = $("#todoList");
  list.textContent = "";
  if (!open.length) list.appendChild(el("div", "notice", all.length ? "Hier ist alles erledigt 🎉" : "Noch keine To-dos. Trag oben das erste ein, für euch beide, für dich oder für deinen Schatz."));
  open.forEach(t => list.appendChild(todoRow(t)));

  const dl = $("#todoDone");
  dl.textContent = "";
  if (done.length) {
    const head = el("div", "toolbar");
    head.style.alignItems = "center";
    const lbl = el("div", "sectlabel", `Erledigt (${done.length})`);
    lbl.style.flex = "1";
    const clear = el("button", "btn mini ghost", "Erledigte löschen");
    clear.onclick = async () => {
      try {
        const shared = done.filter(t => !t.priv).map(t => t.id), priv = done.filter(t => t.priv).map(t => t.id);
        if (shared.length) await room.replace("todos", shared, []);
        if (priv.length) await room.replace(privateTodos(), priv, []);
      } catch { toast("Löschen hat nicht geklappt"); }
    };
    head.append(lbl, clear);
    dl.appendChild(head);
    done.slice(0, 30).forEach(t => dl.appendChild(todoRow(t)));
  }
}
function todoRow(t) {
  const r = el("div", "row" + (t.done ? " done" : ""));
  const c = el("button", "check", t.done ? "✓" : "");
  c.setAttribute("aria-label", t.done ? "Wieder offen" : "Erledigt");
  c.onclick = () => {
    if (t.repeat && !t.done) {
      // Wiederkehrend: nicht abhaken, sondern auf den nächsten Termin setzen
      const due = nextDue(t);
      room.update(todoCol(t), t.id, { due, lastDone: Date.now(), lastDoneBy: S.uid })
        .then(() => toast(`Erledigt ✓ Nächstes Mal ${fmtDue(due).replace(/^bis /, "am ")}`))
        .catch(() => toast("Konnte nicht speichern"));
      return;
    }
    room.update(todoCol(t), t.id, t.done
      ? { done: false, doneBy: null, doneAt: null }
      : { done: true, doneBy: S.uid, doneAt: Date.now() }).catch(() => toast("Konnte nicht speichern"));
  };
  const txt = el("div", "txt");
  const forLabel = !t.for ? "👥 Uns beide" : t.for === S.uid ? "🙋 Für dich" : `👤 Für ${memberName(t.for)}`;
  const parts = [forLabel];
  if (t.by && t.by !== S.uid) parts.push(`von ${memberName(t.by)}`);
  if (t.priv) parts.push("🔒 privat");
  if (t.repeat) parts.push(`🔁 ${REPEAT_TEXT[t.repeat] || "wiederkehrend"}`);
  if (t.repeat && t.lastDone) parts.push(`zuletzt ${fmtDate(t.lastDone)}${t.lastDoneBy && t.lastDoneBy !== S.uid ? " von " + memberName(t.lastDoneBy) : ""}`);
  if (t.done && t.doneBy) parts.push(`erledigt von ${t.doneBy === S.uid ? "dir" : memberName(t.doneBy)}`);
  txt.append(el("div", "t", t.text), el("div", "s", parts.join(" · ")));
  r.append(c, txt);
  if (t.due && !t.done) {
    const late = t.due < todayKey();
    r.appendChild(el("span", "due" + (late ? " late" : ""), late ? "überfällig" : fmtDue(t.due)));
  }
  const del = el("button", "iconbtn", "✕");
  del.setAttribute("aria-label", "To-do löschen");
  del.onclick = () => room.remove(todoCol(t), t.id).catch(() => toast("Löschen hat nicht geklappt"));
  r.appendChild(del);
  return r;
}
$("#todoFor").addEventListener("change", () => { $("#todoPrivWrap").hidden = $("#todoFor").value !== S.uid; });
$("#todoForm").addEventListener("submit", async e => {
  e.preventDefault();
  const text = $("#todoText").value.trim();
  if (!text) return;
  const forUid = $("#todoFor").value || null;
  const priv = forUid === S.uid && $("#todoPriv").checked;
  const repeat = $("#todoRepeat").value || null;
  // Wiederkehrende brauchen einen ersten Termin; ohne Angabe: heute
  const due = $("#todoDue").value || (repeat ? todayKey() : null);
  const data = { text, for: forUid, by: S.uid, at: Date.now(), due, repeat, done: false };
  $("#todoText").value = "";
  try {
    await room.add(priv ? privateTodos() : "todos", data);
    $("#todoDue").value = "";
    $("#todoRepeat").value = "";
    if (forUid && forUid !== S.uid) toast(`To-do für ${memberName(forUid)} angelegt`);
  } catch { $("#todoText").value = text; toast("Konnte nicht speichern"); }
});
$("#wishBtn").onclick = () => showTab("wish");
$("#wishBack").onclick = () => showTab("dishes");

/* ---------- Benachrichtigungen ---------- */
const PUSH_DEFAULTS = { cleaning: true, todo: true, match: true, round: true, shopping: false };
const PUSH_LABELS = {
  cleaning: "Putzplan (wenn ich dran bin)", todo: "Jemand legt mir ein To-do an",
  match: "Neues Match", round: "Neue Runde", shopping: "Andere setzen etwas auf die Einkaufsliste"
};
const pushSupported = () => "Notification" in window && "serviceWorker" in navigator && !!store?.pushToken && !!vapidKey;
async function registerPush() {
  const reg = await navigator.serviceWorker.ready;
  const token = await store.pushToken(vapidKey, reg);
  if (!token) throw new Error("kein Token");
  const cur = await room.getPush();
  await room.savePush(token, cur?.prefs ? null : PUSH_DEFAULTS);
}
async function renderPushBox() {
  const box = $("#pushBox");
  box.textContent = "";
  if (!pushSupported()) {
    const iOS = /iPhone|iPad/.test(navigator.userAgent);
    box.appendChild(el("p", "small", !vapidKey || !store?.pushToken
      ? "Benachrichtigungen sind noch nicht eingerichtet."
      : iOS ? "Auf dem iPhone gehen Benachrichtigungen nur, wenn du die App über „Zum Home-Bildschirm“ installiert hast und sie von dort öffnest."
        : "Dieser Browser unterstützt keine Benachrichtigungen."));
    return;
  }
  if (Notification.permission === "denied") {
    box.appendChild(el("p", "small", "Benachrichtigungen sind für diese App blockiert. Du kannst sie in den Einstellungen deines Handys wieder erlauben."));
    return;
  }
  if (Notification.permission !== "granted") {
    const b = el("button", "btn", "🔔 Benachrichtigungen einschalten");
    b.onclick = async () => {
      b.disabled = true;
      try {
        if (await Notification.requestPermission() !== "granted") { renderPushBox(); return; }
        await registerPush();
        toast("Benachrichtigungen sind an");
      } catch (e) {
        console.error(e);
        pushError = String(e?.code || e?.message || e);
        toast("Das hat nicht geklappt. Versuch es nochmal.");
      }
      renderPushBox(); renderCleaning();
    };
    box.appendChild(b);
    return;
  }
  const cur = await room.getPush().catch(() => null);
  const prefs = { ...PUSH_DEFAULTS, ...(cur?.prefs || {}) };
  for (const key of Object.keys(PUSH_LABELS)) {
    const lab = el("label", "toggle");
    const cb = el("input"); cb.type = "checkbox"; cb.checked = !!prefs[key]; cb.id = "push-" + key;
    cb.onchange = () => {
      prefs[key] = cb.checked;
      room.savePush(null, { ...prefs }).catch(() => toast("Konnte nicht speichern"));
    };
    lab.append(cb, document.createTextNode(PUSH_LABELS[key]));
    box.appendChild(lab);
  }

  // Test: schickt eine Nachricht an dieses Gerät und zeigt, was der Server erlebt hat
  const t = el("button", "btn ghost", "🔔 Test-Benachrichtigung an mich schicken");
  t.onclick = async () => {
    t.disabled = true; t.textContent = "Sende …";
    pushError = "";
    const before = S.pushTest?.at || 0;
    try {
      await registerPush(); // Gerät sicherheitshalber neu anmelden
      await room.add("pings", { kind: "test", by: S.uid, to: S.uid, at: Date.now() });
    } catch (e) {
      console.error(e);
      pushError = String(e?.code || e?.message || e);
      renderPushBox();
      return;
    }
    const t0 = Date.now();
    while (Date.now() - t0 < 30000 && (S.pushTest?.at || 0) <= before) await new Promise(r => setTimeout(r, 500));
    renderPushBox();
  };
  box.appendChild(t);
  if (pushError) box.appendChild(el("p", "error", `Anmelden des Geräts fehlgeschlagen: ${pushError}`));
  const r = S.pushTest;
  if (r) {
    const when = new Date(r.at).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
    const text = !r.tokens ? "Der Server kennt kein Gerät von dir. Schalte die Benachrichtigungen aus und wieder ein."
      : r.sent ? `Verschickt an ${r.sent} Gerät${r.sent > 1 ? "e" : ""}. Kommt nichts an, blockiert das Handy die Anzeige (Einstellungen → Apps → Benachrichtigungen bzw. Energiesparen).`
        : `Google hat die Nachricht abgelehnt (${(r.errors || []).join(", ") || "unbekannt"}).`;
    box.appendChild(el("p", r.sent ? "small" : "error", `Letzter Test ${when}: ${text}`));
  }
}
let pushError = "";
function updatePushHint() {
  const hint = $("#pushHint");
  const show = pushSupported() && Notification.permission === "default";
  hint.hidden = !show;
  if (show && !hint.children.length) {
    hint.append("Damit du ans Putzen erinnert wirst, schalte die Benachrichtigungen ein: ");
    const b = el("button", "btn mini", "Einstellungen öffnen");
    b.onclick = openRoom;
    hint.appendChild(b);
  }
}
let pushInited = false;
async function initPush() {
  if (!pushSupported()) return;
  if (pushInited) { if (Notification.permission === "granted") registerPush().catch(() => {}); return; }
  pushInited = true;
  updatePushHint();
  store.onPush(p => toast(`${p.notification?.title || ""} ${p.notification?.body || ""}`.trim(), true));
  if (Notification.permission === "granted") registerPush().catch(e => console.error(e)); // Token auffrischen
}

// Benachrichtigungen öffnen die App mit #clean, #match oder #shop direkt im passenden Reiter
const TABS = ["home", "essen", "swipe", "match", "dishes", "shop", "clean", "todo", "wish"];
const hashTab = () => TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : null;
window.addEventListener("hashchange", () => { if (hashTab()) showTab(hashTab()); });
showTab(hashTab() || ls.get("em.tab") || "swipe");
boot();

// Eigener Installieren-Knopf (Android/Chrome): erscheint, sobald der Browser die Installation anbietet
let installPrompt = null;
window.addEventListener("beforeinstallprompt", e => {
  e.preventDefault();
  installPrompt = e;
  document.querySelectorAll(".installBtn").forEach(b => { b.hidden = false; });
});
window.addEventListener("appinstalled", () => {
  installPrompt = null;
  document.querySelectorAll(".installBtn").forEach(b => { b.hidden = true; });
  toast("Planer ist installiert 🎉");
});
document.querySelectorAll(".installBtn").forEach(b => b.onclick = async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice.catch(() => null);
  installPrompt = null;
  document.querySelectorAll(".installBtn").forEach(x => { x.hidden = true; });
});

if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
