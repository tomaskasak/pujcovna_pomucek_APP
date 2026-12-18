// Předávací protokol a podmínky pronájmu (podle PDF "Predavaci_protokol_REHARENT").
// Otevře se v novém okně vyplněný údaji z appky, odtud jde vytisknout / uložit do PDF.
import { calcRentalPrice, czk, fmtDate, effectiveRate } from "./App.jsx";

const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
// vše jde v otevřeném protokolu ještě ručně upravit (i z mobilu) — zaškrtávátka i řádky
const cb = (on, label) => `<label class="cb"><input type="checkbox"${on ? " checked" : ""}><span>${label}</span></label>`;
const line = (v, ph = "") => `<input class="in" value="${esc(v)}" placeholder="${esc(ph)}">`;
const area = (v = "") => `<textarea class="in" rows="2">${esc(v)}</textarea>`;

// zaškrtávací políčka z papírového protokolu ↔ názvy pomůcek v appce
const KINDS = [
  ["Postel polohovací", (n) => n.includes("polohovací postel") || n.startsWith("balíček")],
  ["Vozík mechanický", (n) => n.includes("invalidní vozík")],
  ["Schodolez", (n) => n.includes("schodolez")],
  ["Chodítko vysoké", (n) => n.includes("vysoké chodítko")],
  ["Chodítko nízké", (n) => n.startsWith("chodítko")],
  ["Motodlaha", (n) => n.includes("motodlaha")],
];

export function openProtocol({ reservations, client, items, payments, services }) {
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

  const html = `<!doctype html><html lang="cs"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Předávací protokol – ${esc(client?.name || "")}</title>
<style>
  *{box-sizing:border-box} body{font-family:Carlito,Calibri,'Segoe UI',Arial,sans-serif;color:#1d2433;margin:0;background:#eef1f6;font-size:12.5px}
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
    .in{background:none!important;outline:none}
    .pad canvas{background:none;border:0;border-bottom:1px solid #8a93a8}.pad button{display:none}.in::placeholder{color:transparent}textarea.in{resize:none}
    .head,h2,th,.price,.grid{-webkit-print-color-adjust:exact;print-color-adjust:exact}@page{size:A4;margin:14mm}}
</style></head><body>
<div class="toolbar"><button onclick="window.print()">Vytisknout / uložit jako PDF</button>
<div class="hint">Políčka můžeš před tiskem doplnit a zaškrtnout. Úpravy se do appky neukládají.</div></div>
<div class="page">
  <div class="head"><h1>REHARENT KRKONOŠE</h1><div>PŘEDÁVACÍ PROTOKOL A PODMÍNKY PRONÁJMU REHABILITAČNÍ POMŮCKY</div></div>

  <h2>Pronajímatel</h2>
  <p>Tomáš Kasák, IČO: 05205638<br>Pietteho nám. 32, 542 24 Svoboda nad Úpou<br>tel.: 705 919 580 &nbsp;|&nbsp; e-mail: info@reharentkrkonose.cz</p>

  <h2>Nájemce</h2>
  <div class="row"><span class="lab">Jméno a příjmení:</span>${line(client?.name)}</div>
  <div class="row"><span class="lab">Datum narození:</span>${line("", "dd. mm. rrrr")}</div>
  <div class="row"><span class="lab">Telefon:</span>${line(client?.phone)}</div>
  <div class="row"><span class="lab">Adresa:</span>${line(client?.address)}</div>

  <h2>Předmět pronájmu</h2>
  <div class="grid">${ticked.map(([l, on]) => cb(on, l)).join("")}</div>
  <div class="row"><span class="lab">${cb(others.length, "Jiné:")}</span>${line(others.map((r) => itemOf(r)?.name).join(", "))}</div>
  <div class="row col"><span class="lab">Poznámka / specifikace pomůcky:</span>${area(spec)}</div>

  <h2>Doba a cena pronájmu</h2>
  <div class="row"><span class="lab">Datum předání:</span>${line(fmtDate(first.startDate))}</div>
  <div class="row"><span class="lab">Doba nájmu:</span>
  </div>
  <div class="opts">${cb(!openEnded, "na dobu určitou, do:")} ${line(openEnded ? "" : fmtDate(endDate))}</div>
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
  <div class="opts" style="margin-top:12px">V ${line("", "místo")} dne ${line("", "datum")}</div>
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
</div>
<script>
// podpis prstem / myší: kreslení do plátna, které se vytiskne i uloží do PDF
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
});
</script>
</body></html>`;

  const w = window.open("", "_blank");
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  return true;
}
