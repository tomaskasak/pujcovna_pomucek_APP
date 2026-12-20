// Předávací protokol a podmínky pronájmu (podle PDF "Predavaci_protokol_REHARENT").
// Otevře se v novém okně vyplněný údaji z appky, odtud jde vytisknout / uložit do PDF.
const PROTOCOL_CSS = `  *{box-sizing:border-box} body{font-family:Carlito,Calibri,'Segoe UI',Arial,sans-serif;color:#1d2433;margin:0;background:#eef1f6;font-size:12.5px}
  .page{background:#fff;max-width:800px;margin:16px auto;padding:28px 36px}
  .head{background:#233a63;color:#fff;text-align:center;padding:14px}
  .head h1{margin:0;font-size:22px;letter-spacing:.5px} .head div{font-size:11px;letter-spacing:.6px;margin-top:4px;opacity:.9}
  h2{font-size:12px;color:#233a63;background:#e3e8f2;border-bottom:2px solid #233a63;padding:6px 10px;margin:18px 0 10px;text-transform:uppercase}
  .row{display:flex;gap:12px;align-items:flex-end;margin:7px 0} .lab{color:#566079;min-width:150px}
  .in{flex:1;min-width:0;border:0;border-bottom:1px solid #b9c0cf;background:#f6f8fc;padding:4px 6px;font:inherit;font-weight:600;color:#1d2433;border-radius:4px 4px 0 0;width:100%}
  .in:focus{outline:2px solid #f2c94c;background:#fffbea}
  textarea.in{resize:vertical;font-weight:600}
  .cb{display:inline-flex;align-items:center;gap:6px;padding:3px 0;cursor:pointer;white-space:nowrap}
  .cb input{width:20px;height:20px;accent-color:#233a63;margin:0}
  .in.date{max-width:190px;font-variant-numeric:tabular-nums}
  .opts{display:flex;flex-wrap:wrap;gap:6px 26px;align-items:center;margin:6px 0} .opts .in{max-width:220px}
  .row.col{flex-direction:column;align-items:stretch;gap:3px}
  .prow{display:flex;gap:10px;align-items:center;margin:4px 0} .prow .in{background:#fffdf3}
  .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:4px 12px;background:#eef1f7;padding:6px 10px}
  .price{background:#fff3cc;padding:10px 18px;margin:10px 0} .price b{font-size:15px;color:#233a63}

  .note{font-size:10.5px;font-style:italic;color:#566079}
  table{width:100%;border-collapse:collapse;font-size:11.5px} th{background:#233a63;color:#fff;text-align:left;padding:5px 8px}
  td{padding:3px 8px;border-bottom:1px solid #e3e8f2} .num{text-align:right;white-space:nowrap}
  p{margin:4px 0;line-height:1.4} ul{margin:4px 0;padding-left:20px}
  .sign{display:flex;gap:30px;margin-top:14px} .pad{flex:1;min-width:0}
  .pad canvas{display:block;width:100%;height:130px;background:#f6f8fc;border:1px dashed #b9c0cf;border-bottom:1px solid #8a93a8;border-radius:6px 6px 0 0;touch-action:none;cursor:crosshair}
  .pad .cap{display:flex;justify-content:space-between;align-items:center;padding-top:4px}
  .pad button{font:inherit;font-size:12px;border:1px solid #b9c0cf;background:#fff;border-radius:6px;padding:3px 10px;color:#566079}
  .toolbar{position:sticky;top:0;background:#233a63;padding:10px;text-align:center;z-index:5}
  .toolbar .hint{color:#dfe5f1;font-size:12px;margin-top:6px}
  @media (max-width:640px){.page{padding:14px 12px;margin:0}.row{flex-wrap:wrap}.lab{min-width:0;width:100%}
    .grid{grid-template-columns:1fr 1fr}.head h1{font-size:18px}.sign{flex-direction:column;gap:18px}}
  .toolbar button{font-size:15px;padding:9px 18px;border-radius:8px;border:0;background:#fff3cc;color:#233a63;font-weight:700;cursor:pointer}
  .break{break-before:page}
  @media print{body{background:#fff}.page{margin:0;max-width:none;padding:0}.toolbar{display:none}
    .in.date::-webkit-calendar-picker-indicator{display:none}.in.date:invalid{color:transparent}
    .in{background:none!important;outline:none}
    .pad canvas{background:none;border:0;border-bottom:1px solid #8a93a8}.pad button{display:none}.in::placeholder{color:transparent}textarea.in{resize:none}
    .head,h2,th,.price,.grid{-webkit-print-color-adjust:exact;print-color-adjust:exact}@page{size:A4;margin:14mm}}
  .val{display:block;flex:1;min-width:0;border-bottom:1px solid #b9c0cf;padding:4px 6px;font-weight:600;min-height:1.7em}
  .opts .val{display:inline-block;min-width:160px;flex:0 1 auto} .ta{white-space:pre-wrap}
  .chk{font-size:16px;line-height:1}
  .sigimg{display:block;width:100%;height:130px;object-fit:contain;object-position:left center;border-bottom:1px solid #8a93a8}
  .toolbar .ok{color:#bfe8c8;font-weight:700}
  .toolbar .danger{background:#f6d5cc;color:#7a1f0c;margin-left:8px}
`;

import { calcRentalPrice, czk, effectiveRate, todayISO } from "./App.jsx";

const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
// vše jde v otevřeném protokolu ještě ručně upravit (i z mobilu) — zaškrtávátka i řádky
const cb = (on, label) => `<label class="cb"><input type="checkbox"${on ? " checked" : ""}><span>${label}</span></label>`;
const line = (v, ph = "") => `<input class="in" value="${esc(v)}" placeholder="${esc(ph)}">`;
const area = (v = "") => `<textarea class="in" rows="2">${esc(v)}</textarea>`;
// rozbalovací kalendář (required kvůli tisku: prázdné datum se pak nevytiskne jako maska)
const dateIn = (iso = "") => `<input class="in date" type="date" required value="${esc(iso || "")}">`;

// zaškrtávací políčka z papírového protokolu ↔ názvy pomůcek v appce
const KINDS = [
  ["Postel polohovací", (n) => n.includes("polohovací postel") || n.startsWith("balíček")],
  ["Vozík mechanický", (n) => n.includes("invalidní vozík")],
  ["Schodolez", (n) => n.includes("schodolez")],
  ["Chodítko vysoké", (n) => n.includes("vysoké chodítko")],
  ["Chodítko nízké", (n) => n.startsWith("chodítko")],
  ["Motodlaha", (n) => n.includes("motodlaha")],
];

export function openProtocol({ reservations, client, items, payments, services, saveTo }) {
  const itemOf = (r) => items.find((i) => i.id === r.itemId);
  const names = reservations.map((r) => (itemOf(r)?.name || "").toLowerCase());
  const ticked = KINDS.map(([label, test]) => [label, names.some(test)]);
  const others = reservations.filter((r) => !KINDS.some(([, test]) => test((itemOf(r)?.name || "").toLowerCase())));
  const spec = reservations.map((r) => `${itemOf(r)?.name || "pomůcka"} × ${r.quantity || 1}`).join(", ");

  const first = reservations[0];
  const openEnded = reservations.some((r) => !r.endDate);
  const endDate = openEnded ? null : reservations.map((r) => r.endDate).sort().pop();

  // sazba každé pomůcky (Kč/den, u dlouhodobé s měsíční sazbou Kč/měsíc); u nájmu na neurčito
  // s měsíční sazbou se počítá rovnou měsíční
  const rateOf = (r) => {
    const item = itemOf(r);
    if (!item) return "";
    const end = r.endDate || (item.monthlyRate ? r.startDate.slice(0, 8) + "28" : r.startDate);
    const calc = calcRentalPrice(item, r.startDate, end >= r.startDate ? end : r.startDate, 1);
    const monthly = calc.monthly || (!r.endDate && item.monthlyRate);
    return monthly ? `${czk(item.monthlyRate)} / měsíc` : `${czk(calc.rate)} / den`;
  };
  const rateText =
    reservations.length === 1
      ? rateOf(first)
      : reservations.map((r) => `${itemOf(r)?.name || "pomůcka"}: ${rateOf(r)}`).join(", ");
  const total = openEnded ? "" : czk(reservations.reduce((s, r) => s + (r.price || 0), 0));

  const methods = payments.filter((p) => reservations.some((r) => r.id === p.reservationId)).map((p) => p.method);
  const cash = methods.includes("Hotově") || methods.includes("Kartou");
  const transfer = methods.includes("Převodem");

  const pricelist = items
    .filter((i) => !i.serviceFlag)
    .sort((a, b) => (a.category || "").localeCompare(b.category || "") || a.name.localeCompare(b.name))
    .map((i) => {
      const month = i.monthlyRate || effectiveRate(i, 30) * 30;
      const day = i.monthlyRate && /postel|matrace \(k posteli\)|hrazda|balíček/i.test(i.name) ? "—" : czk(i.dailyRate);
      return `<tr><td>${esc(i.name)}</td><td class="num">${day}</td><td class="num">${czk(month)}</td></tr>`;
    })
    .join("");
  const serviceRows = services.map((s) => `<li>${esc(s.name)}: ${esc(s.priceText)}</li>`).join("");

  const pageHtml = `<div class="page">
  <div class="head"><h1>REHARENT KRKONOŠE</h1><div>PŘEDÁVACÍ PROTOKOL A PODMÍNKY PRONÁJMU REHABILITAČNÍ POMŮCKY</div></div>

  <h2>Pronajímatel</h2>
  <p>Tomáš Kasák, IČO: 05205638<br>Pietteho nám. 32, 542 24 Svoboda nad Úpou<br>tel.: 705 919 580 &nbsp;|&nbsp; e-mail: info@reharentkrkonose.cz</p>

  <h2>Nájemce</h2>
  <div class="row"><span class="lab">Jméno a příjmení:</span>${line(client?.name)}</div>
  <div class="row"><span class="lab">Datum narození:</span>${dateIn()}</div>
  <div class="row"><span class="lab">Telefon:</span>${line(client?.phone)}</div>
  <div class="row"><span class="lab">Adresa:</span>${line(client?.address)}</div>

  <h2>Předmět pronájmu</h2>
  <div class="grid">${ticked.map(([l, on]) => cb(on, l)).join("")}</div>
  <div class="row"><span class="lab">${cb(others.length, "Jiné:")}</span>${line(others.map((r) => itemOf(r)?.name).join(", "))}</div>
  <div class="row col"><span class="lab">Poznámka / specifikace pomůcky:</span>${area(spec)}</div>

  <h2>Doba a cena pronájmu</h2>
  <div class="row"><span class="lab">Datum předání:</span>${dateIn(first.startDate)}</div>
  <div class="row"><span class="lab">Doba nájmu:</span>
  </div>
  <div class="opts">${cb(!openEnded, "na dobu určitou, do:")} ${dateIn(openEnded ? "" : endDate)}</div>
  <div class="opts">${cb(openEnded, "na dobu neurčitou")}</div>
  <div class="price">
    <div class="prow"><b>CENA PRONÁJMU:</b> ${rateText.length > 30 ? area(rateText) : line(rateText, "Kč/den")}</div>
    <div class="prow"><b>CELKEM ZA PRONÁJEM:</b> ${line(total, "Kč")}</div>
    <div class="note">dle aktuálního ceníku pronajímatele — reharentkrkonose.cz/cenik. U nájmu na dobu neurčitou se cena vyúčtuje dle ceníku.</div>
  </div>
  <div class="opts">${cb(cash, "Úhrada hotově")} ${cb(transfer, "Úhrada převodem")}</div>
  <p><b>Doprava a montáž: viz ceník.</b></p>

  <h2>Stav při předání</h2>
  <div class="opts">${cb(false, "Bez poškození")} ${cb(false, "Běžné známky používání")} ${cb(false, "Poškození:")}</div>
  <div class="row">${area()}</div>
  <div class="row col"><span class="lab">Příslušenství / vybavení:</span>${area()}</div>

  <div class="break"></div>
  <h2>Podmínky pronájmu</h2>
  <p>Nájemce potvrzuje, že převzal výše uvedenou pomůcku ve stavu uvedeném v tomto protokolu a byl seznámen s jejím používáním a pokyny k obsluze.</p>
  <p>Nájemce se zavazuje pomůcku řádně opatrovat, používat ji pouze k určenému účelu a v souladu s pokyny k užívání. Bez souhlasu pronajímatele nesmí provádět na pomůcce žádné úpravy ani zásahy. Při zjištění závady je povinen bez zbytečného odkladu kontaktovat pronajímatele.</p>
  <p>Za poškození nebo ztrátu pomůcky způsobené nesprávným používáním nebo zaviněním nájemce odpovídá nájemce a zavazuje se uhradit náklady na opravu nebo náhradu. Běžné opotřebení při řádném užívání se za škodu nepovažuje.</p>
  <p>Nájem lze ukončit dohodou stran nebo výpovědí. Výpovědní lhůta činí 3 dny, pokud se strany nedohodnou jinak. Poslední započatý den nájmu se účtuje v plné výši.</p>

  <h2>Potvrzení</h2>
  <p>Podpisem tohoto dokumentu nájemce potvrzuje převzetí výše uvedené pomůcky, seznámení s jejím používáním a souhlas s podmínkami pronájmu uvedenými v tomto dokumentu. Tento dokument zároveň slouží jako potvrzení o předání pomůcky a jako dohoda o jejím pronájmu.</p>
  <div class="opts" style="margin-top:12px">V ${line("", "místo")} dne ${dateIn(todayISO())}</div>
  <div class="sign">
    <div class="pad"><canvas></canvas><div class="cap"><span>Podpis pronajímatele</span><button type="button">Smazat</button></div></div>
    <div class="pad"><canvas></canvas><div class="cap"><span>Podpis nájemce</span><button type="button">Smazat</button></div></div>
  </div>

  <h2>Ceník půjčovného</h2>
  <table><tr><th>Pomůcka</th><th class="num">/ den</th><th class="num">/ měsíc</th></tr>${pricelist}</table>

  ${serviceRows ? `<h2>Doprava a služby</h2><ul>${serviceRows}</ul>` : ""}

  <h2>Důležité podmínky</h2>
  <ul>
    <li>Minimální doba zapůjčení pomůcek bez montáže: 1 týden</li>
    <li>Minimální doba pronájmu postelí: 1 měsíc</li>
    <li>Kauce se nevybírá</li>
    <li>Při poškození nebo znečištění může být účtován poplatek</li>
    <li>Dezinfekce je v ceně půjčovného</li>
  </ul>
</div>`;

  return writeEditable(window.open("", "_blank"), {
    title: `Předávací protokol – ${esc(client?.name || "")}`,
    pageHtml,
    saveTo,
  });
}

// Okno s upravitelným protokolem — nový i znovu otevřený uložený. Uložení
// pošle podobu k tisku (html) i upravitelnou podobu (formHtml), opakované
// uložení protokol přepíše.
function writeEditable(w, { title, pageHtml, saveTo, protocolId = null, savedAt = null }) {
  if (!w) return false;
  const savedNote = savedAt
    ? `<span class="ok">Uloženo ${esc(new Date(savedAt).toLocaleString("cs-CZ", { dateStyle: "medium", timeStyle: "short" }))}.</span> Můžeš upravit a uložit znovu.`
    : "Doplň a zaškrtni políčka, oba se podepište a klepni na Uložit.";
  w.document.open();
  w.document.write(`<!doctype html><html lang="cs"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>${PROTOCOL_CSS}</style></head><body>
<div class="toolbar"><button id="save">${protocolId ? "Uložit změny" : "Uložit do appky"}</button> <button onclick="window.print()">Vytisknout / PDF</button> <button class="danger" id="del">Smazat</button>
<div class="hint" id="hint">${savedNote}</div></div>
${pageHtml}
<script>
var SAVE = ${JSON.stringify({ ...(saveTo || {}), protocolId }).replace(/</g, "\\u003c")};
// podpis prstem / myší; uložený podpis (data-sig) se při otevření vykreslí zpět
document.querySelectorAll(".pad").forEach(function (pad) {
  var c = pad.querySelector("canvas"), ctx = c.getContext("2d"), drawing = false, last = null;
  function size() {
    var r = c.getBoundingClientRect(), d = window.devicePixelRatio || 1, old = null;
    if (c.width) { old = document.createElement("canvas"); old.width = c.width; old.height = c.height; old.getContext("2d").drawImage(c, 0, 0); }
    c.width = Math.round(r.width * d); c.height = Math.round(r.height * d);
    ctx.setTransform(d, 0, 0, d, 0, 0); ctx.lineWidth = 2.2; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#13213d";
    if (old) ctx.drawImage(old, 0, 0, r.width, r.height);
  }
  function pos(e) { var r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  c.addEventListener("pointerdown", function (e) { drawing = true; last = pos(e); c.setPointerCapture(e.pointerId); ctx.beginPath(); ctx.arc(last.x, last.y, 1, 0, 7); ctx.fill(); e.preventDefault(); });
  c.addEventListener("pointermove", function (e) { if (!drawing) return; var p = pos(e); ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke(); last = p; e.preventDefault(); });
  ["pointerup", "pointercancel", "pointerleave"].forEach(function (t) { c.addEventListener(t, function () { drawing = false; }); });
  pad.querySelector("button").addEventListener("click", function () { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, c.width, c.height); ctx.restore(); });
  size(); window.addEventListener("resize", size);
  if (c.getAttribute("data-sig")) {
    var im = new Image();
    im.onload = function () { var r = c.getBoundingClientRect(); ctx.drawImage(im, 0, 0, r.width, r.height); };
    im.src = c.getAttribute("data-sig");
  }
});

function isBlank(c) { var d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; for (var i = 3; i < d.length; i += 4) if (d[i]) return false; return true; }
function czDate(iso) { var m = /^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(iso || ""); return m ? (+m[3]) + ". " + (+m[2]) + ". " + m[1] : ""; }
// podoba k tisku: políčka → text, zaškrtávátka → ☒/☐, podpisy → obrázky
function bake() {
  var src = document.querySelector(".page"), page = src.cloneNode(true);
  var sIn = src.querySelectorAll(".in"), sCb = src.querySelectorAll(".cb input"), sCv = src.querySelectorAll(".pad canvas");
  page.querySelectorAll(".in").forEach(function (el, i) {
    var ta = el.tagName === "TEXTAREA", d = document.createElement(ta ? "div" : "span");
    d.className = "val" + (ta ? " ta" : ""); d.textContent = el.type === "date" ? czDate(sIn[i].value) : sIn[i].value; el.replaceWith(d);
  });
  page.querySelectorAll(".cb input").forEach(function (el, i) {
    var x = document.createElement("span"); x.className = "chk"; x.textContent = sCb[i].checked ? "☒" : "☐"; el.replaceWith(x);
  });
  page.querySelectorAll(".pad canvas").forEach(function (el, i) {
    var img = document.createElement("img"); img.className = "sigimg"; img.alt = "";
    if (!isBlank(sCv[i])) img.src = sCv[i].toDataURL("image/png");
    el.replaceWith(img);
  });
  page.querySelectorAll(".pad button").forEach(function (b) { b.remove(); });
  return page.outerHTML;
}
// upravitelná podoba: aktuální hodnoty se zapíšou do atributů, podpisy do data-sig
function serializeForm() {
  var src = document.querySelector(".page"), page = src.cloneNode(true);
  var sIn = src.querySelectorAll(".in"), sCb = src.querySelectorAll(".cb input"), sCv = src.querySelectorAll(".pad canvas");
  page.querySelectorAll(".in").forEach(function (el, i) {
    if (el.tagName === "TEXTAREA") el.textContent = sIn[i].value; else el.setAttribute("value", sIn[i].value);
  });
  page.querySelectorAll(".cb input").forEach(function (el, i) { if (sCb[i].checked) el.setAttribute("checked", ""); else el.removeAttribute("checked"); });
  page.querySelectorAll(".pad canvas").forEach(function (el, i) {
    el.removeAttribute("width"); el.removeAttribute("height");
    if (isBlank(sCv[i])) el.removeAttribute("data-sig"); else el.setAttribute("data-sig", sCv[i].toDataURL("image/png"));
  });
  return page.outerHTML;
}

var btn = document.getElementById("save"), del = document.getElementById("del"), hint = document.getElementById("hint");
if (!SAVE.reservationIds) btn.style.display = "none";
if (!SAVE.protocolId) del.style.display = "none";
function notify(msg) { try { if (window.opener) window.opener.postMessage(msg, SAVE.origin); } catch (e) {} }
btn.addEventListener("click", function () {
  var pads = document.querySelectorAll(".pad canvas");
  if ((isBlank(pads[0]) || isBlank(pads[1])) && !confirm("Chybí jeden nebo oba podpisy. Uložit přesto?")) return;
  var body = { clientId: SAVE.clientId, reservationIds: SAVE.reservationIds, html: bake(), formHtml: serializeForm() };
  var url = SAVE.origin + "/api/protocols" + (SAVE.protocolId ? "/" + encodeURIComponent(SAVE.protocolId) : "");
  var label = btn.textContent; btn.disabled = true; btn.textContent = "Ukládám…";
  fetch(url, { method: SAVE.protocolId ? "PUT" : "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    .then(function (r) {
      if (!r.ok) return r.json().catch(function () { return {}; }).then(function (e) { throw new Error(e.error || ("chyba " + r.status)); });
      return r.json();
    }).then(function (saved) {
      SAVE.protocolId = saved.id;
      notify({ type: "protocol-saved", protocol: saved });
      btn.disabled = false; btn.textContent = "Uložit změny"; del.style.display = "";
      var t = new Date().toLocaleTimeString("cs-CZ", { hour: "2-digit", minute: "2-digit" });
      hint.innerHTML = '<span class="ok">✓ Uloženo do appky v ' + t + '.</span> Můžeš dál upravovat a uložit znovu.';
    }).catch(function (err) {
      alert("Uložení se nepovedlo: " + err.message + " — protokol zůstává otevřený, zkus to znovu.");
      btn.disabled = false; btn.textContent = label;
    });
});
del.addEventListener("click", function () {
  if (!confirm("Opravdu smazat uložený protokol? Nejde to vrátit.")) return;
  fetch(SAVE.origin + "/api/protocols/" + encodeURIComponent(SAVE.protocolId), { method: "DELETE", credentials: "same-origin" }).then(function (r) {
    if (!r.ok) throw new Error("chyba " + r.status);
    notify({ type: "protocol-deleted", id: SAVE.protocolId });
    document.body.innerHTML = '<p style="font-family:sans-serif;padding:20px">Protokol byl smazán. Okno můžeš zavřít.</p>';
  }).catch(function (e) { alert("Smazání se nepovedlo: " + e.message); });
});
</script></body></html>`);
  w.document.close();
  return true;
}

// Otevře už uložený (podepsaný) protokol — jen k prohlížení, tisku a případnému smazání.
export function openSavedProtocol(id) {
  const w = window.open("", "_blank");
  if (!w) return false;
  const origin = window.location.origin;
  w.document.write('<p style="font-family:sans-serif;padding:20px">Načítám protokol…</p>');
  fetch(`${origin}/api/protocols/${encodeURIComponent(id)}`, { credentials: "same-origin" })
    .then((r) => (r.ok ? r.json() : r.json().then((e) => Promise.reject(new Error(e.error || `chyba ${r.status}`)))))
    .then((p) => {
      if (p.formHtml) {
        writeEditable(w, {
          title: "Předávací protokol (uložený)",
          pageHtml: p.formHtml,
          saveTo: { origin, clientId: p.clientId, reservationIds: p.reservationIds },
          protocolId: p.id,
          savedAt: p.updatedAt,
        });
        return;
      }
      const created = new Date(p.createdAt).toLocaleString("cs-CZ", { dateStyle: "medium", timeStyle: "short" });
      w.document.open();
      w.document.write(`<!doctype html><html lang="cs"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Předávací protokol (uložený)</title>
<style>${PROTOCOL_CSS}</style></head><body>
<div class="toolbar"><button onclick="window.print()">Vytisknout / uložit jako PDF</button><button class="danger" id="del">Smazat</button>
<div class="hint" id="hint">Uložený a podepsaný protokol z ${esc(created)}. Tento starší protokol nejde upravit — při opravě ho smaž a podepište nový.</div></div>
${p.html}
<script>
var ID = ${JSON.stringify(p.id)}, ORIGIN = ${JSON.stringify(origin)};
document.getElementById("del").addEventListener("click", function () {
  if (!confirm("Opravdu smazat uložený podepsaný protokol? Nejde to vrátit.")) return;
  fetch(ORIGIN + "/api/protocols/" + encodeURIComponent(ID), { method: "DELETE", credentials: "same-origin" }).then(function (r) {
    if (!r.ok) throw new Error("chyba " + r.status);
    try { if (window.opener) window.opener.postMessage({ type: "protocol-deleted", id: ID }, ORIGIN); } catch (e) {}
    document.body.innerHTML = '<p style="font-family:sans-serif;padding:20px">Protokol byl smazán. Okno můžeš zavřít.</p>';
  }).catch(function (e) { alert("Smazání se nepovedlo: " + e.message); });
});
</script></body></html>`);
      w.document.close();
    })
    .catch((e) => {
      w.document.body.textContent = `Protokol se nepodařilo načíst: ${e.message}`;
    });
  return true;
}
