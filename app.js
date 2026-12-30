"use strict";
const REPO = "PanRadaktor/aszdziennik-dane", GALAZ = "main";   // prywatne: bez klucza nic się nie wczyta
const API = `https://api.github.com/repos/${REPO}/contents/`;
const $ = id => document.getElementById(id);
const el = (t, wl = {}, ...dz) => { const e = Object.assign(document.createElement(t), wl); e.append(...dz); return e; };
let klucz = null; try { klucz = localStorage.getItem("radar-klucz"); } catch {}
const pliki = { "zrodla.txt": { sha: null, stary: "" } };
let linie = [], stare = new Set(), raport = {}, zebrano = 0, dzwonie = false;

const WZ = /^(#\s*)?(wszystko|filtr)\s*\|([^|]+)\|(.+)$/;
const czytaj = l => { const m = WZ.exec(l.trim()); return m && { on: !m[1], tryb: m[2], nazwa: m[3].trim(), adres: m[4].trim() }; };
const pisz = z => `${z.on ? "" : "# "}${z.tryb} | ${z.nazwa} | ${z.adres}`;
const tekst = () => linie.filter(l => l !== null).join("\n").replace(/\n*$/, "\n");
const z64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, "")), c => c.charCodeAt(0)));
const do64 = s => { let b = ""; for (const x of new TextEncoder().encode(s)) b += String.fromCharCode(x); return btoa(b); };

function info(t, blad) { for (const [i, tu] of [["info", !$("panel").open], ["info-u", $("panel").open]]) { $(i).textContent = tu ? t : ""; $(i).className = blad ? "info blad" : "info"; $(i).hidden = !tu || !t; } if (t && $("panel").open) $("info-u").scrollIntoView({ block: "nearest" }); }

// Ile zapytań wysłała ta aplikacja na tym urządzeniu w ostatniej godzinie i ile zużyło całe konto GitHub.
let zapytania = []; try { zapytania = JSON.parse(localStorage.getItem("asz-zapytania")) || []; } catch {}
let limitKonta = null;
function policz(r) {
  const teraz = Date.now(), l = n => +r.headers.get("x-ratelimit-" + n);
  zapytania = [...zapytania.filter(t => t > teraz - 36e5), teraz].slice(-6000); try { localStorage.setItem("asz-zapytania", JSON.stringify(zapytania)); } catch {}
  if (r.headers.has("x-ratelimit-used")) limitKonta = { u: l("used"), z: l("limit"), od: l("reset") * 1000 };
}
let zapisy = Promise.resolve();
function api(plik, opcje = {}) {
  if (opcje.method !== "PUT") return zapytaj(plik, opcje);
  const z = zapisy.then(() => zapytaj(plik, opcje)); zapisy = z.catch(() => {}); return z;
}
async function zapytaj(plik, opcje) {
  const r = await fetch(API + plik + (opcje.method ? "" : `?ref=${GALAZ}`), { cache: "no-cache", ...opcje,
    headers: { Accept: opcje.raw ? "application/vnd.github.raw+json" : "application/vnd.github+json", Authorization: `Bearer ${klucz}` } });
  policz(r);
  if (r.ok) return opcje.raw ? r.text() : r.json();
  const e = new Error(); e.kod = r.status;
  if ((r.status === 403 || r.status === 429) && (r.headers.get("x-ratelimit-remaining") === "0" || r.headers.has("retry-after"))) {
    const kiedy = +r.headers.get("x-ratelimit-reset") * 1000; e.kod = 429; e.kiedy = kiedy;
    e.message = `GitHub chwilowo ogranicza liczbę zapytań. Klucz jest w porządku, spróbuj ponownie ${kiedy ? "po " + new Date(kiedy).toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" }) : "za chwilę"}.`; throw e;
  }
  e.message = r.status === 401 ? "GitHub nie rozpoznaje tego klucza. Skopiuj go jeszcze raz w całości: zaczyna się od github_pat_."
    : r.status === 404 ? "Klucz jest prawidłowy, ale nie ma dostępu do repozytorium aszdziennik-dane. Popraw to na GitHubie: „Repository access”, „Only select repositories”, aszdziennik-dane."
    : r.status === 403 ? "Klucz nie ma potrzebnego uprawnienia. Popraw to na GitHubie: „Contents” ustaw na „Read and write”."
    : r.status === 409 || r.status === 422 ? "Plik zmienił się w międzyczasie. Odśwież stronę i wprowadź zmiany jeszcze raz."
    : `GitHub odpowiedział błędem ${r.status}. Spróbuj za chwilę.`;
  throw e;
}
// Kopia ostatnio wczytanych danych na tym urządzeniu: działa, gdy GitHub odmawia albo nie ma internetu. Znika po wylogowaniu.
const zapiszKopie = async (n, t) => { try { await (await caches.open("asz-kopia")).put(`./kopia-${n}`, new Response(t)); } catch {} };
const kopia = async n => { try { return await (await (await caches.open("asz-kopia")).match(`./kopia-${n}`))?.text() ?? null; } catch { return null; } };
const usunKopie = async () => { try { await caches.delete("asz-kopia"); } catch {} };
const pobierz = plik => api(plik, { raw: true });
async function wczytajPlik(plik) {
  let t, sha = null;
  { const j = await api(plik); t = z64(j.content); sha = j.sha; }
  zapiszKopie(plik, JSON.stringify({ t, sha }));
  pliki[plik] = { sha, stary: t.replace(/\r/g, "").replace(/\n*$/, "\n") };
}
function ustawZrodla() { linie = pliki["zrodla.txt"].stary.replace(/\n$/, "").split("\n"); stare = new Set(linie); }

// Ktoś zmienił listę na innym urządzeniu: bierzemy nową, a niezapisane zmiany stąd nakładamy na nią.
async function odswiezZrodla() {
  const byly = pliki["zrodla.txt"], brudne = zmienione().length > 0, moje = linie.filter(l => l !== null);
  await wczytajPlik("zrodla.txt"); if (byly.sha === pliki["zrodla.txt"].sha) return;
  if (!brudne) { ustawZrodla(); rysuj(); return; }
  const baza = new Set(byly.stary.replace(/\n$/, "").split("\n")), ja = new Set(moje);
  ustawZrodla(); linie = [...linie.filter(l => !baza.has(l) || ja.has(l)), ...moje.filter(l => !baza.has(l) && !stare.has(l))]; rysuj();
}
const zamek = z => document.body.classList.toggle("zamkniete", z);
async function start() {
  if (!klucz) return logowanie();
  try { await Promise.all(Object.keys(pliki).map(wczytajPlik)); ustawZrodla(); rysuj(); }
  catch (e) {
    if ([401, 403, 404].includes(e.kod)) { if (e.kod === 401) await usunKopie(); return logowanie(e.message); }
    return zastepczo(e);
  }
  zastepczy = false; info(""); $("login").hidden = true; zamek(false); await wczytajWidziane(true); odswiezWyniki(); wczytajOceny(); wczytajUlub(); wczytajExtra(); pilnujPush();
}
// GitHub chwilowo nie odpowiada: pokazujemy zapisaną kopię i publiczny kanał z newsami, a pełne dane wracają same.
let zastepczy = false;
const godz = t => new Date(t).toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" });
async function zastepczo(e) {
  const [ps, z, f, p] = await Promise.all([kopia("posty.json"), kopia("zrodla.txt"), kopia("feed.xml"), fetch("./feed.xml", { cache: "no-cache" }).then(r => r.ok ? r.text() : null).catch(() => null)]);
  if (!f && !p) return logowanie(e.kod ? e.message : "Brak internetu. Sprawdź połączenie i spróbuj ponownie.", true);
  if (ps) przyjmijPosty(ps);
  if (z) { const { t, sha } = JSON.parse(z); pliki["zrodla.txt"] = { sha, stary: t.replace(/\r/g, "").replace(/\n*$/, "\n") }; ustawZrodla(); }
  const doba = Date.now() - 864e5, wg = new Map();
  for (const n of [...(f ? czytajKanal(f).filter(n => +n.d > doba) : []), ...(p ? czytajKanal(p) : [])]) if (!wg.has(n.l)) wg.set(n.l, n.z ? n : { ...n, z: /wykop\.pl\//.test(n.l) ? "Wykop" : "" });
  newsy = [...wg.values()].sort((a, b) => b.d - a.d);
  ostatniKanal = ""; zastepczy = true; $("login").hidden = true; zamek(false); rysuj(); rysujNewsy();
  const wroci = e.kod === 429 && e.kiedy ? ` Reszta wróci sama po ${godz(e.kiedy)}.` : " Reszta wróci sama.";
  info((e.kod === 429 ? "GitHub chwilowo ogranicza zapytania." : e.kod ? "GitHub chwilowo nie odpowiada." : "Brak połączenia z GitHubem.") + (f ? " Widzisz zapisaną kopię i świeże newsy." : " Widzisz newsy i Wykop.") + wroci);
  $("stan").textContent = "Chwilowo niedostępne, bo GitHub nie odpowiada.";
  setTimeout(wroc, Math.max(e.kod === 429 && e.kiedy ? e.kiedy - Date.now() + 15000 : 0, 60000));
}
function wroc() { if (zmienione().length || $("panel").open) return setTimeout(wroc, 60000); start(); }
const czytajKanal = xml => {
  const x = new DOMParser().parseFromString(xml, "text/xml"), g = (i, n) => i.querySelector(n)?.textContent || "";
  return [...x.querySelectorAll("item")].filter(i => g(i, "category") !== "Oceny").map(i => ({ t: g(i, "title"), l: g(i, "link"), z: g(i, "category"), i: i.querySelector("enclosure")?.getAttribute("url") || "", d: new Date(g(i, "pubDate")) }));
};
let ostatniKanal = "";
// Rysuje listę od nowa tak, żeby czytany właśnie wpis został w tym samym miejscu ekranu.
let czekaTlo = 0;
function wTle() {
  clearTimeout(czekaTlo); const widac = f => { const r = f.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; };
  if ([...document.querySelectorAll("#newsy video")].some(v => !v.paused && !v.ended) || [...document.querySelectorAll("#newsy iframe")].some(widac)) { czekaTlo = setTimeout(wTle, 5000); return; }   // nie przerywamy oglądanego filmu
  const pod = $("belka").getBoundingClientRect().bottom, gora = l => l.getBoundingClientRect().top;
  const k = scrollY > 40 && [...$("newsy").children].find(l => gora(l) >= pod), a = k && k.querySelector("a")?.href, y = k && gora(k);
  rysujNewsy(); if (dzial === "extra") rysujExtra(); if (!a) return;
  const n = [...$("newsy").children].find(l => l.querySelector("a")?.href === a); if (n) scrollBy({ top: gora(n) - y, behavior: "instant" });
}
let posty = {}, ostatniePosty = "";
function przyjmijPosty(t) { try { posty = JSON.parse(t) || {}; ostatniePosty = t; } catch {} }
async function odswiezWyniki() {
  try {
    const md = await pobierz("raport.md"); raport = {};
    for (const w of md.split("\n")) { const c = w.split("|").map(x => x.trim()); if (c.length >= 7 && /^\d+$/.test(c[3])) raport[c[1]] = { stan: c[2], n: c[3], nowe: c[4], uwagi: c[5] }; }
    const m = /(\d{4}-\d\d-\d\d) (\d\d:\d\d) UTC/.exec(md);
    zebrano = m ? +new Date(`${m[1]}T${m[2]}Z`) : 0;
    const kiedy = m ? new Date(`${m[1]}T${m[2]}Z`).toLocaleString("pl-PL", { weekday: "long", hour: "2-digit", minute: "2-digit" }) : "";
    const s = Object.values(raport), zle = s.filter(x => x.stan === "BŁĄD").length;
    $("stan").textContent = `${kiedy[0]?.toUpperCase() ?? ""}${kiedy.slice(1)}. ${zle ? `Źródła z błędem: ${zle}.` : "Bez błędów."}`;
    rysuj(); if (zebrano && Date.now() - zebrano > 45 * 6e4) obudz();
  } catch { $("stan").textContent = "Raport jest chwilowo niedostępny"; }
  try {
    const [xml, pp] = await Promise.all([pobierz("feed.xml"), pobierz("posty.json").catch(() => null)]), nowePosty = pp !== null && pp !== ostatniePosty;
    if (nowePosty) { przyjmijPosty(pp); zapiszKopie("posty.json", pp); }
    if (xml !== ostatniKanal || nowePosty) { ostatniKanal = xml; newsy = czytajKanal(xml); zapiszKopie("feed.xml", xml); wTle(); }
  } catch {}
}
// Zapas dla harmonogramu GitHuba: zmiana pliku budzik.txt uruchamia zbieranie od razu.
async function obudz(recznie) {
  if (dzwonie) return; dzwonie = true; $("zbierz").disabled = true;
  try {
    const j = await api("budzik.txt"), ostatnio = +z64(j.content) || 0;
    if (Date.now() - ostatnio > (recznie ? 3 : 30) * 6e4)
      await api("budzik.txt", { method: "PUT", body: JSON.stringify({ message: "Zbieranie na żądanie z aplikacji", content: do64(Date.now() + "\n"), sha: j.sha, branch: GALAZ }) });
    $("stan").textContent = "Zbieram nowe wpisy. Pojawią się za około 2 minuty.";
    setTimeout(() => { dzwonie = false; $("zbierz").disabled = false; odswiezWyniki(); }, 120000);
  } catch (e) { dzwonie = false; $("zbierz").disabled = false; if (recznie) info(e.message || "Brak internetu. Spróbuj za chwilę.", true); }
}
$("zbierz").onclick = () => obudz(true);
let newsy = [], ilePokaz = 100;
// Serduszka zostają na tym urządzeniu. Kciuki idą do oceny.json w repozytorium, skąd czyta je model.
const zLokalnych = (k, pusty) => { try { return JSON.parse(localStorage.getItem(k)) || pusty; } catch { return pusty; } };
const doLokalnych = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
let ulubione = zLokalnych("asz-ulubione", []), oceny = zLokalnych("asz-oceny", {}), czekajace = zLokalnych("asz-czekajace", {});
let zegarOcen = 0, wysylam = false, probaOcen = 0;
// Na liście ulubionych zostaje ostatni tydzień. Starsze i opublikowane leżą w Ustawieniach, w Archiwum.
const TYDZIEN = 7 * 864e5;
const staryUlub = u => Date.now() - (u.k || 0) >= TYDZIEN;
function zmienUlub(l, nowe, wpis) {
  const byly = ulubione; ulubione = nowe;
  if (!doLokalnych("asz-ulubione", ulubione)) { ulubione = byly; info("Nie udało się zapisać. Pamięć przeglądarki jest pełna albo wyłączona.", true); return false; }
  ulubCzek[l] = { u: wpis, k: Date.now() }; doLokalnych("asz-ulub-czek", ulubCzek); zaplanujUlub(1000); return true;
}
function serce(n) {
  const byl = ulubione.find(u => u.l === n.l), dane = n.r ? n.p : posty[n.l] || n.p;
  if (byl?.w && !confirm("Ten wpis jest w wykonanych publikacjach. Usunąć go z ulubionych i z tego archiwum?")) return;
  const wpis = byl ? null : { t: n.t, l: n.l, z: n.z, i: n.i, d: +n.d, k: Date.now(), ...(n.r ? { r: 1 } : {}), ...(dane ? { p: { ...dane, y: undefined } } : {}) };
  zmienUlub(n.l, byl ? ulubione.filter(u => u.l !== n.l) : [wpis, ...ulubione], wpis);
}
// Ptaszek: z tego wpisu powstała publikacja („w” to chwila oznaczenia). Raporty biorą to pod uwagę przy wyborze tematów.
function zrobione(n) {
  const byl = ulubione.find(u => u.l === n.l); if (!byl) return false;
  const wpis = { ...byl, w: byl.w ? undefined : Date.now() };
  return zmienUlub(n.l, ulubione.map(u => u.l === n.l ? wpis : u), wpis);
}
let zegarInfo = 0;
function mignij(t) { info(t); clearTimeout(zegarInfo); zegarInfo = setTimeout(() => { if ($("info").textContent === t) info(""); }, 4000); }
// Ulubione leżą w prywatnym repozytorium. Zmiany czekają w „asz-ulub-czek”, aż uda się je wysłać; przy pierwszym użyciu trafia tam wszystko z tego urządzenia.
let ulubCzek = zLokalnych("asz-ulub-czek", null), zegarUlub = 0, wysylamUlub = false, probaUlub = 0;
if (!ulubCzek) { ulubCzek = Object.fromEntries(ulubione.map(u => [u.l, { u, k: u.k || 0 }])); doLokalnych("asz-ulub-czek", ulubCzek); }
function zaplanujUlub(ms) { clearTimeout(zegarUlub); zegarUlub = setTimeout(wyslijUlub, ms); }
async function pobierzUlub() {
  try { const j = await api("ulubione.json"); return { sha: j.sha, lista: JSON.parse(z64(j.content)).ulubione || [] }; }
  catch (e) { if (e.kod === 404) return { lista: [] }; throw e; }
}
function nalozUlub(lista) {
  const m = new Map(lista.map(u => [u.l, u])); for (const [l, v] of Object.entries(ulubCzek)) if (v.u) m.set(l, v.u); else m.delete(l);
  return [...m.values()].sort((a, b) => (b.k || 0) - (a.k || 0)).slice(0, 1000).map(u => u.p && !u.r && staryUlub(u) ? { ...u, p: undefined } : u);
}
function przyjmijUlub(lista) {
  const nowe = nalozUlub(lista); if (JSON.stringify(nowe) === JSON.stringify(ulubione)) return;
  ulubione = nowe; doLokalnych("asz-ulubione", ulubione); wTle();
}
async function wyslijUlub() {
  const paczka = { ...ulubCzek }; if (!klucz || wysylamUlub || !Object.keys(paczka).length) return;
  wysylamUlub = true;
  try {
    const { sha, lista } = await pobierzUlub(), nowa = nalozUlub(lista);
    await api("ulubione.json", { method: "PUT", body: JSON.stringify({ message: "Ulubione z aplikacji", content: do64(JSON.stringify({ ulubione: nowa }) + "\n"), branch: GALAZ, ...(sha ? { sha } : {}) }) });
    for (const l in paczka) if (ulubCzek[l]?.k === paczka[l].k) delete ulubCzek[l];
    doLokalnych("asz-ulub-czek", ulubCzek); probaUlub = 0; przyjmijUlub(nowa);
  } catch {
    if (++probaUlub < 4) setTimeout(() => zaplanujUlub(0), 5000 * probaUlub);
    else { probaUlub = 0; wysylamUlub = false; return info("Ulubione są zapisane na tym urządzeniu. Wyślę je na pozostałe przy następnym otwarciu aplikacji.", true); }
  }
  wysylamUlub = false; if (!probaUlub && Object.keys(ulubCzek).length) zaplanujUlub(1000);
}
async function wczytajUlub() {
  if (!klucz) return;
  try { const { lista } = await pobierzUlub(); przyjmijUlub(lista); if (Object.keys(ulubCzek).length) zaplanujUlub(500); } catch {}
}
function ocen(n, o) {
  const v = { o: oceny[n.l]?.o === o ? 0 : o, t: n.t, z: n.z, k: Math.floor(Date.now() / 1000) };
  if (v.o) oceny[n.l] = v; else delete oceny[n.l];
  czekajace[n.l] = v; doLokalnych("asz-oceny", oceny); doLokalnych("asz-czekajace", czekajace);
  zaplanujOceny(1500);
}
function zaplanujOceny(ms) { clearTimeout(zegarOcen); zegarOcen = setTimeout(wyslijOceny, ms); }
async function pobierzOceny() {
  try { const j = await api("oceny.json"); return { sha: j.sha, lista: JSON.parse(z64(j.content)).oceny || [] }; }
  catch (e) { if (e.kod === 404) return { lista: [] }; throw e; }
}
async function wyslijOceny() {
  const paczka = { ...czekajace }; if (!klucz || wysylam || !Object.keys(paczka).length) return;
  wysylam = true;
  try {
    const { sha, lista } = await pobierzOceny(), mapa = new Map(lista.map(x => [x.u, x]));
    for (const [u, v] of Object.entries(paczka)) if (v.o) mapa.set(u, { u, ...v }); else mapa.delete(u);
    const nowa = [...mapa.values()].sort((a, b) => b.k - a.k).slice(0, 400);
    await api("oceny.json", { method: "PUT", body: JSON.stringify({ message: "Oceny z aplikacji", content: do64(JSON.stringify({ oceny: nowa }, null, 1) + "\n"), branch: GALAZ, ...(sha ? { sha } : {}) }) });
    for (const u in paczka) if (czekajace[u]?.k === paczka[u].k && czekajace[u].o === paczka[u].o) delete czekajace[u];
    doLokalnych("asz-czekajace", czekajace); probaOcen = 0;
  } catch (e) {
    if (++probaOcen < 4) setTimeout(() => zaplanujOceny(0), 4000 * probaOcen);
    else { probaOcen = 0; info("Oceny czekają na wysłanie. Spróbuję ponownie przy następnym otwarciu aplikacji.", true); }
  }
  wysylam = false; if (!probaOcen && Object.keys(czekajace).length) zaplanujOceny(1500);
}
async function wczytajOceny() {
  if (!klucz) return;
  try {
    const { lista } = await pobierzOceny(), byly = JSON.stringify(oceny);
    oceny = Object.fromEntries(lista.map(({ u, ...v }) => [u, v]));
    for (const [u, v] of Object.entries(czekajace)) if (v.o) oceny[u] = v; else delete oceny[u];
    if (JSON.stringify(oceny) !== byly) { doLokalnych("asz-oceny", oceny); wTle(); } if (Object.keys(czekajace).length) zaplanujOceny(500);
  } catch {}
}
const IKONY = {
  serce: "M12 20.5S3.5 15.6 3.5 9.4A4.7 4.7 0 0 1 12 6.7a4.7 4.7 0 0 1 8.5 2.7c0 6.2-8.5 11.1-8.5 11.1z",
  gora: "M7 10.5v10H3.8v-10zM7 10.5 11.2 3a2.4 2.4 0 0 1 2.4 2.8l-.6 3.2h5.3a2 2 0 0 1 2 2.4l-1.4 7.3a2 2 0 0 1-2 1.8H7",
  dol: "M7 13.5v-10H3.8v10zM7 13.5 11.2 21a2.4 2.4 0 0 0 2.4-2.8L13 15h5.3a2 2 0 0 0 2-2.4l-1.4-7.3a2 2 0 0 0-2-1.8H7",
  zrobione: "M5 12.5l4.5 4.5L19 7.5" };
function guzik(ikona, nazwa, wcisniety, klik) {
  const b = el("button", { type: "button", className: ikona === "zrobione" ? "reakcja zrobione" : "reakcja", title: nazwa, onclick: klik }), s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); p.setAttribute("d", IKONY[ikona]); s.append(p); b.append(s);
  b.setAttribute("aria-label", nazwa); b.setAttribute("aria-pressed", wcisniety); return b;
}
function reakcje(n) {
  const r = el("div", { className: "reakcje" });
  const poZmianie = fokus => {
    if (r.closest("#archiwum")) { rysujArchiwum(); rysujNewsy(); if (dzial === "extra") rysujExtra(); }
    else if (dzial === "ulubione") rysujNewsy();
    else rysuj1(fokus);
  };
  const rysuj1 = fokus => {
    const o = oceny[n.l]?.o, u = ulubione.find(x => x.l === n.l);
    r.replaceChildren(guzik("serce", "Ulubione", !!u, () => { serce(n); poZmianie(0); }),
      guzik("gora", "Pasuje mi, więcej takich", o === 1, () => { ocen(n, 1); rysuj1(1); }), guzik("dol", "Nie pasuje mi, mniej takich", o === -1, () => { ocen(n, -1); rysuj1(2); }),
      ...(u ? [guzik("zrobione", u.w ? "Opublikowane, stuknij, żeby cofnąć" : "Oznacz jako opublikowane", !!u.w, () => {
        const bylo = !!u.w; if (!zrobione(n)) return; poZmianie(3); if (!bylo && dzial === "ulubione") mignij("Przeniesione do wykonanych: Ustawienia, Archiwum."); })] : []));
    if (fokus !== undefined) r.children[fokus]?.focus({ preventScroll: true });
  };
  rysuj1(); return r;
}
const bezOg = t => t.toLowerCase().replace(/ł/g, "l").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const DZIALY = {
  wszystko: "Nie ma jeszcze żadnych wpisów z ostatniej doby.",
  newsy: "Kanał jest jeszcze pusty.",
  x: "Nie ma postów z X z ostatniej doby. Listę i profile dodasz w ustawieniach.",
  facebook: "Nie ma postów z Facebooka z ostatniej doby. Strony dodasz w ustawieniach.",
  tiktok: "Nie ma filmów z TikToka z ostatniej doby. Profile dodasz w ustawieniach.",
  wykop: "Nie ma wpisów z Wykopu z ostatniej doby. Sprawdź jego stan w ustawieniach.",
  ulubione: "Nic z ostatnich 7 dni. Stuknij serduszko przy wpisie, a trafi tutaj na tydzień. Starsze i opublikowane są w Ustawieniach, w Archiwum." };
const NAZWY = { wszystko: "Wszystko", newsy: "Newsy", x: "X", facebook: "Facebook", tiktok: "TikTok", wykop: "Wykop", ulubione: "Ulubione" };
let dzial = "wszystko", widziane = {}, progi = {};
try { widziane = JSON.parse(localStorage.getItem("radar-widziane")) || {}; } catch {}
progi = { ...widziane };
// Co już widziałeś, jest wspólne dla urządzeń: wygrywa zawsze późniejsza godzina.
let widzianeZdalne = null, zegarWidz = 0, wysylamWidz = false;
const nowszeWidziane = () => widzianeZdalne && Object.keys(widziane).some(d => widziane[d] > (widzianeZdalne[d] || 0));
function zaplanujWidziane() { if (nowszeWidziane() && !zegarWidz) zegarWidz = setTimeout(wyslijWidziane, 4000); }
async function pobierzWidziane() {
  try { const j = await api("widziane.json"); return { sha: j.sha, w: JSON.parse(z64(j.content)) }; }
  catch (e) { if (e.kod === 404) return { w: {} }; throw e; }
}
function polaczWidziane(w) { widzianeZdalne = w; for (const d in w) if (d in DZIALY || d === "extra") widziane[d] = Math.max(widziane[d] || 0, +w[d] || 0); }
async function wczytajWidziane(naStart) {
  if (!klucz) return;
  try {
    const { w } = await pobierzWidziane(), byly = JSON.stringify(widziane); polaczWidziane(w);
    if (naStart) progi = { ...widziane }; else if (JSON.stringify(widziane) !== byly) wTle();
  } catch {}
}
async function wyslijWidziane() {
  clearTimeout(zegarWidz); zegarWidz = 0; if (!klucz || wysylamWidz || !nowszeWidziane()) return;
  wysylamWidz = true;
  try {
    const { sha, w } = await pobierzWidziane(); polaczWidziane(w);
    if (nowszeWidziane()) { const t = { ...widziane }; await api("widziane.json", { method: "PUT", body: JSON.stringify({ message: "Obejrzane w aplikacji", content: do64(JSON.stringify(t) + "\n"), branch: GALAZ, ...(sha ? { sha } : {}) }) }); widzianeZdalne = t; }
  } catch {}
  wysylamWidz = false;
}
function dzialWpisu(z) {
  const t = `${z.nazwa} ${z.adres}`.toLowerCase();
  return /^x:| x(lista|profil):/.test(t) ? "x" : /facebook/.test(t) ? "facebook" : /tiktok/.test(t) ? "tiktok" : /wykop/.test(t) ? "wykop" : "newsy";
}
// „Wszystko” ma własny licznik, więc jej otwarcie nie zeruje liczników w pozostałych zakładkach.
const nowyWpis = n => +n.d > (progi[dzial === "wszystko" ? dzial : dzialZrodla(n.z)] ?? Infinity);
const dzialZrodla = nazwa => dzialWpisu(linie.filter(l => l !== null).map(czytaj).find(z => z && z.nazwa === nazwa) || { nazwa, adres: "" });
// Post z Facebooka w całości: treść, zdjęcia i film bez wychodzenia z aplikacji.
const rozwiniete = new Set();
const liczba = n => n >= 10000 ? Math.round(n / 1000) + " tys." : n >= 1000 ? (n / 1000).toFixed(1).replace(".", ",").replace(",0", "") + " tys." : String(n);
const odmien = (n, a, b, c) => `${liczba(n)} ${n === 1 ? a : n < 1000 && n % 10 > 1 && n % 10 < 5 && (n % 100 < 12 || n % 100 > 14) ? b : c}`;
const bezp = u => /^https:\/\//.test(u || "");
function obrazek(u, naBlad) { const o = el("img", { alt: "", loading: "lazy", decoding: "async", referrerPolicy: "no-referrer" }); o.onerror = naBlad; o.src = u; return o; }
function odnosnik(u, tekst, klasa) { const a = el("a", { textContent: tekst, className: klasa, target: "_blank", rel: "noopener noreferrer" }); if (/^https?:\/\//.test(u)) a.href = u; return a; }
function galeria(zdjecia, od) {
  const d = $("galeria"), r = $("zdjecia"); r.replaceChildren(...zdjecia.map(u => el("div", {}, obrazek(u, e => { e.target.parentNode.textContent = "Zdjęcie już niedostępne"; }))));
  const licz = () => { const k = Math.round(r.scrollLeft / (r.clientWidth || 1)); $("ktore").textContent = zdjecia.length > 1 ? `${k + 1} z ${zdjecia.length}` : ""; };
  d.showModal(); r.scrollTo({ left: od * r.clientWidth, behavior: "instant" }); r.onscroll = licz; licz();
}
// Zastępczy post dla wpisów, o których mamy tylko tytuł i ewentualnie zdjęcie.
function zTytulu(n) {
  const m = /^(.*?) na (?:Facebooku|TikToku|X): ([\s\S]*)$/.exec(n.t);
  return { n: m ? m[1] : "", x: m && !/^(post bez opisu|nowy film|post ze zdjęciem lub linkiem)$/.test(m[2]) ? m[2] : "", g: n.i ? [n.i] : [], k: 0 };
}
const godzina = (n, p) => { const d = new Date(p.k ? p.k * 1000 : +n.d), dzis = d.toDateString() === new Date().toDateString(); return d.toLocaleString("pl-PL", { ...(dzis ? {} : { weekday: "short", day: "numeric", month: "long" }), hour: "2-digit", minute: "2-digit" }); };
function karta(n, rodzaj, ulub) { return el("li", { className: "post " + rodzaj + (!ulub && nowyWpis(n) ? " nowy" : "") }); }
function glowa(n, p, podpis) {
  const ikona = el("span", { className: "awatar", textContent: (p.n || "A")[0] }); if (bezp(p.a)) ikona.append(obrazek(p.a, e => e.target.remove()));
  return el("div", { className: "glowa" }, ikona, el("div", {}, odnosnik(n.l, p.n, "kto"), el("div", { className: "cichy", textContent: podpis })));
}
function tekst2(li, t, klucz, klasa = "") {
  const x = el("p", { className: "tresc " + klasa, textContent: t }), dlugi = t.length > 420 || t.split("\n").length > 9; if (!dlugi) return [x];
  const b = el("button", { type: "button", className: "wiecej" }), ustaw = () => { const o = rozwiniete.has(klucz); x.classList.toggle("skrot", !o); b.textContent = o ? "Zwiń" : "Pokaż więcej"; b.setAttribute("aria-expanded", o); };
  b.onclick = () => { rozwiniete.has(klucz) ? rozwiniete.delete(klucz) : rozwiniete.add(klucz); ustaw(); wroc_do(li, klucz); }; ustaw(); return [x, b];
}
const wroc_do = (li, klucz) => { if (!rozwiniete.has(klucz) && li.getBoundingClientRect().top < 0) li.scrollIntoView({ block: "start", behavior: "instant" }); };
const liczby = p => [p.w && odmien(p.w, "wyświetlenie", "wyświetlenia", "wyświetleń"), p.l && (p.w !== undefined ? odmien(p.l, "polubienie", "polubienia", "polubień") : odmien(p.l, "reakcja", "reakcje", "reakcji")), p.c && odmien(p.c, "komentarz", "komentarze", "komentarzy"), p.s && odmien(p.s, "udostępnienie", "udostępnienia", "udostępnień")].filter(Boolean).join(", ");
const stopka = (n, napis) => el("div", { className: "stopka" }, reakcje(n), odnosnik(n.l, napis, "nafb"));
function siatka(g) {
  const widac = g.slice(0, 4), s = el("div", { className: "zdjecia z" + widac.length });
  widac.forEach((u, i) => {
    const b = el("button", { type: "button", onclick: () => galeria(g, i) }, obrazek(u, () => { b.remove(); if (!s.children.length) s.remove(); }));
    b.setAttribute("aria-label", `Powiększ zdjęcie ${i + 1} z ${g.length}`); if (i === 3 && g.length > 4) b.append(el("span", { textContent: `+${g.length - 4}` })); s.append(b);
  });
  return s;
}
function film(n, p, g, napis) {
  const okno = el("div", { className: "film-fb" }), zapas = () => okno.replaceChildren(...(g[0] ? [obrazek(g[0], e => e.target.remove())] : []), odnosnik(n.l, napis, "btn"));
  if (bezp(p.v)) { const f = el("video", { controls: true, preload: "none", playsInline: true, src: p.v }); if (g[0]) f.poster = g[0]; f.onerror = zapas; okno.append(f); } else zapas();
  return okno;
}
function udostepniony(li, n, o) { return el("div", { className: "udostepniony" }, ...(o.n ? [el("strong", { textContent: o.n })] : []), ...(o.x ? tekst2(li, o.x, n.l + "#o") : [])); }
// Facebook: nagłówek, cała treść, zdjęcia albo film.
function postFb(n, p, ulub) {
  const li = karta(n, "fb", ulub), g = (p.g || []).filter(bezp); li.append(glowa(n, p.n ? p : { ...p, n: n.z.replace(/^Facebook: /, "") }, godzina(n, p)));
  if (p.x) li.append(...tekst2(li, p.x, n.l));
  if (p.o) li.append(udostepniony(li, n, p.o));
  if (p.v) li.append(film(n, p, g, "Obejrzyj film na Facebooku")); else if (g.length) li.append(siatka(g));
  if (p.u) { let d = ""; try { d = new URL(p.u).hostname.replace(/^www\./, ""); } catch {} if (d) li.append(odnosnik(p.u, `Artykuł: ${d}`, "zrodlo")); }
  const l = liczby(p); if (l) li.append(el("div", { className: "cichy liczby", textContent: l }));
  li.append(stopka(n, "Otwórz na Facebooku")); return li;
}
// X: krótkie posty dużą czcionką. Zdjęcia, filmy i całość pokazuje oficjalny podgląd posta.
function postX(n, p, ulub) {
  const li = karta(n, "x", ulub), id = /\/status\/(\d+)/.exec(n.l)?.[1];
  li.append(glowa(n, p.n ? p : { ...p, n: "X" }, (p.h ? `@${p.h}, ` : "") + godzina(n, p) + (p.o && !p.x ? ", podaje dalej" : "")));
  if (p.x) li.append(...tekst2(li, p.x, n.l, p.x.length <= 130 && !p.o ? "duza" : ""));
  if (p.o) li.append(udostepniony(li, n, p.o));
  if ((p.g || []).filter(bezp).length) li.append(siatka(p.g.filter(bezp)));
  if (p.m && id) {
    const b = el("button", { type: "button", className: "rozwin", textContent: "Pokaż zdjęcia i całość" });
    b.onclick = () => { const f = el("iframe", { className: "podglad", title: "Podgląd posta z X", allowFullscreen: true, src: `https://platform.twitter.com/embed/Tweet.html?id=${id}&dnt=true&lang=pl&theme=${matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"}` }); b.replaceWith(f); };
    li.append(b);
  }
  const l = liczby(p); if (l) li.append(el("div", { className: "cichy liczby", textContent: l }));
  li.append(stopka(n, "Otwórz na X")); return li;
}
addEventListener("message", e => {   // podgląd z X podaje swoją wysokość
  if (!/^https:\/\/platform\.(twitter|x)\.com$/.test(e.origin)) return;
  const f = [...document.querySelectorAll("iframe.podglad")].find(f => f.contentWindow === e.source); let d = e.data; try { if (typeof d === "string") d = JSON.parse(d); } catch {}
  const h = +(d?.["twttr.embed"]?.params?.[0]?.height || 0); if (f && h > 80 && h < 4000) f.style.height = Math.ceil(h) + "px";
});
// TikTok: duża okładka, a po stuknięciu oficjalny odtwarzacz w tym samym miejscu.
function postTt(n, p, ulub) {
  const li = karta(n, "tt", ulub), id = p.t || /\/(?:video|photo)\/(\d+)/.exec(n.l)?.[1], konto = p.h || /tiktok\.com\/@([\w.]+)/.exec(n.l)?.[1], g = (p.g || []).filter(bezp);
  const b = el("button", { type: "button", className: "ekran" }), kto = konto ? "@" + konto : p.n; b.setAttribute("aria-label", `Odtwórz film: ${p.x || kto}`);
  if (g[0]) b.append(obrazek(g[0], e => e.target.remove()));
  const ik = document.createElementNS("http://www.w3.org/2000/svg", "svg"), sc = document.createElementNS("http://www.w3.org/2000/svg", "path"); ik.setAttribute("viewBox", "0 0 24 24"); ik.setAttribute("aria-hidden", "true"); sc.setAttribute("d", "M8 5v14l11-7z"); ik.append(sc);
  const podpis = el("span", { className: "podpis-tt" }, el("strong", { textContent: kto }), ...(p.x ? [el("span", { textContent: p.x })] : []));
  b.append(el("span", { className: "graj" }, ik), podpis);
  b.onclick = () => {
    document.querySelectorAll("iframe.ekran").forEach(f => f.zamknij());   // gra tylko jeden film naraz
    const f = el("iframe", { className: "ekran", title: `Film: ${kto}`, allow: "autoplay; fullscreen; encrypted-media; picture-in-picture", allowFullscreen: true, src: `https://www.tiktok.com/player/v1/${id}?autoplay=1&rel=0&description=0&music_info=0&loop=1` });
    f.zamknij = () => f.replaceWith(b); b.replaceWith(f);
  };
  li.append(id ? b : odnosnik(n.l, "Obejrzyj na TikToku", "zrodlo"));
  if (p.x && p.x.length > 90) li.append(...tekst2(li, p.x, n.l));
  li.append(el("div", { className: "cichy liczby", textContent: [godzina(n, p), p.d && `${Math.floor(p.d / 60)}:${String(p.d % 60).padStart(2, "0")}`, liczby(p)].filter(Boolean).join(", ") }), stopka(n, "Otwórz na TikToku")); return li;
}
addEventListener("message", e => {   // gdy odtwarzacz jest gotowy, prosimy go o start, bo telefony czasem wstrzymują autoodtwarzanie
  if (e.origin !== "https://www.tiktok.com" || e.data?.type !== "onPlayerReady") return;
  e.source.postMessage({ "x-tiktok-player": true, type: "unMute" }, e.origin); e.source.postMessage({ "x-tiktok-player": true, type: "play" }, e.origin);
});
// Newsy: każdy wpis w tym samym układzie. Tytuł, zdjęcie, zajawka i cały artykuł, jeśli serwis go podaje.
function postRss(n, p, ulub) {
  const li = karta(n, "rss", ulub), google = /^Google/.test(n.z), m = google || !n.z ? /^([\s\S]*\S)\s+[-–]\s+([^-–]{2,40})$/.exec(n.t) : null;
  const zrodlo = m ? m[2] : n.z.replace(/^Google: /, ""), tytul = m ? m[1] : n.t.endsWith(` - ${n.z}`) ? n.t.slice(0, -n.z.length - 3) : n.t, g = (p.g || []).filter(bezp);
  li.append(el("div", { className: "wiersz" }, el("strong", { textContent: zrodlo }), el("span", { className: "cichy", textContent: godzina(n, p) })), el("h2", {}, odnosnik(n.l, tytul, "")));
  if (p.v) li.append(film(n, p, g, "Obejrzyj film w artykule"));
  else if (g.length) {
    const b = el("button", { type: "button", className: "foto", onclick: () => galeria(g, 0) }, obrazek(g[0], e => { if (n.i && e.target.src !== n.i && bezp(n.i)) e.target.src = n.i; else b.remove(); }));
    b.setAttribute("aria-label", g.length > 1 ? `Otwórz galerię, zdjęć: ${g.length}` : "Powiększ zdjęcie"); if (g.length > 1) b.append(el("span", { textContent: `Zdjęć: ${g.length}` })); li.append(b);
  }
  if (p.x) li.append(el("p", { className: "tresc zajawka", textContent: p.x }));
  if (p.y) {
    const klucz = n.l + "#y", x = li.querySelector(".zajawka"), calosc = p.x && !p.y.startsWith(p.x.replace(/(\.\.\.|…)$/, "").slice(0, 60)) ? p.x + "\n\n" + p.y : p.y;
    const b = el("button", { type: "button", className: "rozwin" }), ustaw = () => { const o = rozwiniete.has(klucz); if (x) x.textContent = o ? calosc : p.x; b.textContent = o ? "Zwiń artykuł" : "Czytaj całość tutaj"; b.setAttribute("aria-expanded", o); };
    if (x) { b.onclick = () => { rozwiniete.has(klucz) ? rozwiniete.delete(klucz) : rozwiniete.add(klucz); ustaw(); wroc_do(li, klucz); }; ustaw(); li.append(b); }
  }
  li.append(stopka(n, "Otwórz artykuł")); return li;
}
// Wykop: zdjęcie z tytułem, pod spodem opis wykopowicza.
function postWykop(n, p, ulub) {
  const li = karta(n, "wykop", ulub), g = (p.g || []).filter(bezp), w = el("div", { className: "znalezisko" }), tytul = n.t.replace(/ - Wykop$/, "");
  if (g.length) { const b = el("button", { type: "button", onclick: () => galeria(g, 0) }, obrazek(g[0], () => b.remove())); b.setAttribute("aria-label", "Powiększ zdjęcie"); w.append(b); }
  w.append(el("div", {}, el("div", { className: "cichy", textContent: `Wykop, ${godzina(n, p)}` }), el("h2", {}, odnosnik(n.l, tytul, "")))); li.append(w);
  if (p.x) li.append(...tekst2(li, p.x, n.l, "opis"));
  li.append(stopka(n, "Otwórz na Wykopie")); return li;
}
// Mały znak zakładki, z której pochodzi wpis: kopia ikony z paska u góry.
function znakDzialu(d) {
  const z = el("span", { className: "skad", title: NAZWY[d] }), ikona = document.querySelector(`nav button[data-p="${d}"]`).firstElementChild.cloneNode(true);
  z.append(ikona, el("span", { className: "ukryte", textContent: `Zakładka: ${NAZWY[d]}` })); return z;
}
const WIDOKI = { facebook: postFb, x: postX, tiktok: postTt, wykop: postWykop, newsy: postRss };
function rysujNewsy() {
  const wszystko = dzial === "wszystko";
  const mapa = new Map([...new Set(newsy.map(n => n.z))].map(z => [z, dzialZrodla(z)])), ulub = dzial === "ulubione", wDziale = ulub ? ulubione.filter(u => !u.w && !staryUlub(u)).map(u => ({ ...u, d: new Date(u.d) })) : wszystko ? newsy : newsy.filter(n => mapa.get(n.z) === dzial);
  const ile = {}, naj = {};
  for (const n of newsy) { const d = mapa.get(n.z), t = +n.d || 0; naj[d] = Math.max(naj[d] || 0, t); if (d !== dzial && t > (widziane[d] ?? Infinity)) ile[d] = (ile[d] || 0) + 1; naj.wszystko = Math.max(naj.wszystko || 0, t); if (!wszystko && t > (widziane.wszystko ?? Infinity)) ile.wszystko = (ile.wszystko || 0) + 1; }
  // Pierwsze otwarcie: wszystko, co już jest, uznajemy za widziane. Otwarta zakładka też jest widziana.
  if (newsy.length) for (const d in DZIALY) if (d === dzial ? !document.hidden : widziane[d] === undefined) widziane[d] = Math.max(widziane[d] || 0, naj[d] || 0);
  try { localStorage.setItem("radar-widziane", JSON.stringify(widziane)); } catch {} zaplanujWidziane();
  document.querySelectorAll("nav button").forEach(b => {
    const d = b.dataset.p; if (!(d in DZIALY)) return; b.querySelector(".liczba")?.remove();
    if (d !== dzial && ile[d]) { const l = el("span", { className: "liczba", textContent: ile[d] > 99 ? "99+" : ile[d] }); l.setAttribute("aria-label", `, nowych: ${ile[d]}`); b.append(l); }
  });
  const byl = $("z-newsow").value, nz = [...new Set(wDziale.map(n => n.z).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pl"));
  $("z-newsow").replaceChildren(new Option("Wszystkie źródła", ""), ...nz.map(n => new Option(n, n))); $("z-newsow").value = nz.includes(byl) ? byl : "";
  $("lejek").classList.toggle("brak", nz.length < 2); $("z-newsow").disabled = nz.length < 2; $("lejek").classList.toggle("aktywny", !!$("z-newsow").value); $("lupa").disabled = !wDziale.length;
  const q = bezOg($("szukaj-n").value.trim()), z = $("z-newsow").value, w = wDziale.filter(n => (!z || n.z === z) && (!q || bezOg(n.t).includes(q)));
  const swiezy = n => +n.d > (progi[wszystko ? dzial : mapa.get(n.z)] ?? Infinity);
  const noweTu = ulub ? 0 : w.filter(swiezy).length;
  const skad = [NAZWY[dzial], z].filter(Boolean).join(", ") + ". ";
  $("ile-n").textContent = w.length ? `${skad}${ulub ? "Zapisanych" : "Wpisów z ostatniej doby"}: ${w.length}${noweTu ? `, nowych od ostatniej wizyty: ${noweTu}` : ""}` : wDziale.length ? "Nic nie pasuje. Zmień hasło albo źródło." : DZIALY[dzial] || "";
  znakExtra();
  const kiedy = n => posty[n.l]?.k * 1000 || +n.d; if (["facebook", "tiktok", "x"].includes(dzial)) w.sort((a, b) => kiedy(b) - kiedy(a));
  $("newsy").classList.toggle("znaki", wszystko || ulub);
  $("newsy").replaceChildren(...w.slice(0, ilePokaz).map(n => {
    const d = mapa.get(n.z) || dzialZrodla(n.z), li = n.r ? postRss(n, n.p || zTytulu(n), ulub) : WIDOKI[d](n, posty[n.l] || n.p || zTytulu(n), ulub);
    if (wszystko || ulub) li.append(znakDzialu(d)); return li;
  }));
  $("wiecej").hidden = w.length <= ilePokaz;
}
function szukanie(otworz) {
  $("wiersz-szukaj").hidden = !otworz; $("lupa").setAttribute("aria-expanded", otworz); $("lupa").setAttribute("aria-label", otworz ? "Zamknij szukanie" : "Szukaj");
  if (otworz) $("szukaj-n").focus(); else if ($("szukaj-n").value) { $("szukaj-n").value = ""; $("szukaj-n").oninput(); }
}
$("lupa").onclick = () => szukanie($("wiersz-szukaj").hidden);
$("szukaj-n").onkeydown = e => { if (e.key === "Escape") { szukanie(false); $("lupa").focus(); } else if (e.key === "Enter") e.target.blur(); };
$("szukaj-n").oninput = $("z-newsow").onchange = () => { ilePokaz = 100; rysujNewsy(); scrollTo(0, 0); };
$("wiecej").onclick = () => { ilePokaz += 100; rysujNewsy(); };
function opisStanu(z) {
  const r = raport[z.nazwa];
  if (!z.on) return ["Wyłączone", "cichy"];
  if (!r) return ["Jeszcze niesprawdzone", "cichy"];
  if (r.stan === "OK") return [`Działa, wpisów: ${r.n}`, "cichy ok"];
  if (r.stan === "CZEKA") return [/^(x(lista|profil)|facebook|tiktok):/.test(z.adres) ? r.uwagi[0].toUpperCase() + r.uwagi.slice(1) : "Czeka na swoją kolej", "cichy"];
  if (r.stan === "PUSTY") return [/^(facebook|tiktok):/.test(z.adres) ? "Brak nowych postów. Jeśli to się powtarza, sprawdź nazwę" : "Działa, ale teraz jest pusty", "cichy"];
  return [`Nie działa: ${/APIFY_TOKEN/.test(r.uwagi) ? "brakuje klucza Apify" : /401/.test(r.uwagi) && /^(x(lista|profil)|facebook|tiktok):/.test(z.adres) ? "Apify odrzuca klucz" : /402/.test(r.uwagi) ? "wyczerpany limit Apify" : /40[13]/.test(r.uwagi) ? "portal blokuje dostęp" : /429/.test(r.uwagi) ? "serwis chwilowo odmawia": /404/.test(r.uwagi) ? "zły adres" : /Parse/.test(r.uwagi) ? "to nie jest kanał RSS" : r.uwagi}`, "cichy blad"];
}
let sekcja = "newsy";
const adresWidoczny = a => a.replace(/^xprofil:\s*@?/, "x.com/").replace(/^xlista:\s*/, "x.com/i/lists/").replace(/^facebook:\s*/, "facebook.com/").replace(/^tiktok:\s*@?/, "tiktok.com/@").replace(/^google:\s*site:/, "Google News: ").replace(/^google:\s*/, "Google News: ");
function rysuj() {
  const q = $("szukaj").value.trim().toLowerCase(), w = []; let ile = 0;
  linie.forEach((l, i) => {
    const z = l !== null && czytaj(l); if (!z || dzialWpisu(z) !== sekcja) return;
    ile++; if (q && !(z.nazwa + z.adres).toLowerCase().includes(q)) return;
    const zmien = p => { linie[i] = pisz({ ...z, ...p }); rysuj(); };
    const [t, k] = opisStanu(z);
    const c = el("input", { type: "checkbox", checked: z.on, onchange: e => zmien({ on: e.target.checked }) }); c.setAttribute("aria-label", `Włączone: ${z.nazwa}`);
    const u = el("button", { className: "usun", textContent: "Usuń", onclick: () => { linie[i] = null; rysuj(); } }); u.setAttribute("aria-label", `Usuń ${z.nazwa}`);
    w.push(el("li", { className: `${stare.has(l) ? "" : "zmiana"} ${z.on ? "" : "off"}` }, c,
      el("div", {}, el("div", { className: "nazwa", textContent: z.nazwa.replace(/^(X|Facebook|TikTok): /, "") }), el("div", { className: "cichy adres", textContent: adresWidoczny(z.adres), title: z.adres }), el("div", { className: k, textContent: t })), u));
  });
  $("szukaj").hidden = ile < 8 && !q;
  $("t-lista").textContent = ile ? `Dodane: ${ile}` : "Dodane";
  $("lista").replaceChildren(...(w.length ? w.reverse() : [el("li", { className: "pusto", textContent: q ? "Nic nie pasuje do wyszukiwania." : "Nic tu jeszcze nie ma." })]));
  pasek();
}
const zmienione = () => linie.length && tekst() !== pliki["zrodla.txt"].stary ? ["zrodla.txt"] : [];
function pasek() { const z = zmienione(); $("ustaw").classList.toggle("zmiany", z.length > 0); $("ustaw").setAttribute("aria-label", z.length ? "Ustawienia, masz niezapisane zmiany" : "Ustawienia"); $("pasek").hidden = !z.length; $("ile").textContent = "Masz niezapisane zmiany"; }

$("zapisz").onclick = async () => {
  $("zapisz").disabled = true;
  try {
    for (const p of zmienione()) {
      let t = tekst();
      const wyslij = () => api(p, { method: "PUT", body: JSON.stringify({ message: "Zmiana w aplikacji ASZdziennik", content: do64(t), sha: pliki[p].sha, branch: GALAZ }) });
      const j = await wyslij().catch(async e => { if (e.kod !== 409 && e.kod !== 422) throw e; await odswiezZrodla(); t = tekst(); return wyslij(); });
      pliki[p] = { sha: j.content.sha, stary: t };
    }
    ustawZrodla(); rysuj(); info("Zapisano. Nowe źródła zostaną sprawdzone w ciągu 2–3 minut.");
    setTimeout(odswiezWyniki, 180000);
  } catch (e) { info(e.message || "Brak internetu. Zmiany nie zostały zapisane.", true); }
  $("zapisz").disabled = false;
};
$("cofnij").onclick = () => { ustawZrodla(); rysuj(); };
$("szukaj").oninput = rysuj;

const LIMITY = { xprofil: 30, facebook: 15, tiktok: 15 };
// Pole: etykieta, przykład, podpowiedź. „nazwa” pokazuje drugie pole, reszta nazywa się sama.
const SEKCJE = {
  newsy: { tytul: "Dodaj źródło newsów", typy: {
    rss: ["Kanał RSS", "Adres kanału RSS", "https://portal.pl/feed", "Najczęściej to adres portalu z końcówką /feed, /rss lub /rss.xml.", true],
    portal: ["Portal bez RSS", "Adres portalu", "portal.pl", "Newsy z tego portalu znajdzie Google News.", true],
    temat: ["Temat lub osoba", "Imię i nazwisko lub hasło", "Skolim, Filip Chajzer", "Kilka haseł oddziel przecinkami.", true] } },
  x: { tytul: "Dodaj z X", typy: {
    xlista: ["Lista", "Link do listy na X", "https://x.com/i/lists/123…", "Lista musi być publiczna. Pobieram z niej 25 najnowszych postów 3 razy dziennie w dni robocze."],
    xprofil: ["Profile", "Profile z X", "@profil lub link, może być kilka", "Profile zapiszą się, ale ich posty nie są jeszcze podłączone. Na razie dodawaj je do swojej listy na X."] } },
  facebook: { tytul: "Dodaj strony z Facebooka", typy: { facebook: ["Strony", "Strony z Facebooka", "nazwa strony lub link, może być kilka", "Działają publiczne strony, do 15. Prywatnych profili i grup nie da się pobrać."] } },
  tiktok: { tytul: "Dodaj profile z TikToka", typy: { tiktok: ["Profile", "Profile z TikToka", "@profil lub link, może być kilka", "Działają publiczne profile, do 15."] } },
  wykop: { tytul: "Dodaj kanał z Wykopu", typy: { wykop: ["Kanał RSS", "Adres kanału RSS z Wykopu", "https://wykop.pl/…", "Strona główna Wykopu jest już podłączona. Tu dodasz inny kanał RSS z tego serwisu.", true] } } };
const PROFILE = {
  xprofil: { wzor: /^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/@?(\w{1,15})(?:[/?#].*)?$/i, sam: /^@?(\w{1,15})$/, zle: /^(i|home|search|explore|hashtag|intent|settings)$/i, wpis: n => [`X: @${n}`, `xprofil: ${n}`] },
  facebook: { wzor: /^(?:https?:\/\/)?(?:www\.|m\.|web\.)?(?:facebook|fb)\.com\/(profile\.php\?id=\d+|(?:people\/[^/?#]+\/\d+)|[\w.-]{2,80})(?:[/?#&].*)?$/i, sam: /^@?([\w.-]{2,80})$/, zle: /^(groups|watch|share|events|pages|reel|photo|login)$/i, wpis: n => [`Facebook: ${n.replace(/^profile\.php\?id=/, "profil ").replace(/^people\/([^/]+)\/.*/, "$1")}`, `facebook: ${n}`] },
  tiktok: { wzor: /^(?:https?:\/\/)?(?:www\.|m\.)?tiktok\.com\/@([\w.]{2,24})(?:[/?#].*)?$/i, sam: /^@?([\w.]{2,24})$/, zle: /^$/, wpis: n => [`TikTok: @${n}`, `tiktok: ${n}`] } };
const typTeraz = () => SEKCJE[sekcja].typy[$("typ").value];
$("typ").onchange = () => {
  const [, l, p, h, nazwa] = typTeraz(); $("l-adres").textContent = l; $("adres").placeholder = p; $("h-adres").textContent = h;
  $("wiersz-nazwa").hidden = !nazwa; $("nazwa").required = !!nazwa;
};
$("dodaj").onsubmit = e => {
  e.preventDefault();
  if (!pliki["zrodla.txt"].sha) return info("Lista źródeł jest chwilowo niedostępna. Spróbuj, gdy GitHub znów odpowie.", true);
  const typ = $("typ").value, v = $("adres").value.trim(), nowe = [], mam = linie.filter(l => l !== null).map(czytaj).filter(Boolean);
  const jest = (nazwa, adres) => [...mam, ...nowe].find(z => z.adres.toLowerCase() === adres.toLowerCase() || z.nazwa.toLowerCase() === nazwa.toLowerCase());
  if (PROFILE[typ]) {
    const { wzor, sam, zle, wpis } = PROFILE[typ], nieznane = []; let byly = 0;
    for (const c of v.split(/[\s,;]+/).filter(Boolean)) {
      const m = wzor.exec(c) || sam.exec(c); if (!m || zle.test(m[1])) { nieznane.push(c); continue; }
      const [nazwa, adres] = wpis(m[1]); if (jest(nazwa, adres)) byly++; else nowe.push({ nazwa, adres });
    }
    if (nieznane.length) return info(`Nie rozpoznaję: ${nieznane.slice(0, 3).join(", ")}. Wpisz samą nazwę albo wklej link.`, true);
    if (!nowe.length) return info(byly ? "To już jest na liście." : "Wpisz przynajmniej jedną nazwę.", true);
    if (LIMITY[typ] && mam.filter(z => z.adres.startsWith(typ + ":")).length + nowe.length > LIMITY[typ]) return info(`Możesz mieć tu najwyżej ${LIMITY[typ]} pozycji, bo tyle mieści darmowy limit.`, true);
  } else {
    let nazwa = $("nazwa").value.replace(/[|\r\n]/g, " ").trim(), adres;
    if (typ === "xlista") {
      const m = /lists\/(\d{5,})|^(\d{5,})$/.exec(v);
      if (!m) return info("To nie wygląda na link do listy. Powinien wyglądać tak: https://x.com/i/lists/123…", true);
      if (mam.some(z => z.on && z.adres.startsWith("xlista:"))) return info("Możesz mieć jedną listę z X naraz. Najpierw usuń lub wyłącz obecną.", true);
      adres = "xlista: " + (m[1] || m[2]); nazwa = mam.some(z => z.nazwa === "X: moja lista") ? `X: lista ${m[1] || m[2]}` : "X: moja lista";
    } else if (typ === "temat") {
      const h = v.replace(/["|]/g, "").split(",").map(x => x.trim()).filter(Boolean);
      if (!h.length) return info("Wpisz przynajmniej jedno hasło.", true);
      if (h.join(" ").split(/\s+/).length > 12) return info("Za dużo słów. Google czyta około 12, więc podziel to na dwa źródła.", true);
      adres = "google: " + h.map(x => /\s/.test(x) ? `"${x}"` : x).join(" OR ");
    } else {
      let u; try { u = new URL(/^https?:\/\//i.test(v) ? v : "https://" + v); } catch {}
      if (!u || !u.hostname.includes(".")) return info("To nie wygląda na adres strony. Wpisz np. https://portal.pl/feed.", true);
      if (typ === "wykop" && !/(^|\.)wykop\.pl$/i.test(u.hostname)) return info("To nie jest adres z Wykopu. Inne kanały RSS dodasz w sekcji Newsy.", true);
      adres = typ === "portal" ? `google: site:${u.hostname.replace(/^www\./, "")}` : u.href.replace(/\|/g, "%7C");
      if (typ === "wykop" && !/wykop/i.test(nazwa)) nazwa = "Wykop: " + nazwa;
    }
    if (adres.startsWith("google:") && !/^google/i.test(nazwa)) nazwa = "Google: " + nazwa;
    const d = jest(nazwa, adres); if (d) return info(`Masz już takie źródło: ${d.nazwa}.`, true);
    nowe.push({ nazwa, adres });
  }
  for (const z of nowe) linie.push(pisz({ on: true, tryb: "wszystko", ...z }));
  const gdzie = dzialWpisu(nowe[0]);
  info(gdzie === sekcja ? "" : "Dodano. To źródło znajdziesz w innej sekcji, bo jego adres pasuje do innej zakładki.");
  $("adres").value = $("nazwa").value = $("szukaj").value = ""; rysuj(); $("adres").focus();
};
// Dodatkowa zakładka: jej nazwa i treść są tylko w prywatnym zakladka.json. Bez tego pliku zakładki nie ma.
let extra = null, extraSha = "";
const wpisyExtra = () => (Array.isArray(extra?.wpisy) ? extra.wpisy : []).filter(w => Date.parse(w?.czas)).sort((a, b) => Date.parse(b.czas) - Date.parse(a.czas));
async function wczytajExtra() {
  if (!klucz) return;
  try {
    const j = await api("zakladka.json");
    if (j.sha === extraSha) return;
    extra = JSON.parse(z64(j.content)); extraSha = j.sha;
  } catch (e) { if (e.kod !== 404) return; extra = null; extraSha = ""; }
  rysujExtra();
}
function znakExtra() {
  if (!extra?.nazwa) return;
  const b = $("notatki"), w = wpisyExtra(); let nowe = w.filter(x => Date.parse(x.czas) > (widziane.extra || 0)).length;
  if (nowe && dzial === "extra" && !document.hidden) {
    widziane.extra = Date.parse(w[0].czas); nowe = 0;
    try { localStorage.setItem("radar-widziane", JSON.stringify(widziane)); } catch {} zaplanujWidziane();
  }
  b.classList.toggle("nowe", nowe > 0);
  b.setAttribute("aria-label", nowe ? `${extra.nazwa}, nieprzeczytane: ${nowe}` : extra.nazwa);
}
// Pozycja z zakładki jako wpis: kciuki i serduszko działają na niej tak samo jak na tym samym newsie.
function wpisExtra(p, czas) {
  const n = newsy.find(x => x.l === p.link);
  let z = n?.z || ""; if (!z) try { z = new URL(p.link).hostname.replace(/^www\./, ""); } catch {}
  const d = n?.d || new Date(czas), g = posty[p.link]?.g || (n?.i ? [n.i] : []);
  return { t: String(p.tytul), l: p.link, z: z.replace(/^Google: /, ""), i: n?.i || "", d, r: 1, p: { x: [p.tekst, p.uwaga].filter(Boolean).join("\n\n"), g, k: Math.floor(+d / 1000) } };
}
function pozycjaExtra(p, czas) {
  return el("li", {},
    ...(p.tytul ? [el("h4", {}, p.link ? odnosnik(p.link, p.tytul) : String(p.tytul))] : []),
    ...(p.tekst ? [el("p", { textContent: p.tekst })] : []),
    ...(p.uwaga ? [el("p", { className: "cichy", textContent: p.uwaga })] : []),
    ...(p.tytul && /^https?:\/\//.test(p.link || "") ? [reakcje(wpisExtra(p, czas))] : []));
}
function rysujExtra() {
  const b = $("notatki");
  if (!extra?.nazwa) { $("dol").hidden = true; $("extra").replaceChildren(); if (dzial === "extra") pokaz("wszystko"); return; }
  $("dol").hidden = false; b.title = extra.nazwa;
  const stan = new Map([...$("extra").querySelectorAll("details")].map(d => [d.dataset.id, d.open])), dzis = new Date().toDateString();
  const kiedy = t => { const d = new Date(t); return d.toLocaleString("pl-PL", d.toDateString() === dzis ? { hour: "2-digit", minute: "2-digit" } : { weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" }); };
  $("extra").replaceChildren(...wpisyExtra().map((w, i) => {
    const s = el("summary", {}, ...(Date.parse(w.czas) > (progi.extra || 0) ? [el("em", { textContent: "Nowy" })] : []), el("strong", { textContent: kiedy(w.czas) }), el("span", { textContent: w.tytul || "" }));
    const d = el("details", { open: stan.has(w.czas) ? stan.get(w.czas) : i === 0 }, s,
      ...(w.sekcje || []).flatMap(x => [el("h3", { textContent: x.nazwa }), el("ul", {}, ...(x.pozycje || []).map(q => pozycjaExtra(q, w.czas)))]),
      ...(w.stopka ? [el("p", { className: "pomoc", textContent: w.stopka })] : []));
    d.dataset.id = w.czas;
    return el("li", {}, d);
  }));
  znakExtra();
}
let poprzedni = "wszystko", przedExtra = "wszystko";
function pokaz(p) {
  if (p === "extra" && dzial !== "extra" && dzial !== "ulubione") przedExtra = dzial;
  $("notatki").setAttribute("aria-pressed", p === "extra");
  $("p-newsy").hidden = p === "extra"; $("p-extra").hidden = p !== "extra";
  const wUlub = p === "ulubione"; if (!wUlub) poprzedni = p;
  $("ulub").setAttribute("aria-pressed", wUlub); $("ulub").setAttribute("aria-label", wUlub ? "Wróć z ulubionych" : "Ulubione"); $("ulub").title = wUlub ? "Wróć" : "Ulubione";
  document.querySelectorAll("nav button").forEach(b => { const t = b.dataset.p === p; b.setAttribute("aria-selected", t); if (t) b.scrollIntoView({ block: "nearest", inline: "nearest" }); });
  const juz = dzial === p;
  if (!juz) progi = { ...widziane }; dzial = p; ilePokaz = 100; $("szukaj-n").value = ""; szukanie(false); $("z-newsow").value = ""; rysujNewsy(); if (p === "extra") rysujExtra(); scrollTo(0, 0);
}
function rysujArchiwum() {
  const dzien = t => new Date(t).toLocaleDateString("pl-PL", { day: "numeric", month: "long", year: "numeric" });
  const blok = (tytul, lista, kiedy, pusto) => el("div", { className: "panel" }, el("h2", { textContent: `${tytul} (${lista.length})` }),
    lista.length ? el("ul", {}, ...lista.map(u => el("li", {}, odnosnik(u.l, u.t, ""), el("div", { className: "cichy", textContent: [u.z, kiedy(u)].filter(Boolean).join(", ") }), reakcje({ ...u, d: new Date(u.d) }))))
      : el("p", { className: "pomoc", textContent: pusto }));
  $("archiwum").replaceChildren(
    blok("Wykonane publikacje", ulubione.filter(u => u.w).sort((a, b) => b.w - a.w), u => `opublikowane ${dzien(u.w)}`, "Stuknij ptaszek przy polubionym wpisie, z którego powstała publikacja, a trafi tutaj."),
    blok("Starsze polubienia", ulubione.filter(u => !u.w && staryUlub(u)), u => `polubione ${dzien(u.k)}`, "Tu trafiają polubienia sprzed co najmniej 7 dni."));
}
function ustawienia(u) {
  if (!$("panel").open) { info(""); $("panel").showModal(); }
  const konto = u === "klucz", archiwum = u === "archiwum", inne = konto || archiwum; if (!inne) sekcja = u in SEKCJE ? u : "newsy";
  document.querySelectorAll(".dzialy button").forEach(b => b.setAttribute("aria-selected", b.dataset.u === (inne ? u : sekcja)));
  $("p-zrodla").hidden = inne; $("p-klucz").hidden = !konto; $("p-archiwum").hidden = !archiwum; $("info-u").hidden = true;
  if (konto) return polaczenie();
  if (archiwum) return rysujArchiwum();
  const { tytul, typy } = SEKCJE[sekcja], k = Object.keys(typy);
  $("t-dodaj").textContent = tytul; $("typ").replaceChildren(...k.map(x => new Option(typy[x][0], x))); $("wiersz-typ").hidden = k.length < 2;
  $("adres").value = $("nazwa").value = $("szukaj").value = ""; $("typ").onchange(); rysuj();
}
$("ustaw").onclick = () => ustawienia(dzial === "ulubione" ? poprzedni : dzial);
$("ulub").onclick = () => pokaz(dzial === "ulubione" ? poprzedni : "ulubione");
$("notatki").onclick = () => pokaz(dzial === "extra" ? przedExtra : "extra");
$("zamknij-g").onclick = () => $("galeria").close(); $("galeria").onclick = e => { if (e.target.tagName !== "IMG" && !e.target.closest("button")) $("galeria").close(); };
$("zamknij").onclick = () => $("panel").close();
$("panel").onclick = e => { if (e.target === $("panel")) $("panel").close(); };
document.querySelectorAll(".dzialy button").forEach(b => b.onclick = () => ustawienia(b.dataset.u));
document.querySelectorAll("nav button").forEach(b => b.onclick = () => pokaz(b.dataset.p));
function zapamietaj(k) { try { k ? localStorage.setItem("radar-klucz", k) : localStorage.removeItem("radar-klucz"); } catch {} klucz = k; }
// Powiadomienia: adres tego urządzenia trafia do odbiorcy.json w prywatnym repozytorium, a wysyła je powiadom.py.
const pushDziala = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const subskrypcja = async () => { try { return await (await navigator.serviceWorker.getRegistration("./"))?.pushManager.getSubscription() ?? null; } catch { return null; } };
async function zapiszOdbiorce(e, dodaj) {
  for (let proba = 0; ; proba++) {
    let sha, lista = [];
    try { const j = await api("odbiorcy.json"); sha = j.sha; lista = JSON.parse(z64(j.content)).odbiorcy || []; } catch (x) { if (x.kod !== 404) throw x; }
    const jest = lista.some(o => o.e === e); if (jest === dodaj) return;
    const nowa = dodaj ? [...lista, { e, k: Math.floor(Date.now() / 1000) }].slice(-20) : lista.filter(o => o.e !== e);
    try { await api("odbiorcy.json", { method: "PUT", body: JSON.stringify({ message: "Powiadomienia: lista urządzeń", content: do64(JSON.stringify({ odbiorcy: nowa }) + "\n"), branch: GALAZ, ...(sha ? { sha } : {}) }) }); return; }
    catch (x) { if (proba > 2 || ![409, 422].includes(x.kod)) throw x; }
  }
}
async function wlaczPush() {
  const zgoda = await Notification.requestPermission();   // musi być pierwsze: przeglądarka wymaga stuknięcia
  if (zgoda !== "granted") throw new Error("Powiadomienia są zablokowane. Włącz je w ustawieniach telefonu albo przeglądarki dla ASZdziennika i spróbuj ponownie.");
  const r = await navigator.serviceWorker.register("sw.js", { scope: "./" }); await navigator.serviceWorker.ready;
  const { klucz: k } = JSON.parse(await pobierz("push.json")), bajty = Uint8Array.from(atob(k.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
  let sub = await r.pushManager.getSubscription(); const stary = sub?.options?.applicationServerKey;
  if (stary && String(new Uint8Array(stary)) !== String(bajty)) { await sub.unsubscribe(); sub = null; }
  sub ??= await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bajty });
  await zapiszOdbiorce(sub.endpoint, true); doLokalnych("asz-push", sub.endpoint);
}
async function wylaczPush() {
  const sub = await subskrypcja(), e = sub?.endpoint || zLokalnych("asz-push", null);
  if (e) await zapiszOdbiorce(e, false); try { await sub?.unsubscribe(); localStorage.removeItem("asz-push"); } catch {}
}
async function probnyPush() {
  let sha; try { sha = (await api("powiadomienie.txt")).sha; } catch (x) { if (x.kod !== 404) throw x; }
  await api("powiadomienie.txt", { method: "PUT", body: JSON.stringify({ message: "Próbne powiadomienie", content: do64(`proba ${Date.now()}\n`), branch: GALAZ, ...(sha ? { sha } : {}) }) });
}
// Przeglądarka czasem wymienia adres urządzenia: przy starcie sprawdzamy, czy zapisany jest nadal aktualny.
async function pilnujPush() {
  const byl = zLokalnych("asz-push", null); if (!byl || !pushDziala() || Notification.permission !== "granted") return;
  try { navigator.serviceWorker.register("sw.js", { scope: "./" }); const sub = await subskrypcja(); if (sub && sub.endpoint !== byl) { await zapiszOdbiorce(sub.endpoint, true); await zapiszOdbiorce(byl, false); doLokalnych("asz-push", sub.endpoint); } } catch {}
}
function sekcjaPush() {
  const d = el("div", { className: "panel" }), iphone = /iPhone|iPad/.test(navigator.userAgent) || navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform), zIkony = navigator.standalone || matchMedia("(display-mode: standalone)").matches;
  const opis = el("p", { className: "pomoc" }), stan = el("p", { className: "pomoc" }); stan.setAttribute("role", "status");
  d.append(el("h2", { textContent: "Powiadomienia" }), opis);
  if (iphone && !zIkony) { opis.textContent = "Na iPhonie działają tylko w aplikacji z ekranu początkowego. W Safari stuknij „Udostępnij”, potem „Do ekranu początkowego”, otwórz ASZdziennik z nowej ikony i wróć tutaj."; return d; }
  if (!pushDziala()) { opis.textContent = "Ta przeglądarka ich nie obsługuje. Na komputerze użyj Safari, Chrome albo Firefoksa, na iPhonie potrzebny jest iOS 16.4 lub nowszy."; return d; }
  opis.textContent = "„Przejrzyj najnowsze treści” w dni robocze o 9:00, 12:00 i 14:00. Ustawienie dotyczy tylko tego urządzenia.";
  const glowny = el("button", { className: "btn" }), proba = el("button", { className: "btn lekki", textContent: "Wyślij próbne" }), rzad = el("div", { className: "przyciski" }, glowny, proba); d.append(rzad, stan);
  let wl = false; const pokazStan = () => { glowny.textContent = wl ? "Wyłącz powiadomienia" : "Włącz powiadomienia"; glowny.className = wl ? "btn lekki" : "btn"; proba.hidden = !wl; };
  const praca = async (f, ok) => { glowny.disabled = proba.disabled = true; stan.className = "pomoc"; stan.textContent = "Chwilę…"; try { await f(); stan.textContent = ok; } catch (e) { stan.className = "pomoc blad"; stan.textContent = e.message || "Nie udało się. Sprawdź internet i spróbuj ponownie."; } glowny.disabled = proba.disabled = false; pokazStan(); };
  glowny.onclick = () => praca(async () => { await (wl ? wylaczPush() : wlaczPush()); wl = !wl; }, wl ? "Wyłączone na tym urządzeniu." : "Włączone na tym urządzeniu.");
  proba.onclick = () => praca(probnyPush, "Wysłane. Przyjdzie w ciągu minuty, możesz zamknąć aplikację.");
  pokazStan(); subskrypcja().then(s => { wl = !!s && !!zLokalnych("asz-push", null) && Notification.permission === "granted"; pokazStan(); }); return d;
}
if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", e => { if (e.data === "wszystko" && $("login").hidden) { if ($("panel").open && !zmienione().length) $("panel").close(); if ($("galeria").open) $("galeria").close(); pokaz("wszystko"); } });
function polaczenie() {
  $("klucz").replaceChildren(sekcjaPush(), el("h2", { textContent: "Zalogowano" }), el("p", { textContent: "Klucz jest zapisany tylko na tym urządzeniu. Źródła, oceny i wpisy leżą w prywatnym repozytorium." }),
    el("p", { className: "pomoc", textContent: "Ulubione, oceny, źródła i liczniki nowych wpisów są wspólne dla wszystkich urządzeń, na których się zalogujesz. Tytuły, leady i linki do widgetów są publiczne." }),
    el("p", { className: "pomoc", textContent: `Zapytania do GitHuba z tego urządzenia w ostatniej godzinie: ${zapytania.filter(t => t > Date.now() - 36e5).length}.${limitKonta ? ` Całe konto: ${limitKonta.u} z ${limitKonta.z}, limit odnowi się o ${godz(limitKonta.od)}.` : ""}` }),
    el("button", { className: "btn lekki", textContent: "Wyloguj", onclick: async () => {
      if ((Object.keys(czekajace).length || Object.keys(ulubCzek).length) && !confirm("Część ulubionych lub ocen nie została jeszcze wysłana i zniknie. Wylogować mimo to?")) return;
      try { localStorage.removeItem("asz-oceny"); localStorage.removeItem("asz-czekajace"); localStorage.removeItem("asz-ulubione"); localStorage.removeItem("asz-ulub-czek"); } catch {} if (zLokalnych("asz-push", null)) await Promise.race([wylaczPush().catch(() => {}), new Promise(r => setTimeout(r, 6000))]); await usunKopie(); zapamietaj(null); location.reload(); } }));
}
$("nowy-klucz").href = "https://github.com/settings/personal-access-tokens/new?" + new URLSearchParams({ name: "ASZdziennik", description: "Logowanie do aplikacji", target_name: REPO.split("/")[0], expires_in: "365", contents: "write" });
function logowanie(blad = "", ponow = false) {
  extra = null; extraSha = ""; rysujExtra();
  zamek(true); if ($("panel").open) $("panel").close(); $("blad-logowania").textContent = blad; $("blad-logowania").hidden = !blad; if (blad) $("pomoc-login").open = true;
  $("ponow").hidden = !ponow; $("f-login").hidden = ponow; $("pomoc-login").hidden = ponow;
  $("login").hidden = false;
}
async function diagnoza(k, x) {
  if (/^(ghp_|gho_)/.test(k)) return "To klucz starego typu (classic). Potrzebny jest „fine-grained”, który zaczyna się od github_pat_.";
  if (!k.startsWith("github_pat_")) return `To nie wygląda na klucz GitHuba: powinien zaczynać się od github_pat_, a wklejony tekst ma ${k.length} znaków i zaczyna się inaczej.`;
  if (x.kod === 401) return `GitHub nie rozpoznaje tego klucza (błąd 401, znaków: ${k.length}, zwykle jest 93). Został usunięty, wygenerowany ponownie albo skopiowany nie w całości.`;
  const pytaj = async u => { try { const r = await fetch("https://api.github.com/" + u, { cache: "no-store", headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${k}` } }); return r.ok ? await r.json() : null; } catch { return null; } };
  const [kto, repo] = await Promise.all([pytaj("user"), pytaj(`repos/${REPO}`)]);
  if (kto && kto.login !== REPO.split("/")[0]) return `Ten klucz należy do konta ${kto.login}, a dane są na koncie ${REPO.split("/")[0]}.`;
  if (repo) return `Klucz widzi repozytorium, ale nie może czytać plików (błąd ${x.kod}). Na GitHubie dodaj uprawnienie „Contents: Read and write” i kliknij „Update”.`;
  return `Klucz jest ważny, ale nie obejmuje repozytorium aszdziennik-dane (błąd ${x.kod}). Na GitHubie wejdź w ten klucz, kliknij „Edit”, wybierz „Only select repositories”, zaznacz aszdziennik-dane i kliknij „Update”.`;
}
$("ponow").onclick = () => location.reload();
$("f-login").onsubmit = async e => {
  e.preventDefault(); const k = $("pole-klucz").value.replace(/\s/g, ""), b = $("f-login").querySelector("button"); if (!k) return;
  b.disabled = true; klucz = k;
  try { await Promise.all(Object.keys(pliki).map(wczytajPlik)); zapamietaj(k); $("pole-klucz").value = ""; $("login").hidden = true; ustawZrodla(); rysuj(); zamek(false); await wczytajWidziane(true); odswiezWyniki(); wczytajOceny(); wczytajUlub(); }
  catch (x) { const opis = x.kod === 429 ? x.message : x.kod ? await diagnoza(k, x) : `Brak połączenia z GitHubem (${x.message || "nieznany błąd"}). Sprawdź internet i blokady reklam.`; klucz = null; logowanie(opis); }
  b.disabled = false;
};
window.addEventListener("beforeunload", e => { if (zmienione().length) e.preventDefault(); });
start();
document.addEventListener("visibilitychange", () => { if (!klucz || zastepczy || !$("login").hidden) return; if (!document.hidden) { rysujNewsy(); synchronizuj(); if (Date.now() - zebrano > 45 * 6e4) odswiezWyniki(); } else { wyslijWidziane(); if (Object.keys(czekajace).length) { clearTimeout(zegarOcen); wyslijOceny(); } if (Object.keys(ulubCzek).length) { clearTimeout(zegarUlub); wyslijUlub(); } } });
// Synchronizacja na bieżąco: co 10 s pytamy tylko, czy w repozytorium coś się zmieniło. Odpowiedź „bez zmian” (304) nie zużywa limitu GitHuba.
let znacznik = "", stanRepo = "", sprawdzam = false, przerwaDo = 0;
async function synchronizuj() {
  if (document.hidden || !klucz || zastepczy || sprawdzam || !$("login").hidden || Date.now() < przerwaDo) return;
  sprawdzam = true;
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/commits/${GALAZ}`, { cache: "no-store", headers: { Accept: "application/vnd.github.sha", Authorization: `Bearer ${klucz}`, ...(znacznik ? { "If-None-Match": znacznik } : {}) } });
    if (r.status !== 304) policz(r);
    if (r.ok) {
      const teraz = (await r.text()).trim();
      if (teraz !== stanRepo) { await odswiezZrodla(); await Promise.all([odswiezWyniki(), wczytajOceny(), wczytajUlub(), wczytajWidziane(), wczytajExtra()]); stanRepo = teraz; }
      znacznik = r.headers.get("etag") || "";
    } else if (r.status !== 304) przerwaDo = Math.max(Date.now() + 60000, r.headers.get("x-ratelimit-remaining") === "0" ? +r.headers.get("x-ratelimit-reset") * 1000 + 5000 : 0);
  } catch { znacznik = ""; przerwaDo = Date.now() + 20000; }
  sprawdzam = false;
}
setInterval(synchronizuj, 10000);
setInterval(() => { if (!document.hidden && klucz && !zastepczy && $("login").hidden) { stanRepo = znacznik = ""; synchronizuj(); } }, 600000);

// Nowa wersja aplikacji wczytuje się sama, gdy nic nie jest w trakcie edycji.
const WERSJA = +(/v=(\d+)/.exec(document.querySelector('script[src^="app.js"]').src)?.[1] || 0);
let wersjaSprawdzona = 0;
$("wersja").textContent = `Wersja ${WERSJA}`;
$("aktualizuj").onclick = async () => { $("aktualizuj").disabled = true; $("aktualizuj").textContent = "Sprawdzam…"; await sprawdzWersje(true); $("aktualizuj").disabled = false; $("aktualizuj").textContent = "Masz najnowszą"; };
async function sprawdzWersje(recznie) {
  if (recznie !== true && (document.hidden || Date.now() - wersjaSprawdzona < 60000)) return; wersjaSprawdzona = Date.now();
  try {
    const r = await fetch(`./?w=${Date.now()}`, { cache: "no-store" }); if (!r.ok) return;
    const nowa = +(/app\.js\?v=(\d+)/.exec(await r.text())?.[1] || 0);
    if (nowa <= WERSJA || recznie !== true && new URL(location.href).searchParams.get("w") === String(nowa)) return;
    if (recznie !== true && $("panel").open || zmienione().length || $("pole-klucz").value || $("szukaj-n").value) { wersjaSprawdzona = 0; return; }
    location.replace(`./?w=${nowa}${recznie === true ? "&t=" + Date.now() : ""}`); if (recznie === true) await new Promise(() => {});
  } catch {}
}
sprawdzWersje();
document.addEventListener("visibilitychange", sprawdzWersje);
setInterval(sprawdzWersje, 300000);

// Powrót do aplikacji po dłuższej przerwie to nowe wejście: znów zaczynamy od „Wszystko”.
let schowana = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { schowana = Date.now(); return; }
  if (schowana && Date.now() - schowana > 6e5 && $("login").hidden && !$("panel").open && !$("galeria").open && !$("szukaj-n").value) pokaz("wszystko");
});
