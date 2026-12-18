import React, { useState, useEffect, useMemo, useCallback } from "react";
import { Users, PackageSearch, CalendarClock, Wallet, Plus, X, Check, AlertTriangle, Search, Trash2, Globe, LogOut, Pencil, RotateCcw, ExternalLink, Copy, MessageSquare, Camera, Archive, History, ShoppingBag, FileText } from "lucide-react";
import { openProtocol, openSavedProtocol } from "./protocol.js";
import { api, onUnauthorized } from "./api.js";

const STATUS = {
  available: { label: "K dispozici", color: "#3F8D5E", bg: "#EAF4EE" },
  rented: { label: "Půjčeno", color: "#3B6E8F", bg: "#EAF1F6" },
  service: { label: "V servisu", color: "#8A6D3B", bg: "#F6F0E4" },
  overdue: { label: "Po termínu", color: "#B5482F", bg: "#FAECE7" },
  pending: { label: "Čeká na schválení", color: "#6B4FA0", bg: "#EFE9F7" },
  rejected: { label: "Zamítnuto", color: "#6B6555", bg: "#F1ECD8" },
};

// tiers: [{ days: 1, rate: 250 }, { days: 14, rate: 230 }, { days: 30, rate: 200 }]
// vrací sazbu platnou pro daný počet dní výpůjčky (bere nejvyšší práh <= days)
export function effectiveRate(item, days) {
  const tiers = item.priceTiers && item.priceTiers.length ? item.priceTiers : [{ days: 1, rate: item.dailyRate || 0 }];
  const sorted = [...tiers].sort((a, b) => a.days - b.days);
  let rate = sorted[0].rate;
  for (const t of sorted) {
    if (days >= t.days) rate = t.rate;
  }
  return rate;
}
// Od kolika dní se u pomůcky s měsíční sazbou počítá po měsících.
export const MONTHLY_FROM_DAYS = 28;
function addMonthsISO(startISO, k) {
  const [y, m, d] = startISO.split("-").map(Number);
  const total = m - 1 + k;
  const ny = y + Math.floor(total / 12);
  const nm = total % 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return `${ny}-${String(nm + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}
// počet započatých měsíců výpůjčky (konec včetně): 1. 10.–31. 10. = 1, 1. 10.–1. 11. = 2
export function startedMonths(startISO, endISO) {
  let n = 0;
  while (addMonthsISO(startISO, n + 1) <= endISO) n++;
  return n + 1;
}
const monthsWord = (n) => (n === 1 ? "měsíc" : n < 5 ? "měsíce" : "měsíců");
// cena výpůjčky: s měsíční sazbou od 28 dní každý započatý měsíc, jinak dny × denní sazba
export function calcRentalPrice(item, startISO, endISO, quantity = 1) {
  const days = Math.max(1, daysBetween(startISO, endISO) + 1);
  if (item.monthlyRate > 0 && days >= MONTHLY_FROM_DAYS) {
    const months = startedMonths(startISO, endISO);
    return {
      price: months * quantity * item.monthlyRate,
      days,
      rate: item.monthlyRate,
      monthly: true,
      label: `${months} ${monthsWord(months)} × ${quantity} ks × ${czk(item.monthlyRate)}/měsíc`,
    };
  }
  const rate = effectiveRate(item, days);
  return {
    price: days * quantity * rate,
    days,
    rate,
    monthly: false,
    label: `${days} ${days === 1 ? "den" : days < 5 ? "dny" : "dní"} × ${quantity} ks × ${czk(rate)}/den`,
  };
}
export const todayISO = () => new Date().toISOString().slice(0, 10);
export const fmtDate = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString("cs-CZ", { day: "numeric", month: "numeric", year: "numeric" });
};
export const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);
export const czk = (n) => (n || 0).toLocaleString("cs-CZ") + " Kč";

// Zmenší a zkomprimuje fotku v prohlížeči před nahráním (přes canvas), ať se
// do databáze neukládají několikamegabajtové fotky z mobilu zbytečně velké.
function resizeImageFile(file, maxDim = 1200, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        canvas.getContext("2d").drawImage(img, 0, 0, width, height);
        // PNG/WebP může mít průhledné pozadí (vyříznutá pomůcka) — JPEG by ho zčernal.
        // WebP průhlednost zachová a je malé; prohlížeč bez WebP vrátí PNG.
        const mayHaveAlpha = /image\/(png|webp|gif)/.test(file.type);
        const dataUrl = mayHaveAlpha ? canvas.toDataURL("image/webp", quality) : canvas.toDataURL("image/jpeg", quality);
        const contentType = dataUrl.slice(5, dataUrl.indexOf(";"));
        resolve({ data: dataUrl.split(",")[1], contentType });
      };
      img.onerror = () => reject(new Error("Obrázek se nepodařilo načíst."));
      img.src = e.target.result;
    };
    reader.onerror = () => reject(new Error("Soubor se nepodařilo přečíst."));
    reader.readAsDataURL(file);
  });
}

const emptyData = () => ({ clients: [], items: [], reservations: [], payments: [], services: [], sales: [], protocols: [] });

// Adresa veřejné stránky (bez přihlášení) ke sdílení s klienty, např. do SMS.
const PUBLIC_URL = "https://pujcovna.reharentkrkonose.cz/verejny-prehled";
// Appka na Renderu po delší neaktivitě "usne" a první požadavek ji budí
// (klidně i desítky vteřin) — do zprávy pro klienta se to proto rovnou
// připomene, ať se nepolekne prázdné/načítající se stránky.
const PUBLIC_SMS_TEXT = `Dostupnost pomůcek a rezervace – REHARENT Krkonoše: ${PUBLIC_URL}\n(první načtení stránky může výjimečně trvat až 30 vteřin, prosíme o chvíli strpení)`;

function StampBadge({ status }) {
  const s = STATUS[status] || STATUS.available;
  return (
    <span
      className="stamp"
      style={{ color: s.color, borderColor: s.color, background: s.bg }}
    >
      {s.label}
    </span>
  );
}

export function Field({ label, children }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
    </label>
  );
}

export function Modal({ title, onClose, children, wide }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className={"modal" + (wide ? " modal-wide" : "")} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Zavřít">
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export default function App() {
  // "checking" (ověřuje se přihlášení) | "guest" (přihlašovací obrazovka) | "authed"
  const [authState, setAuthState] = useState("checking");
  const [username, setUsername] = useState("");

  const [data, setData] = useState(emptyData());
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [tab, setTab] = useState("dashboard");
  const [query, setQuery] = useState("");
  const [resView, setResView] = useState("current"); // "current" | "archive"
  const [modal, setModal] = useState(null); // {type, id?}
  const [toast, setToast] = useState(null);

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  }, []);

  // pokud kdykoli server odpoví 401 (session vypršela), vrátíme se na přihlašovací obrazovku
  useEffect(() => {
    onUnauthorized(() => setAuthState("guest"));
  }, []);

  // ověření přihlášení při načtení appky (funguje díky trvalé cookie — appka si tě "pamatuje")
  useEffect(() => {
    api
      .getMe()
      .then((res) => {
        if (res.authenticated) {
          setUsername(res.username);
          setAuthState("authed");
        } else {
          setAuthState("guest");
        }
      })
      .catch(() => setAuthState("guest"));
  }, []);

  // počáteční načtení dat z backend API (nahrazuje window.storage z prototypu)
  const loadState = useCallback(async () => {
    try {
      const state = await api.getState();
      setData({ ...emptyData(), ...state });
      setLoadError(null);
    } catch (e) {
      setLoadError(e.message || "Načtení dat ze serveru se nezdařilo.");
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (authState === "authed") loadState();
  }, [authState, loadState]);

  // protokol se ukládá v samostatném okně: to appce dá vědět zprávou, a když
  // to nejde (appka spuštěná z ikony otevře protokol v Chromu zvlášť), seznam
  // se znovu načte po návratu do appky
  useEffect(() => {
    if (authState !== "authed") return;
    const onMessage = (e) => {
      if (e.origin !== window.location.origin || !e.data) return;
      if (e.data.type === "protocol-saved" && e.data.protocol?.id) {
        setData((d) => ({ ...d, protocols: [...d.protocols.filter((p) => p.id !== e.data.protocol.id), e.data.protocol] }));
      } else if (e.data.type === "protocol-deleted") {
        setData((d) => ({ ...d, protocols: d.protocols.filter((p) => p.id !== e.data.id) }));
      }
    };
    const refresh = () => {
      if (document.visibilityState === "visible")
        api.getProtocols().then((protocols) => setData((d) => ({ ...d, protocols }))).catch(() => {});
    };
    window.addEventListener("message", onMessage);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("message", onMessage);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [authState]);

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // odhlásit se i kdyby request selhal — cookie na klientovi stejně přestaneme používat
    }
    setAuthState("guest");
    setLoaded(false);
    setData(emptyData());
  };

  // derived: item live status + stock, considering overdue and quantities
  const itemsWithStatus = useMemo(() => {
    const orderedByItem = {};
    data.sales.forEach((s) => {
      if (s.status === "ordered" && s.itemId) orderedByItem[s.itemId] = (orderedByItem[s.itemId] || 0) + Number(s.quantity || 1);
    });
    const activeReservationsByItem = {};
    data.reservations.forEach((r) => {
      if (r.status === "active") {
        (activeReservationsByItem[r.itemId] = activeReservationsByItem[r.itemId] || []).push(r);
      }
    });
    return data.items.map((it) => {
      const total = Number(it.quantityTotal ?? 1);
      const activeList = activeReservationsByItem[it.id] || [];
      const rentedQty = activeList.reduce((s, r) => s + Number(r.quantity || 1), 0);
      const orderedQty = orderedByItem[it.id] || 0;
      const availableQty = Math.max(0, total - rentedQty - orderedQty);
      const hasOverdue = activeList.some((r) => r.endDate && r.endDate < todayISO());
      let status = "available";
      if (it.serviceFlag) status = "service";
      else if (availableQty <= 0 && hasOverdue) status = "overdue";
      else if (availableQty <= 0) status = "rented";
      return {
        ...it,
        quantityTotal: total,
        rentedQty,
        orderedQty,
        availableQty,
        status,
        hasOverdue,
        currentReservation: activeList[0],
        activeReservations: activeList,
      };
    });
  }, [data.items, data.reservations, data.sales]);

  const clientById = (id) => data.clients.find((c) => c.id === id);
  const savedProtocolOf = (reservationId) =>
    [...data.protocols].reverse().find((p) => p.reservationIds.includes(reservationId));
  const itemById = (id) => itemsWithStatus.find((i) => i.id === id);

  // kolik už bylo na kterou výpůjčku zaplaceno (součet plateb s touto vazbou)
  // a kdy naposledy — u dlouhodobých (měsíčních) výpůjček slouží k
  // upozornění, že je čas zkontrolovat další měsíční platbu
  const { paidByReservation, lastPaymentDateByReservation } = useMemo(() => {
    const sums = {};
    const lastDates = {};
    data.payments.forEach((p) => {
      if (!p.reservationId) return;
      sums[p.reservationId] = (sums[p.reservationId] || 0) + Number(p.amount || 0);
      if (!lastDates[p.reservationId] || p.date > lastDates[p.reservationId]) {
        lastDates[p.reservationId] = p.date;
      }
    });
    return { paidByReservation: sums, lastPaymentDateByReservation: lastDates };
  }, [data.payments]);

  const paidBySale = useMemo(() => {
    const sums = {};
    data.payments.forEach((p) => {
      if (p.saleId) sums[p.saleId] = (sums[p.saleId] || 0) + Number(p.amount || 0);
    });
    return sums;
  }, [data.payments]);

  // dlouhodobé (typicky měsíční) výpůjčky, u kterých už 30+ dní neproběhla
  // žádná zaznamenaná platba — ať se na pravidelnou fakturu/platbu nezapomene
  const paymentDueReservations = useMemo(() => {
    const today = todayISO();
    return data.reservations
      .filter((r) => r.status === "active")
      .map((r) => {
        const referenceDate = lastPaymentDateByReservation[r.id] || r.startDate;
        const daysSincePayment = daysBetween(referenceDate, today);
        return { reservation: r, daysSincePayment };
      })
      .filter((x) => x.daysSincePayment >= 30)
      .sort((a, b) => b.daysSincePayment - a.daysSincePayment);
  }, [data.reservations, lastPaymentDateByReservation]);
  const paymentDueMap = useMemo(
    () => Object.fromEntries(paymentDueReservations.map((x) => [x.reservation.id, x.daysSincePayment])),
    [paymentDueReservations]
  );

  const stats = useMemo(() => {
    const totalItems = data.items.length;
    // počet aktivních výpůjček (ne počet různých druhů pomůcek — to by při
    // více výpůjčkách stejné pomůcky matoucně ukazovalo nižší číslo, než kolik
    // je skutečně půjčeno)
    const rentedNow = data.reservations.filter((r) => r.status === "active").length;
    const overdue = itemsWithStatus.filter((i) => i.hasOverdue).length;
    const monthStart = todayISO().slice(0, 7);
    const revenueThisMonth = data.payments
      .filter((p) => p.date && p.date.startsWith(monthStart))
      .reduce((s, p) => s + Number(p.amount || 0), 0);
    const pendingRequests = data.reservations.filter((r) => r.status === "pending").length;
    return {
      totalItems,
      rentedNow,
      overdue,
      revenueThisMonth,
      clients: data.clients.length,
      pendingRequests,
      paymentDue: paymentDueReservations.length,
    };
  }, [data, itemsWithStatus, paymentDueReservations]);

  // ---- CRUD helpery — volají backend API, lokální stav aktualizují podle odpovědi ----
  const addClient = async (c) => {
    try {
      const created = await api.createClient(c);
      setData((d) => ({ ...d, clients: [...d.clients, created] }));
      return true;
    } catch (e) {
      showToast(e.message);
      return false;
    }
  };
  const removeClient = async (id) => {
    try {
      await api.deleteClient(id);
      setData((d) => ({ ...d, clients: d.clients.filter((c) => c.id !== id) }));
    } catch (e) {
      showToast(e.message || "Klienta se nepodařilo smazat.");
    }
  };
  const updateClient = async (id, patch) => {
    try {
      const updated = await api.updateClient(id, patch);
      setData((d) => ({ ...d, clients: d.clients.map((c) => (c.id === id ? updated : c)) }));
      return true;
    } catch (e) {
      showToast(e.message);
      return false;
    }
  };

  const addItem = async (it) => {
    try {
      const created = await api.createItem(it);
      setData((d) => ({ ...d, items: [...d.items, created] }));
      return true;
    } catch (e) {
      showToast(e.message);
      return false;
    }
  };
  const updateItem = async (id, patch) => {
    try {
      const updated = await api.updateItem(id, patch);
      // PUT /items/:id nevrací photoIds — zachovat je z předchozího stavu
      setData((d) => ({ ...d, items: d.items.map((i) => (i.id === id ? { ...updated, photoIds: i.photoIds } : i)) }));
      return true;
    } catch (e) {
      showToast(e.message);
      return false;
    }
  };
  const removeItem = async (id) => {
    try {
      await api.deleteItem(id);
      setData((d) => ({ ...d, items: d.items.filter((i) => i.id !== id) }));
    } catch (e) {
      showToast(e.message || "Pomůcka má aktivní výpůjčku.");
    }
  };
  const setItemService = async (id, inService) => {
    try {
      const updated = await api.updateItem(id, { serviceFlag: inService });
      setData((d) => ({ ...d, items: d.items.map((i) => (i.id === id ? { ...updated, photoIds: i.photoIds } : i)) }));
    } catch (e) {
      showToast(e.message);
    }
  };
  const addItemPhoto = async (id, file) => {
    try {
      const { data, contentType } = await resizeImageFile(file);
      const { id: photoId } = await api.uploadItemPhoto(id, data, contentType);
      setData((d) => ({
        ...d,
        items: d.items.map((i) => (i.id === id ? { ...i, photoIds: [...(i.photoIds || []), photoId] } : i)),
      }));
    } catch (e) {
      showToast(e.message || "Fotku se nepodařilo nahrát.");
    }
  };
  const removeItemPhoto = async (id, photoId) => {
    try {
      await api.deleteItemPhoto(id, photoId);
      setData((d) => ({
        ...d,
        items: d.items.map((i) => (i.id === id ? { ...i, photoIds: (i.photoIds || []).filter((p) => p !== photoId) } : i)),
      }));
    } catch (e) {
      showToast(e.message);
    }
  };

  const addReservation = async (r) => {
    try {
      const created = await api.createReservation(r);
      setData((d) => ({ ...d, reservations: [...d.reservations, created] }));
      return created;
    } catch (e) {
      showToast(e.message);
      return null;
    }
  };
  const updateReservation = async (id, patch) => {
    try {
      const updated = await api.updateReservation(id, patch);
      setData((d) => ({ ...d, reservations: d.reservations.map((r) => (r.id === id ? updated : r)) }));
      return true;
    } catch (e) {
      showToast(e.message);
      return false;
    }
  };
  const returnReservation = async (id, finalize) => {
    try {
      const updated = await api.returnReservation(id, finalize);
      setData((d) => ({ ...d, reservations: d.reservations.map((r) => (r.id === id ? updated : r)) }));
      return true;
    } catch (e) {
      showToast(e.message);
      return false;
    }
  };
  const unreturnReservation = async (id) => {
    try {
      const updated = await api.unreturnReservation(id);
      setData((d) => ({ ...d, reservations: d.reservations.map((r) => (r.id === id ? updated : r)) }));
      showToast("Výpůjčka vrácena zpět mezi aktivní");
    } catch (e) {
      showToast(e.message);
    }
  };
  const setPaymentStatus = async (id, paymentStatus) => {
    try {
      const updated = await api.setPaymentStatus(id, paymentStatus);
      setData((d) => ({ ...d, reservations: d.reservations.map((r) => (r.id === id ? updated : r)) }));
    } catch (e) {
      showToast(e.message);
    }
  };
  const approveReservation = async (id) => {
    try {
      const updated = await api.approveReservation(id);
      setData((d) => ({ ...d, reservations: d.reservations.map((r) => (r.id === id ? updated : r)) }));
      showToast("Žádost schválena — je z ní aktivní výpůjčka");
    } catch (e) {
      showToast(e.message);
    }
  };
  const rejectReservation = async (id) => {
    try {
      const updated = await api.rejectReservation(id);
      setData((d) => ({ ...d, reservations: d.reservations.map((r) => (r.id === id ? updated : r)) }));
      showToast("Žádost zamítnuta");
    } catch (e) {
      showToast(e.message);
    }
  };
  const deleteReservation = async (id) => {
    if (!window.confirm("Opravdu smazat tuto výpůjčku? Tuto akci nelze vzít zpět.")) return;
    try {
      await api.deleteReservation(id);
      setData((d) => ({ ...d, reservations: d.reservations.filter((r) => r.id !== id) }));
    } catch (e) {
      showToast(e.message);
    }
  };

  const addPayment = async (p) => {
    try {
      const created = await api.createPayment(p);
      setData((d) => ({ ...d, payments: [...d.payments, created] }));
      return true;
    } catch (e) {
      showToast(e.message);
      return false;
    }
  };
  const updatePayment = async (id, patch) => {
    try {
      const updated = await api.updatePayment(id, patch);
      setData((d) => ({ ...d, payments: d.payments.map((p) => (p.id === id ? updated : p)) }));
      return true;
    } catch (e) {
      showToast(e.message);
      return false;
    }
  };
  const startReturn = (r) => {
    if (!r.endDate) {
      setModal({ type: "reservation-return", editId: r.id });
      return;
    }
    const paid = paidByReservation[r.id] || 0;
    const remaining = r.price - paid;
    if (
      paid > 0 &&
      !window.confirm(
        `Cena ${czk(r.price)}, již zaplaceno ${czk(paid)}${
          remaining > 0 ? ` — zbývá doplatit ${czk(remaining)}.` : ", nic nezbývá."
        }\n\nUkončit výpůjčku?`
      )
    ) {
      return;
    }
    returnReservation(r.id);
  };

  const addSale = async (s) => {
    try {
      const res = await api.createSale(s);
      setData((d) => ({
        ...d,
        sales: [res.sale, ...d.sales],
        // PUT/POST na server nevrací photoIds — ponechat ty, které už appka zná
        items: res.item
          ? d.items.map((i) => (i.id === res.item.id ? { ...res.item, photoIds: i.photoIds } : i))
          : d.items,
        reservations: res.reservation
          ? d.reservations.map((r) => (r.id === res.reservation.id ? res.reservation : r))
          : d.reservations,
        payments: res.payment ? [...d.payments, res.payment] : d.payments,
      }));
      return true;
    } catch (e) {
      showToast(e.message);
      return false;
    }
  };
  const completeSale = async (id) => {
    const sale = data.sales.find((s) => s.id === id);
    if (
      !window.confirm(
        `Potvrdit prodej: ${sale?.itemName || ""}${sale?.itemId ? "\n\nKus tím ubude ze skladu půjčovny." : ""}`
      )
    )
      return;
    try {
      const res = await api.completeSale(id, { date: todayISO() });
      setData((d) => ({
        ...d,
        sales: d.sales.map((s) => (s.id === id ? res.sale : s)),
        items: res.item
          ? d.items.map((i) => (i.id === res.item.id ? { ...res.item, photoIds: i.photoIds } : i))
          : d.items,
      }));
      showToast("Prodej potvrzen");
    } catch (e) {
      showToast(e.message);
    }
  };
  const updateSale = async (id, patch) => {
    try {
      const res = await api.updateSale(id, patch);
      setData((d) => ({
        ...d,
        sales: d.sales.map((s) => (s.id === id ? res.sale : s)),
        payments: d.payments.map((p) => (p.saleId === id ? { ...p, clientId: res.sale.clientId } : p)),
        items: res.item
          ? d.items.map((i) => (i.id === res.item.id ? { ...res.item, photoIds: i.photoIds } : i))
          : d.items,
      }));
      return true;
    } catch (e) {
      showToast(e.message);
      return false;
    }
  };
  const cancelSale = async (id) => {
    if (!window.confirm("Zrušit tuto objednávku? Zůstane v historii jako zrušená.")) return;
    try {
      const res = await api.cancelSale(id);
      setData((d) => ({ ...d, sales: d.sales.map((s) => (s.id === id ? res.sale : s)) }));
      showToast("Objednávka zrušena");
    } catch (e) {
      showToast(e.message);
    }
  };
  const removeSale = async (id) => {
    if (!window.confirm("Smazat tento záznam úplně? Prodané kusy se vrátí do skladu a smažou se i platby k němu.")) return;
    try {
      const res = await api.deleteSale(id);
      setData((d) => ({
        ...d,
        sales: d.sales.filter((s) => s.id !== id),
        payments: d.payments.filter((p) => p.saleId !== id),
        items: res.item
          ? d.items.map((i) => (i.id === res.item.id ? { ...res.item, photoIds: i.photoIds } : i))
          : d.items,
      }));
      showToast("Prodej smazán");
    } catch (e) {
      showToast(e.message);
    }
  };

  const removePayment = async (id) => {
    try {
      await api.deletePayment(id);
      setData((d) => ({ ...d, payments: d.payments.filter((p) => p.id !== id) }));
    } catch (e) {
      showToast(e.message);
    }
  };

  const exportPaymentsCSV = () => {
    const header = ["Datum", "Klient", "Castka", "Zpusob", "Variabilni symbol", "Poznamka"];
    const rows = data.payments.map((p) => [
      p.date || "",
      (clientById(p.clientId)?.name || "").replace(/;/g, ","),
      p.amount || 0,
      p.method || "",
      p.variableSymbol || "",
      (p.note || "").replace(/;/g, ","),
    ]);
    const csv = [header, ...rows].map((row) => row.join(";")).join("\n");
    const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `platby-${todayISO()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const q = query.trim().toLowerCase();
  const filteredClients = data.clients.filter((c) => !q || c.name.toLowerCase().includes(q) || (c.phone || "").includes(q));
  const filteredItems = itemsWithStatus.filter((i) => !q || i.name.toLowerCase().includes(q) || (i.category || "").toLowerCase().includes(q));
  const isArchived = (r) => r.status === "returned" || r.status === "rejected";
  const archivedCount = data.reservations.filter(isArchived).length;
  const currentCount = data.reservations.length - archivedCount;
  const qDigits = q.replace(/\s/g, "");
  const reservationMatches = (r) => {
    if (!q) return true;
    const client = data.clients.find((c) => c.id === r.clientId);
    const item = data.items.find((i) => i.id === r.itemId);
    return (
      (client?.name || "").toLowerCase().includes(q) ||
      (qDigits && (client?.phone || "").replace(/\s/g, "").includes(qDigits)) ||
      (client?.address || "").toLowerCase().includes(q) ||
      (item?.name || "").toLowerCase().includes(q)
    );
  };
  const saleOrder = (s) => (s.status === "ordered" ? 0 : 1);
  const filteredSales = data.sales.filter((s) => {
    if (!q) return true;
    const client = data.clients.find((c) => c.id === s.clientId);
    return (
      (client?.name || "").toLowerCase().includes(q) ||
      (qDigits && (client?.phone || "").replace(/\s/g, "").includes(qDigits)) ||
      (client?.address || "").toLowerCase().includes(q) ||
      (s.itemName || "").toLowerCase().includes(q)
    );
  }).sort((a, b) =>
    saleOrder(a) !== saleOrder(b)
      ? saleOrder(a) - saleOrder(b)
      : saleOrder(a) === 0
        ? (a.date || "").localeCompare(b.date || "")
        : (b.date || "").localeCompare(a.date || "")
  );
  const orderedSalesCount = data.sales.filter((s) => s.status === "ordered").length;
  const sortedReservations = data.reservations
    .filter((r) => (resView === "archive" ? isArchived(r) : !isArchived(r)))
    .filter(reservationMatches)
    .sort((a, b) => {
      if (resView === "archive") {
        return (b.returnedAt || b.startDate || "").localeCompare(a.returnedAt || a.startDate || "");
      }
      // nevyřízené žádosti (pending) vždy nahoře, jinak od nejnovějšího data
      const pendingA = a.status === "pending" ? 0 : 1;
      const pendingB = b.status === "pending" ? 0 : 1;
      if (pendingA !== pendingB) return pendingA - pendingB;
      return (b.startDate || "").localeCompare(a.startDate || "");
    });

  if (authState === "checking") {
    return (
      <div className="loading-screen">
        <div className="spinner" />
        <Style />
      </div>
    );
  }

  if (authState === "guest") {
    return <LoginScreen onLoggedIn={(u) => { setUsername(u); setAuthState("authed"); }} />;
  }

  if (!loaded) {
    return (
      <div className="loading-screen">
        <div className="spinner" />
        <Style />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="loading-screen">
        <div style={{ textAlign: "center" }}>
          <p style={{ marginBottom: 12 }}>{loadError}</p>
          <button className="btn btn-primary" onClick={loadState}>
            Zkusit znovu
          </button>
        </div>
        <Style />
      </div>
    );
  }

  return (
    <div className="app">
      <Style />
      <aside className="sidebar">
        <div className="brand">
          <img className="brand-mark" src="/icon-512.png" alt="REHARENT Krkonoše" />
          <div>
            <div className="brand-title">REHARENT Krkonoše</div>
            <div className="brand-sub">Půjčovna rehabilitačních pomůcek a motodlah</div>
          </div>
        </div>
        <nav className="nav">
          <NavBtn icon={<CalendarClock size={18} />} label="Přehled" active={tab === "dashboard"} onClick={() => setTab("dashboard")} />
          <NavBtn icon={<Users size={18} />} label="Klienti" active={tab === "clients"} onClick={() => setTab("clients")} />
          <NavBtn icon={<PackageSearch size={18} />} label="Pomůcky" active={tab === "items"} onClick={() => setTab("items")} />
          <NavBtn
            icon={<CalendarClock size={18} />}
            label="Výpůjčky"
            active={tab === "reservations"}
            onClick={() => setTab("reservations")}
            badge={stats.pendingRequests}
          />
          <NavBtn icon={<Wallet size={18} />} label="Platby" active={tab === "payments"} onClick={() => setTab("payments")} />
          <div className="nav-divider" />
          <NavBtn icon={<Globe size={18} />} label="Veřejný přehled" active={tab === "public"} onClick={() => setTab("public")} />
          <button className="nav-btn mobile-logout-btn" onClick={handleLogout} title={`Odhlásit ${username}`}>
            <LogOut size={18} />
          </button>
        </nav>
        <div className="sidebar-foot">
          Přihlášen: {username}
          <br />
          <button className="logout-link" onClick={handleLogout}>
            Odhlásit se
          </button>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <h1>{titleFor(tab)}</h1>
          {tab !== "dashboard" && (
            <div className="topbar-actions">
              {tab !== "public" && (
                <div className="search">
                  <Search size={16} />
                  <input placeholder="Hledat…" value={query} onChange={(e) => setQuery(e.target.value)} />
                </div>
              )}
              {tab === "clients" && (
                <button className="btn btn-primary" onClick={() => setModal({ type: "client" })}>
                  <Plus size={16} /> Klient
                </button>
              )}
              {tab === "items" && (
                <>
                  <button className="btn btn-primary" onClick={() => setModal({ type: "item" })}>
                    <Plus size={16} /> Pomůcka
                  </button>
                </>
              )}
              {tab === "reservations" && resView !== "sales" && (
                <button className="btn btn-primary" onClick={() => setModal({ type: "reservation" })}>
                  <Plus size={16} /> Výpůjčka
                </button>
              )}
              {tab === "reservations" && resView === "sales" && (
                <button className="btn btn-primary" onClick={() => setModal({ type: "sale" })}>
                  <Plus size={16} /> Prodej
                </button>
              )}
              {tab === "payments" && (
                <>
                  <button className="btn btn-ghost" onClick={exportPaymentsCSV}>
                    Export CSV
                  </button>
                  <button className="btn btn-primary" onClick={() => setModal({ type: "payment" })}>
                    <Plus size={16} /> Platba
                  </button>
                </>
              )}
              {tab === "public" && (
                <>
                  <button
                    className="btn btn-ghost"
                    onClick={() => {
                      navigator.clipboard
                        .writeText(PUBLIC_SMS_TEXT)
                        .then(() => showToast("Text s odkazem zkopírován"))
                        .catch(() => showToast("Kopírování se nezdařilo"));
                    }}
                  >
                    <Copy size={16} /> Kopírovat text
                  </button>
                  <a className="btn btn-primary" href={`sms:?body=${encodeURIComponent(PUBLIC_SMS_TEXT)}`}>
                    <MessageSquare size={16} /> Poslat SMS s odkazem
                  </a>
                  <a className="btn btn-ghost" href={PUBLIC_URL} target="_blank" rel="noopener noreferrer">
                    <ExternalLink size={16} /> Otevřít veřejnou stránku
                  </a>
                </>
              )}
            </div>
          )}
        </header>

        <div className="content">
          {tab === "dashboard" && (
            <Dashboard
              stats={stats}
              items={itemsWithStatus}
              clients={data.clients}
              reservations={data.reservations}
              paymentDueReservations={paymentDueReservations}
              sales={data.sales}
              onCompleteSale={completeSale}
              onEditSale={(id) => setModal({ type: "sale-edit", editId: id })}
              onPaySale={(id) => setModal({ type: "payment", saleId: id })}
              paidBySale={paidBySale}
              paidByReservation={paidByReservation}
              onEditReservation={(id) => setModal({ type: "reservation-edit", editId: id })}
              onPayReservation={(id) => setModal({ type: "payment", reservationId: id })}
              onReturnReservation={startReturn}
              onGoto={setTab}
              onApprove={approveReservation}
              onReject={rejectReservation}
            />
          )}

          {tab === "clients" && (
            <div className="grid-cards">
              {filteredClients.length === 0 && <Empty text="Zatím žádní klienti. Přidejte prvního." />}
              {filteredClients.map((c) => {
                const active = data.reservations.filter((r) => r.clientId === c.id && r.status === "active").length;
                const past = data.reservations.filter((r) => r.clientId === c.id && r.status === "returned").length;
                return (
                  <div className="card" key={c.id}>
                    <div className="card-row">
                      <div className="avatar">{initials(c.name)}</div>
                      <div className="grow">
                        <div className="card-title">{c.name}</div>
                        <div className="card-sub mono">
                          {c.phone ? (
                            <a className="tel-link" href={`tel:${c.phone.replace(/\s/g, "")}`}>{c.phone}</a>
                          ) : (
                            "bez telefonu"
                          )}
                        </div>
                      </div>
                    </div>
                    {c.address && <div className="card-line">{c.address}</div>}
                    {c.note && <div className="card-note">{c.note}</div>}
                    {past > 0 && (
                      <button
                        className="link-btn"
                        style={{ marginTop: 8 }}
                        onClick={() => {
                          setResView("archive");
                          setQuery(c.name);
                          setTab("reservations");
                        }}
                      >
                        <History size={14} /> Historie ({past} ukončen{past === 1 ? "á" : past < 5 ? "é" : "ých"})
                      </button>
                    )}
                    <div className="card-foot-actions">
                      <span className="card-foot">{active > 0 ? `${active} aktivní výpůjčka/y` : "žádná aktivní výpůjčka"}</span>
                      <span style={{ display: "flex", alignItems: "center", gap: 12 }}>
                        <button className="link-btn" onClick={() => setModal({ type: "client", editId: c.id })}>
                          Upravit
                        </button>
                        <button className="icon-btn danger" onClick={() => removeClient(c.id)}>
                          <Trash2 size={16} />
                        </button>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {tab === "items" && data.services.length > 0 && (
            <div className="services-box">
              <div className="services-box-title">Doprava a služby</div>
              {data.services.map((s) => (
                <div className="services-box-row" key={s.id}>
                  <span>{s.name}</span>
                  <span className="mono">{s.priceText}</span>
                </div>
              ))}
            </div>
          )}
          {tab === "items" && (
            <div className="grid-cards">
              {filteredItems.length === 0 && <Empty text="Zatím žádné pomůcky. Přidejte první kus." />}
              {filteredItems.map((it) => (
                <div className="card item-card" key={it.id}>
                  <div className="card-row">
                    <div className="grow">
                      <div className="card-title">{it.name}</div>
                      <div className="card-sub">{it.category || "bez kategorie"}</div>
                    </div>
                    <StampBadge status={it.status} />
                  </div>
                  <div className="photo-row">
                    {(it.photoIds || []).map((photoId) => (
                      <div className="photo-thumb" key={photoId}>
                        <img src={`/api/public/photo/${photoId}`} alt={it.name} />
                        <button
                          type="button"
                          className="photo-thumb-remove"
                          onClick={() => removeItemPhoto(it.id, photoId)}
                          title="Smazat fotku"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ))}
                    <label className="photo-add">
                      <Camera size={16} />
                      <input
                        type="file"
                        accept="image/*"
                        hidden
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) addItemPhoto(it.id, file);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  </div>
                  <div className="card-line mono">
                    {czk(it.dailyRate)} / den
                    {it.monthlyRate ? ` · ${czk(it.monthlyRate)} / měsíc` : ""}
                    {it.priceTiers && it.priceTiers.length > 1 && (
                      <span className="tier-hint"> · {it.priceTiers.slice(1).map((t) => `${t.days}+ dní: ${t.rate} Kč`).join(", ")}</span>
                    )}
                  </div>
                  <div className="stock-row">
                    <span className="stock-pill">Skladem: {it.quantityTotal}</span>
                    <span className={"stock-pill" + (it.availableQty === 0 ? " stock-empty" : "")}>Volno: {it.availableQty}</span>
                    {it.rentedQty > 0 && <span className="stock-pill">Půjčeno: {it.rentedQty}</span>}
                    {it.orderedQty > 0 && <span className="stock-pill stock-ordered">Objednáno k prodeji: {it.orderedQty}</span>}
                  </div>
                  {it.activeReservations && it.activeReservations.length > 0 && (
                    <div className="mini-list">
                      {it.activeReservations.map((r) => {
                        const overdue = r.endDate && r.endDate < todayISO();
                        return (
                          <div key={r.id} className={"card-note" + (overdue ? " warn" : "")}>
                            {clientById(r.clientId)?.name || "neznámý klient"} · {r.quantity || 1}× · {r.endDate ? `do ${fmtDate(r.endDate)}` : "datum vrácení otevřené"}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <div className="card-foot-actions">
                    <button className="link-btn" onClick={() => setModal({ type: "item", editId: it.id })}>
                      Upravit
                    </button>
                    <button className="link-btn" onClick={() => setItemService(it.id, !it.serviceFlag)}>
                      {it.serviceFlag ? "Vrátit do nabídky" : "K servisu"}
                    </button>
                    {!it.serviceFlag && it.availableQty > 0 && (
                      <button className="link-btn" onClick={() => setModal({ type: "sale", itemId: it.id })}>
                        <ShoppingBag size={14} /> Prodat
                      </button>
                    )}
                    <button className="icon-btn danger" onClick={() => removeItem(it.id)}>
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === "reservations" && (
            <>
            <div className="segment">
              <button className={resView === "current" ? "active" : ""} onClick={() => setResView("current")}>
                Aktuální ({currentCount})
              </button>
              <button className={resView === "archive" ? "active" : ""} onClick={() => setResView("archive")}>
                <Archive size={14} /> Archiv ({archivedCount})
              </button>
              <button className={resView === "sales" ? "active" : ""} onClick={() => setResView("sales")}>
                <ShoppingBag size={14} /> Prodeje ({data.sales.length})
                {orderedSalesCount > 0 && <span className="segment-badge">{orderedSalesCount} objedn.</span>}
              </button>
            </div>
            {resView === "archive" && (
              <div className="segment-hint">
                Ukončené a zamítnuté výpůjčky. Klienta najdeš přes „Hledat…" nahoře (jméno, telefon, adresa, pomůcka).
              </div>
            )}
            {resView === "sales" && (
              <div className="table-wrap">
                {filteredSales.length === 0 && (
                  <Empty
                    text={
                      q
                        ? "Nic neodpovídá hledání."
                        : "Zatím žádný prodej. Přidej ho tlačítkem „+ Prodej\" nahoře, z karty pomůcky nebo u aktivní výpůjčky."
                    }
                  />
                )}
                {filteredSales.length > 0 && (
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Datum</th>
                        <th>Klient</th>
                        <th>Pomůcka</th>
                        <th>Cena</th>
                        <th>Zaplaceno</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredSales.map((s) => {
                        const client = clientById(s.clientId);
                        const paid = paidBySale[s.id] || 0;
                        const remaining = s.price - paid;
                        const isOrder = s.status === "ordered";
                        const cancelled = s.status === "cancelled";
                        const late = isOrder && s.date < todayISO();
                        return (
                          <tr key={s.id} className={cancelled ? "row-muted" : ""}>
                            <td className="mono">
                              {fmtDate(s.date)}
                              {isOrder && (
                                <div className={"table-subtext order-tag" + (late ? " order-late" : "")}>
                                  {late ? "objednáno · po termínu" : "objednáno · vyzvednutí"}
                                </div>
                              )}
                              {cancelled && <div className="table-subtext">objednávka zrušena</div>}
                            </td>
                            <td>
                              {client?.name || "—"}
                              {client?.phone && (
                                <div className="table-subtext mono">
                                  <a className="tel-link" href={`tel:${client.phone.replace(/\s/g, "")}`}>{client.phone}</a>
                                </div>
                              )}
                            </td>
                            <td>
                              {s.itemName}
                              {s.quantity > 1 ? ` ×${s.quantity}` : ""}
                              {s.reservationId && <div className="table-subtext">po výpůjčce</div>}
                              {s.note && <div className="table-subtext">{s.note}</div>}
                            </td>
                            <td className="mono">{czk(s.price)}</td>
                            <td>
                              {cancelled ? (
                                paid > 0 ? <span className="pay-select pay-pill pay-zaloha">záloha {czk(paid)}</span> : "—"
                              ) : remaining <= 0 ? (
                                <span className="pay-select pay-pill pay-zaplaceno">Zaplaceno</span>
                              ) : paid > 0 ? (
                                <span className="pay-select pay-pill pay-zaloha">zbývá {czk(remaining)}</span>
                              ) : (
                                <span className="pay-select pay-pill pay-nezaplaceno">Nezaplaceno</span>
                              )}
                            </td>
                            <td>
                              <div className="row-actions sale-actions">
                                {isOrder && (
                                  <>
                                    <button className="link-btn" onClick={() => completeSale(s.id)} title="Potvrdit prodej">
                                      <Check size={14} /> Potvrdit
                                    </button>
                                    <button className="link-btn link-btn-danger" onClick={() => cancelSale(s.id)}>
                                      Zrušit
                                    </button>
                                  </>
                                )}
                                {remaining > 0 && !cancelled && (
                                  <button
                                    className="link-btn"
                                    onClick={() => setModal({ type: "payment", saleId: s.id })}
                                    title="Zaznamenat platbu za prodej"
                                  >
                                    <Wallet size={14} /> Platba
                                  </button>
                                )}
                                <button className="icon-btn" onClick={() => setModal({ type: "sale-edit", editId: s.id })} title="Upravit">
                                  <Pencil size={14} />
                                </button>
                                <button className="icon-btn danger" onClick={() => removeSale(s.id)} title="Smazat prodej">
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            )}
            {resView !== "sales" && (
            <div className="table-wrap">
              {sortedReservations.length === 0 && (
                <Empty
                  text={
                    q
                      ? "Nic neodpovídá hledání."
                      : resView === "archive"
                        ? "Archiv je zatím prázdný."
                        : "Žádné aktuální výpůjčky."
                  }
                />
              )}
              {sortedReservations.length > 0 && (
                <table className="table">
                  <thead>
                    <tr>
                      <th>Klient</th>
                      <th>Pomůcka</th>
                      <th>Od</th>
                      <th>Do</th>
                      <th>Cena</th>
                      <th>Úhrada</th>
                      <th>Stav</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedReservations.map((r) => {
                      const item = data.items.find((i) => i.id === r.itemId);
                      const client = clientById(r.clientId);
                      const overdue = r.status === "active" && r.endDate && r.endDate < todayISO();
                      const st = overdue ? "overdue" : r.status === "active" ? "rented" : r.status;
                      const openEndedActive = r.status === "active" && !r.endDate;
                      // u flexibilní (dosud neukončené) výpůjčky appka průběžně počítá odhad ceny k dnešnímu dni
                      const daysSoFar = openEndedActive ? Math.max(1, daysBetween(r.startDate, todayISO()) + 1) : null;
                      const estimatedPrice =
                        openEndedActive && item ? calcRentalPrice(item, r.startDate, todayISO(), r.quantity || 1).price : null;
                      return (
                        <tr key={r.id}>
                          <td>
                            {client?.name || "—"}
                            {client?.phone && (
                              <div className="table-subtext mono">
                                <a className="tel-link" href={`tel:${client.phone.replace(/\s/g, "")}`}>{client.phone}</a>
                              </div>
                            )}
                            {resView === "archive" && client?.address && (
                              <div className="table-subtext">{client.address}</div>
                            )}
                          </td>
                          <td>{item?.name || "—"}{r.quantity > 1 ? ` ×${r.quantity}` : ""}</td>
                          <td className="mono">{fmtDate(r.startDate)}</td>
                          <td className="mono">
                            {openEndedActive ? <span className="tier-applied">otevřeno ({daysSoFar}. den)</span> : fmtDate(r.endDate)}
                          </td>
                          <td className="mono">
                            {estimatedPrice !== null ? (
                              <>
                                ~{czk(estimatedPrice)}
                                <div className="table-subtext">odhad k dnešku</div>
                              </>
                            ) : (
                              czk(r.price)
                            )}
                            {paidByReservation[r.id] > 0 && (
                              <div className="table-subtext paid-subtext">zaplaceno {czk(paidByReservation[r.id])}</div>
                            )}
                            {paymentDueMap[r.id] !== undefined && (
                              <div className="table-subtext payment-due-subtext">
                                zkontrolovat platbu ({paymentDueMap[r.id]} dní)
                              </div>
                            )}
                          </td>
                          <td>
                            {r.status === "pending" || r.status === "rejected" ? (
                              "—"
                            ) : (
                              <select
                                className={"pay-select pay-" + (r.paymentStatus || "nezaplaceno")}
                                value={r.paymentStatus || "nezaplaceno"}
                                onChange={(e) => setPaymentStatus(r.id, e.target.value)}
                              >
                                <option value="nezaplaceno">Nezaplaceno</option>
                                <option value="zaloha">Záloha</option>
                                <option value="zaplaceno">Zaplaceno</option>
                              </select>
                            )}
                          </td>
                          <td>
                            {r.status === "returned" ? (
                              <span className="stamp" style={{ color: "#6B6555", borderColor: "#6B6555", background: "#F1ECD8" }}>
                                Vráceno {fmtDate(r.returnedAt)}
                              </span>
                            ) : (
                              <StampBadge status={st} />
                            )}
                          </td>
                          <td>
                            <div className="row-actions">
                              {r.status === "active" && (
                                <button className="link-btn" onClick={() => startReturn(r)}>
                                  <Check size={14} /> Vrátit
                                </button>
                              )}
                              {r.status === "active" && item && (
                                <button
                                  className="link-btn"
                                  onClick={() => setModal({ type: "sale", itemId: r.itemId, reservationId: r.id })}
                                  title="Klient si pomůcku koupí — výpůjčka se tím ukončí"
                                >
                                  <ShoppingBag size={14} /> Prodat
                                </button>
                              )}
                              {r.status === "pending" && (
                                <>
                                  <button className="link-btn" onClick={() => approveReservation(r.id)}>
                                    <Check size={14} /> Schválit
                                  </button>
                                  <button className="link-btn link-btn-danger" onClick={() => rejectReservation(r.id)}>
                                    Zamítnout
                                  </button>
                                </>
                              )}
                              {r.status === "returned" && (
                                <button className="link-btn" onClick={() => unreturnReservation(r.id)}>
                                  <RotateCcw size={14} /> Vrátit zpět
                                </button>
                              )}
                              {r.status !== "rejected" && (
                                <button
                                  className="link-btn"
                                  onClick={() => setModal({ type: "payment", reservationId: r.id })}
                                  title="Zaznamenat platbu k této výpůjčce"
                                >
                                  <Wallet size={14} /> Platba
                                </button>
                              )}
                              {r.status !== "rejected" && savedProtocolOf(r.id) && (
                                <button
                                  className="link-btn link-btn-ok"
                                  title={`Podepsaný protokol uložený ${fmtDate(savedProtocolOf(r.id).createdAt.slice(0, 10))}`}
                                  onClick={() => {
                                    if (!openSavedProtocol(savedProtocolOf(r.id).id))
                                      showToast("Prohlížeč zablokoval nové okno — povol vyskakovací okna pro appku");
                                  }}
                                >
                                  <FileText size={14} /> Protokol ✓
                                </button>
                              )}
                              {r.status !== "rejected" && !savedProtocolOf(r.id) && (
                                <button
                                  className="link-btn"
                                  title="Předávací protokol k vyplnění, podpisu a tisku"
                                  onClick={() => {
                                    // pomůcky stejného klienta předané týž den (z košíku) patří do jednoho protokolu
                                    const group = data.reservations.filter(
                                      (x) => x.clientId === r.clientId && x.startDate === r.startDate && x.status !== "rejected"
                                    );
                                    const ok = openProtocol({
                                      reservations: group,
                                      client: clientById(r.clientId),
                                      items: data.items,
                                      payments: data.payments,
                                      services: data.services,
                                      saveTo: {
                                        origin: window.location.origin,
                                        clientId: r.clientId,
                                        reservationIds: group.map((x) => x.id),
                                      },
                                    });
                                    if (!ok) showToast("Prohlížeč zablokoval nové okno — povol vyskakovací okna pro appku");
                                  }}
                                >
                                  <FileText size={14} /> Protokol
                                </button>
                              )}
                              {(r.status === "active" || r.status === "pending") && (
                                <button
                                  className="icon-btn"
                                  onClick={() => setModal({ type: "reservation-edit", editId: r.id })}
                                  title="Upravit výpůjčku"
                                >
                                  <Pencil size={14} />
                                </button>
                              )}
                              <button className="icon-btn danger" onClick={() => deleteReservation(r.id)} title="Smazat výpůjčku">
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
            )}
            </>
          )}

          {tab === "payments" && (
            <div className="table-wrap">
              {data.payments.length === 0 && <Empty text="Zatím žádné platby." />}
              {data.payments.length > 0 && (
                <table className="table">
                  <thead>
                    <tr>
                      <th>Datum</th>
                      <th>Klient</th>
                      <th>Částka</th>
                      <th>Způsob</th>
                      <th>VS</th>
                      <th>Poznámka</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...data.payments]
                      .sort((a, b) => (b.date || "").localeCompare(a.date || ""))
                      .map((p) => (
                        <tr key={p.id}>
                          <td className="mono">{fmtDate(p.date)}</td>
                          <td>
                            {clientById(p.clientId)?.name || "—"}
                            {p.reservationId && (
                              <div className="table-subtext">
                                {itemById(data.reservations.find((r) => r.id === p.reservationId)?.itemId)?.name || "výpůjčka"}
                              </div>
                            )}
                            {p.saleId && (
                              <div className="table-subtext">
                                prodej: {data.sales.find((s) => s.id === p.saleId)?.itemName || "—"}
                              </div>
                            )}
                          </td>
                          <td className="mono">{czk(p.amount)}</td>
                          <td>{p.method}</td>
                          <td className="mono">{p.variableSymbol || "—"}</td>
                          <td>{p.note}</td>
                          <td>
                            <div className="row-actions">
                              <button
                                className="icon-btn"
                                onClick={() => setModal({ type: "payment", editId: p.id })}
                                title="Upravit platbu"
                              >
                                <Pencil size={14} />
                              </button>
                              <button className="icon-btn danger" onClick={() => removePayment(p.id)}>
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
          {tab === "public" && <PublicStockPage items={itemsWithStatus} />}
        </div>
      </main>

      {toast && <div className="toast">{toast}</div>}

      {modal?.type === "client" && (
        <ClientModal
          initial={modal.editId ? data.clients.find((c) => c.id === modal.editId) : null}
          onClose={() => setModal(null)}
          onSave={async (c) => {
            let ok;
            if (modal.editId) {
              ok = await updateClient(modal.editId, c);
              if (ok) showToast("Klient upraven");
            } else {
              ok = await addClient(c);
              if (ok) showToast("Klient přidán");
            }
            if (ok) setModal(null);
          }}
        />
      )}
      {modal?.type === "item" && (
        <ItemModal
          initial={modal.editId ? data.items.find((i) => i.id === modal.editId) : null}
          onClose={() => setModal(null)}
          onSave={async (it) => {
            let ok;
            if (modal.editId) {
              ok = await updateItem(modal.editId, it);
              if (ok) showToast("Pomůcka upravena");
            } else {
              ok = await addItem(it);
              if (ok) showToast("Pomůcka přidána");
            }
            if (ok) setModal(null);
          }}
        />
      )}
      {modal?.type === "reservation" && (
        <ReservationModal
          clients={data.clients}
          items={itemsWithStatus.filter((i) => i.status !== "service")}
          onClose={() => setModal(null)}
          onSave={async (list, newClient) => {
            if (newClient) {
              try {
                const created = await api.createClient(newClient);
                setData((d) => ({ ...d, clients: [...d.clients, created] }));
                list = list.map((r) => ({ ...r, clientId: created.id }));
              } catch (e) {
                showToast(e.message);
                return;
              }
            }
            const results = [];
            for (const r of list) {
              results.push(await addReservation(r));
            }
            const createdCount = results.filter(Boolean).length;
            if (createdCount > 0) {
              setModal(null);
              const pendingCount = results.filter((c) => c && c.status === "pending").length;
              if (createdCount < list.length) {
                showToast(`Vytvořeno ${createdCount} z ${list.length} výpůjček — zbytek se nepodařilo uložit`);
              } else if (list.length > 1) {
                showToast(
                  pendingCount > 0
                    ? `Vytvořeno ${createdCount} (${pendingCount}× nezávazná rezervace — najdeš ji v Přehledu mezi žádostmi)`
                    : `Vytvořeno ${createdCount} výpůjček`
                );
              } else {
                showToast(
                  pendingCount > 0
                    ? "Nezávazná rezervace vytvořena — najdeš ji v Přehledu, Schválit až si klient pomůcku vezme"
                    : "Výpůjčka vytvořena"
                );
              }
            }
          }}
        />
      )}
      {modal?.type === "reservation-edit" && (
        <EditReservationModal
          reservation={data.reservations.find((r) => r.id === modal.editId)}
          item={data.items.find((i) => i.id === data.reservations.find((r) => r.id === modal.editId)?.itemId)}
          client={clientById(data.reservations.find((r) => r.id === modal.editId)?.clientId)}
          onClose={() => setModal(null)}
          onSave={async (patch) => {
            const ok = await updateReservation(modal.editId, patch);
            if (ok) {
              setModal(null);
              showToast("Výpůjčka upravena");
            }
          }}
        />
      )}
      {modal?.type === "reservation-return" && (
        <ReturnReservationModal
          reservation={data.reservations.find((r) => r.id === modal.editId)}
          item={data.items.find((i) => i.id === data.reservations.find((r) => r.id === modal.editId)?.itemId)}
          client={clientById(data.reservations.find((r) => r.id === modal.editId)?.clientId)}
          alreadyPaid={paidByReservation[modal.editId] || 0}
          onClose={() => setModal(null)}
          onSave={async (finalize) => {
            const ok = await returnReservation(modal.editId, finalize);
            if (ok) {
              setModal(null);
              showToast("Výpůjčka ukončena");
            }
          }}
        />
      )}
      {modal?.type === "sale" && (
        <SaleModal
          clients={data.clients}
          item={modal.itemId ? itemById(modal.itemId) : null}
          items={itemsWithStatus.filter((i) => !i.serviceFlag)}
          reservation={modal.reservationId ? data.reservations.find((r) => r.id === modal.reservationId) : null}
          clientById={clientById}
          onClose={() => setModal(null)}
          onSave={async (s) => {
            if (s.newClient) {
              try {
                const created = await api.createClient(s.newClient);
                setData((d) => ({ ...d, clients: [...d.clients, created] }));
                s = { ...s, clientId: created.id, newClient: undefined };
              } catch (e) {
                showToast(e.message);
                return;
              }
            }
            const ok = await addSale(s);
            if (ok) {
              setModal(null);
              showToast(s.ordered ? "Objednávka zapsána" : s.reservationId ? "Prodáno — výpůjčka ukončena" : "Prodej zapsán");
            }
          }}
        />
      )}
      {modal?.type === "sale-edit" && (
        <SaleEditModal
          sale={data.sales.find((s) => s.id === modal.editId)}
          clients={data.clients}
          item={(() => {
            const s = data.sales.find((x) => x.id === modal.editId);
            return s?.itemId ? itemById(s.itemId) : null;
          })()}
          onClose={() => setModal(null)}
          onSave={async (patch) => {
            const ok = await updateSale(modal.editId, patch);
            if (ok) {
              setModal(null);
              showToast("Uloženo");
            }
          }}
        />
      )}
      {modal?.type === "payment" && (
        <PaymentModal
          clients={data.clients}
          clientById={clientById}
          initial={modal.editId ? data.payments.find((p) => p.id === modal.editId) : null}
          reservation={(() => {
            const sale = modal.saleId && data.sales.find((s) => s.id === modal.saleId);
            if (sale) {
              return {
                kind: "sale",
                id: sale.id,
                clientId: sale.clientId,
                price: sale.price,
                alreadyPaid: paidBySale[sale.id] || 0,
                item: { name: sale.itemName },
                client: clientById(sale.clientId),
              };
            }
            const r = modal.reservationId && data.reservations.find((res) => res.id === modal.reservationId);
            if (!r) return null;
            const item = data.items.find((i) => i.id === r.itemId);
            // u aktivní výpůjčky bez pevného data vrácení appka v tabulce
            // ukazuje živě dopočítávaný odhad ceny k dnešnímu dni, ne uloženou
            // (starou) cenu — platba tu musí počítat se stejným číslem
            const openEndedActive = r.status === "active" && !r.endDate;
            const price =
              openEndedActive && item ? calcRentalPrice(item, r.startDate, todayISO(), r.quantity || 1).price : r.price;
            return {
              // dlouhodobá výpůjčka s měsíční sazbou se platí po měsících — předvyplnit jeden měsíc
              suggestedAmount: openEndedActive && item?.monthlyRate ? item.monthlyRate * (r.quantity || 1) : undefined,
              id: r.id,
              clientId: r.clientId,
              price,
              alreadyPaid: paidByReservation[r.id] || 0,
              item,
              client: clientById(r.clientId),
            };
          })()}
          onClose={() => setModal(null)}
          onSave={async (p) => {
            const ok = modal.editId ? await updatePayment(modal.editId, p) : await addPayment(p);
            const r = !modal.editId && p.reservationId && data.reservations.find((x) => x.id === p.reservationId);
            if (ok && r && r.paymentStatus !== "zaplaceno") {
              const item = data.items.find((i) => i.id === r.itemId);
              const openEndedActive = r.status === "active" && !r.endDate;
              const price = openEndedActive && item ? calcRentalPrice(item, r.startDate, todayISO(), r.quantity || 1).price : r.price;
              const paid = (paidByReservation[r.id] || 0) + Number(p.amount || 0);
              const next = paid >= price ? "zaplaceno" : "zaloha";
              if (next !== r.paymentStatus) await setPaymentStatus(r.id, next);
            }
            if (ok) {
              setModal(null);
              showToast(modal.editId ? "Platba upravena" : "Platba zaznamenána");
            }
          }}
        />
      )}
    </div>
  );
}

function LoginScreen({ onLoggedIn }) {
  const [usernames, setUsernames] = useState([]);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    api
      .getUsers()
      .then((list) => {
        setUsernames(list);
        if (list.length > 0) setUsername(list[0]);
      })
      .catch(() => {});
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!username || !password || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      await api.login(username, password);
      onLoggedIn(username);
    } catch (e) {
      setError(e.message || "Přihlášení se nezdařilo.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="loading-screen">
      <Style />
      <form className="login-card" onSubmit={handleSubmit}>
        <div className="login-brand">
          <img className="brand-mark" src="/icon-512.png" alt="REHARENT Krkonoše" />
          <div>
            <div className="brand-title" style={{ color: "#20281F" }}>REHARENT Krkonoše</div>
            <div className="card-sub">Půjčovna rehabilitačních pomůcek a motodlah</div>
          </div>
        </div>

        <Field label="Uživatel">
          {usernames.length > 0 ? (
            <select value={username} onChange={(e) => setUsername(e.target.value)}>
              {usernames.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          ) : (
            <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Uživatelské jméno" />
          )}
        </Field>
        <Field label="Heslo">
          <input
            type="password"
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
          />
        </Field>

        {error && <div className="login-error">{error}</div>}

        <button
          className="btn btn-primary"
          type="submit"
          disabled={submitting || !username || !password}
          style={{ width: "100%", justifyContent: "center" }}
        >
          {submitting ? "Přihlašuji…" : "Přihlásit se"}
        </button>
      </form>
    </div>
  );
}

function titleFor(tab) {
  return { dashboard: "Přehled", clients: "Klienti", items: "Pomůcky", reservations: "Výpůjčky", payments: "Platby", public: "Veřejný přehled" }[tab];
}

export function PublicStockPage({ items, standalone, onReserve }) {
  const visible = items.filter((i) => !i.serviceFlag);
  const byCategory = {};
  visible.forEach((it) => {
    const cat = it.category || "Ostatní";
    (byCategory[cat] = byCategory[cat] || []).push(it);
  });
  const categories = Object.keys(byCategory).sort();

  return (
    <div className="public-page">
      <div className="public-note">
        <Globe size={14} />{" "}
        {standalone ? (
          "Tato stránka je veřejně dostupná bez přihlášení — odkaz na ni můžeš sdílet s klienty. Jména klientů se zde nezobrazují."
        ) : (
          <>Takhle vidí dostupnost klienti na veřejném odkazu <span className="mono">/verejny-prehled</span> — bez přihlášení, bez jmen klientů.</>
        )}
      </div>
      <div className="public-hero">
        <h2>Aktuální dostupnost pomůcek</h2>
        <p>Přehled se aktualizuje automaticky podle skladu.</p>
      </div>
      {categories.length === 0 && <Empty text="Zatím žádné pomůcky k zobrazení." />}
      {categories.map((cat) => (
        <div key={cat} className="public-section">
          <div className="public-cat-title">{cat}</div>
          <div className="grid-cards">
            {byCategory[cat].map((it) => (
              <div className="card public-card" key={it.id}>
                {it.photoIds && it.photoIds.length > 0 && (
                  <div className="public-card-photos">
                    {it.photoIds.slice(0, 3).map((photoId) => (
                      <img key={photoId} src={`/api/public/photo/${photoId}`} alt={it.name} />
                    ))}
                  </div>
                )}
                <div className="card-title">{it.name}</div>
                <div className="card-line mono">
                  {czk(it.dailyRate)} / den
                    {it.monthlyRate ? ` · ${czk(it.monthlyRate)} / měsíc` : ""}
                  {it.priceTiers && it.priceTiers.length > 1 && (
                    <span className="tier-hint"> · {it.priceTiers.slice(1).map((t) => `${t.days}+ dní: ${t.rate} Kč`).join(", ")}</span>
                  )}
                </div>
                {it.availableQty > 0 ? (
                  <span className="stock-pill public-ok">Skladem {it.availableQty} ks</span>
                ) : (
                  <span className="stock-pill stock-empty">Momentálně půjčeno</span>
                )}
                {onReserve && (
                  <button className="link-btn public-reserve-btn" onClick={() => onReserve(it)}>
                    {it.availableQty > 0 ? "Rezervovat →" : "Rezervovat na později →"}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function initials(name) {
  return (name || "?")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase())
    .join("");
}

function NavBtn({ icon, label, active, onClick, badge }) {
  return (
    <button className={"nav-btn" + (active ? " active" : "")} onClick={onClick}>
      {icon}
      <span className="nav-label">{label}</span>
      {badge > 0 && <span className="nav-badge">{badge}</span>}
    </button>
  );
}

export function Empty({ text }) {
  return <div className="empty">{text}</div>;
}

const DUE_SOON_DAYS = 5;

function DashClient({ client }) {
  if (!client) return <>—</>;
  return (
    <>
      {client.name}
      {client.phone && (
        <>
          {" · "}
          <a className="tel-link" href={`tel:${client.phone.replace(/\s/g, "")}`} onClick={(e) => e.stopPropagation()}>
            {client.phone}
          </a>
        </>
      )}
    </>
  );
}

function Dashboard({
  stats,
  items,
  clients,
  reservations,
  paymentDueReservations,
  sales = [],
  paidBySale = {},
  paidByReservation = {},
  onCompleteSale,
  onEditSale,
  onPaySale,
  onEditReservation,
  onPayReservation,
  onReturnReservation,
  onGoto,
  onApprove,
  onReject,
}) {
  const openOrders = sales
    .filter((s) => s.status === "ordered")
    .sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  const pendingReservations = reservations.filter((r) => r.status === "pending");
  const today = todayISO();
  const itemName = (id) => items.find((i) => i.id === id)?.name || "—";
  const clientOf = (id) => clients.find((c) => c.id === id);
  // aktivní výpůjčky s pevným datem vrácení, které se blíží (ale ještě
  // nejsou po termínu) — doplňuje "Po termínu vrácení" o pohled dopředu
  const dueSoon = reservations
    .filter((r) => r.status === "active" && r.endDate && r.endDate >= today && daysBetween(today, r.endDate) <= DUE_SOON_DAYS)
    .map((r) => ({ reservation: r, daysLeft: daysBetween(today, r.endDate) }))
    .sort((a, b) => a.daysLeft - b.daysLeft);
  const overdue = reservations
    .filter((r) => r.status === "active" && r.endDate && r.endDate < today)
    .sort((a, b) => a.endDate.localeCompare(b.endDate));

  const paidLine = (r) => {
    const paid = paidByReservation[r.id] || 0;
    return paid > 0 ? ` · zaplaceno ${czk(paid)}` : "";
  };
  const resActions = (r, { pay = true, ret = true } = {}) => (
    <div className="card-foot-actions dash-actions">
      {pay && (
        <button className="link-btn" onClick={() => onPayReservation(r.id)}>
          <Wallet size={14} /> Platba
        </button>
      )}
      {ret && (
        <button className="link-btn" onClick={() => onReturnReservation(r)}>
          <Check size={14} /> Vrátit
        </button>
      )}
      <button className="link-btn" onClick={() => onEditReservation(r.id)}>
        <Pencil size={14} /> Upravit
      </button>
    </div>
  );
  return (
    <div>
      <div className="stat-grid">
        <div className="stat-card">
          <div className="stat-num">{stats.totalItems}</div>
          <div className="stat-label">Pomůcek celkem</div>
        </div>
        <div className="stat-card">
          <div className="stat-num">{stats.rentedNow}</div>
          <div className="stat-label">Aktuálně půjčeno</div>
        </div>
        <div className="stat-card accent-danger">
          <div className="stat-num">{stats.overdue}</div>
          <div className="stat-label">Po termínu</div>
        </div>
        <div className="stat-card accent-primary">
          <div className="stat-num mono">{czk(stats.revenueThisMonth)}</div>
          <div className="stat-label">Tržby tento měsíc</div>
        </div>
      </div>

      {stats.paymentDue > 0 && (
        <>
          <div className="section-title">Zkontrolovat měsíční platbu ({stats.paymentDue})</div>
          <div className="grid-cards">
            {paymentDueReservations.map(({ reservation: r, daysSincePayment }) => (
              <div className="card" key={r.id}>
                <div className="card-row card-click" onClick={() => onEditReservation(r.id)}>
                  <AlertTriangle size={16} color="#8A6D3B" />
                  <div className="grow">
                    <div className="card-title">{itemName(r.itemId)}{r.quantity > 1 ? ` ×${r.quantity}` : ""}</div>
                    <div className="card-sub"><DashClient client={clientOf(r.clientId)} /></div>
                    <div className="card-sub">
                      {daysSincePayment} dní bez zaznamenané platby{paidLine(r)}
                    </div>
                  </div>
                </div>
                {resActions(r)}
              </div>
            ))}
          </div>
        </>
      )}

      {openOrders.length > 0 && (
        <>
          <div className="section-title">Objednávky k vyřízení ({openOrders.length})</div>
          <div className="grid-cards">
            {openOrders.map((s) => {
              const days = daysBetween(today, s.date);
              const when = days < 0 ? `po termínu (${fmtDate(s.date)})` : days === 0 ? "dnes" : days === 1 ? "zítra" : `${fmtDate(s.date)} (za ${days} dní)`;
              const paid = paidBySale[s.id] || 0;
              return (
                <div className="card" key={s.id}>
                  <div className="card-row card-click" onClick={() => onEditSale(s.id)}>
                    <ShoppingBag size={16} color={days < 0 ? "#B5482F" : "#8A6D3B"} />
                    <div className="grow">
                      <div className="card-title">
                        {s.itemName}
                        {s.quantity > 1 ? ` ×${s.quantity}` : ""}
                      </div>
                      <div className="card-sub"><DashClient client={clientOf(s.clientId)} /></div>
                      <div className="card-sub">
                        Vyzvednutí: {when} · {czk(s.price)}
                        {paid > 0 ? ` · zaplaceno ${czk(paid)}` : ""}
                      </div>
                      {s.note && <div className="card-note">{s.note}</div>}
                    </div>
                  </div>
                  <div className="card-foot-actions dash-actions">
                    {paid < s.price && (
                      <button className="link-btn" onClick={() => onPaySale(s.id)}>
                        <Wallet size={14} /> Platba
                      </button>
                    )}
                    <button className="link-btn" onClick={() => onEditSale(s.id)}>
                      <Pencil size={14} /> Upravit
                    </button>
                    <button className="link-btn" onClick={() => onCompleteSale(s.id)}>
                      <Check size={14} /> Potvrdit prodej
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      <div className="section-title">
        Nové žádosti o rezervaci{pendingReservations.length > 0 ? ` (${pendingReservations.length})` : ""}
      </div>
      {pendingReservations.length === 0 ? (
        <Empty text="Zatím žádné nevyřízené žádosti ani nezávazné rezervace." />
      ) : (
        <div className="grid-cards">
          {pendingReservations.map((r) => (
            <div className="card" key={r.id}>
              <div className="card-row card-click" onClick={() => onEditReservation(r.id)}>
                <div className="grow">
                  <div className="card-title">{itemName(r.itemId)}{r.quantity > 1 ? ` ×${r.quantity}` : ""}</div>
                  <div className="card-sub"><DashClient client={clientOf(r.clientId)} /></div>
                </div>
                <StampBadge status="pending" />
              </div>
              <div className="card-line mono">
                {fmtDate(r.startDate)} – {r.endDate ? fmtDate(r.endDate) : "otevřeno"} · {czk(r.price)}
              </div>
              <div className="card-foot-actions dash-actions">
                <button className="link-btn" onClick={() => onApprove(r.id)}>
                  <Check size={14} /> Schválit
                </button>
                <button className="link-btn" onClick={() => onEditReservation(r.id)}>
                  <Pencil size={14} /> Upravit
                </button>
                <button className="link-btn link-btn-danger" onClick={() => onReject(r.id)}>
                  Zamítnout
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="section-title">Vrací se brzy</div>
      {dueSoon.length === 0 ? (
        <Empty text="Nic se v nejbližších dnech nevrací." />
      ) : (
        <div className="grid-cards">
          {dueSoon.map(({ reservation: r, daysLeft }) => (
            <div className="card" key={r.id}>
              <div className="card-row card-click" onClick={() => onEditReservation(r.id)}>
                <AlertTriangle size={16} color="#8A6D3B" />
                <div className="grow">
                  <div className="card-title">{itemName(r.itemId)}{r.quantity > 1 ? ` ×${r.quantity}` : ""}</div>
                  <div className="card-sub"><DashClient client={clientOf(r.clientId)} /></div>
                  <div className="card-sub">
                    vrátit {daysLeft === 0 ? "dnes" : daysLeft === 1 ? "zítra" : `za ${daysLeft} dní`} ({fmtDate(r.endDate)}){paidLine(r)}
                  </div>
                </div>
              </div>
              {resActions(r)}
            </div>
          ))}
        </div>
      )}

      <div className="section-title">Po termínu vrácení</div>
      {overdue.length === 0 ? (
        <Empty text="Nic není po termínu. Dobrá práce." />
      ) : (
        <div className="grid-cards">
          {overdue.map((r) => (
            <div className="card" key={r.id}>
              <div className="card-row card-click" onClick={() => onEditReservation(r.id)}>
                <AlertTriangle size={16} color="#B5482F" />
                <div className="grow">
                  <div className="card-title">{itemName(r.itemId)}{r.quantity > 1 ? ` ×${r.quantity}` : ""}</div>
                  <div className="card-sub"><DashClient client={clientOf(r.clientId)} /></div>
                  <div className="card-sub">mělo být vráceno {fmtDate(r.endDate)}{paidLine(r)}</div>
                </div>
              </div>
              {resActions(r)}
            </div>
          ))}
        </div>
      )}

      <div className="quick-links">
        <button className="btn btn-ghost" onClick={() => onGoto("clients")}><Users size={16} /> Klienti ({stats.clients})</button>
        <button className="btn btn-ghost" onClick={() => onGoto("items")}><PackageSearch size={16} /> Pomůcky</button>
        <button className="btn btn-ghost" onClick={() => onGoto("reservations")}><CalendarClock size={16} /> Výpůjčky</button>
        <button className="btn btn-ghost" onClick={() => onGoto("payments")}><Wallet size={16} /> Platby</button>
      </div>
    </div>
  );
}

function ClientModal({ onClose, onSave, initial }) {
  const [name, setName] = useState(initial?.name || "");
  const [phone, setPhone] = useState(initial?.phone || "");
  const [address, setAddress] = useState(initial?.address || "");
  const [note, setNote] = useState(initial?.note || "");
  return (
    <Modal title={initial ? "Upravit klienta" : "Nový klient"} onClose={onClose}>
      <Field label="Jméno a příjmení *">
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Jana Nováková" />
      </Field>
      <Field label="Telefon">
        <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+420 601 123 456" />
      </Field>
      <Field label="Adresa">
        <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Ulice 12, Praha" />
      </Field>
      <Field label="Poznámka">
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
      </Field>
      <div className="modal-actions">
        <button className="btn btn-primary" disabled={!name.trim()} onClick={() => onSave({ name: name.trim(), phone, address, note })}>
          {initial ? "Uložit změny" : "Uložit klienta"}
        </button>
      </div>
    </Modal>
  );
}

function ItemModal({ onClose, onSave, initial }) {
  const [name, setName] = useState(initial?.name || "");
  const [category, setCategory] = useState(initial?.category || "");
  const [quantityTotal, setQuantityTotal] = useState(String(initial?.quantityTotal ?? "1"));
  const [monthlyRate, setMonthlyRate] = useState(initial?.monthlyRate ? String(initial.monthlyRate) : "");
  const [tiers, setTiers] = useState(
    initial?.priceTiers && initial.priceTiers.length
      ? initial.priceTiers.map((t) => ({ days: String(t.days), rate: String(t.rate) }))
      : [{ days: "1", rate: initial?.dailyRate ? String(initial.dailyRate) : "" }]
  );

  const updateTier = (idx, field, value) => {
    setTiers((prev) => prev.map((t, i) => (i === idx ? { ...t, [field]: value.replace(/\D/g, "") } : t)));
  };
  const addTier = () => setTiers((prev) => [...prev, { days: "", rate: "" }]);
  const removeTier = (idx) => setTiers((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev));

  const baseRate = Number(tiers[0]?.rate) || 0;
  const canSave = name.trim() && baseRate > 0;

  return (
    <Modal title={initial ? "Upravit pomůcku" : "Nová pomůcka"} onClose={onClose}>
      <Field label="Název *">
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Invalidní vozík odlehčený" />
      </Field>
      <Field label="Kategorie">
        <input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Vozíky / Chodítka / Lůžka…" />
      </Field>
      <Field label="Počet kusů skladem *">
        <input inputMode="numeric" value={quantityTotal} onChange={(e) => setQuantityTotal(e.target.value.replace(/\D/g, ""))} placeholder="3" />
      </Field>

      <div className="field-label" style={{ marginTop: 4 }}>Cenové úrovně (Kč / den)</div>
      <div className="tiers-box">
        {tiers.map((t, idx) => (
          <div className="tier-row" key={idx}>
            <span className="tier-from">
              {idx === 0 ? "od 1. dne" : (
                <>od <input className="tier-days" inputMode="numeric" value={t.days} onChange={(e) => updateTier(idx, "days", e.target.value)} placeholder="14" /> dní</>
              )}
            </span>
            <input className="tier-rate" inputMode="numeric" value={t.rate} onChange={(e) => updateTier(idx, "rate", e.target.value)} placeholder="Kč/den" />
            {idx > 0 && (
              <button className="icon-btn danger" onClick={() => removeTier(idx)}>
                <Trash2 size={14} />
              </button>
            )}
          </div>
        ))}
        <button className="link-btn" onClick={addTier}>+ Přidat zvýhodněnou sazbu od X dní</button>
      </div>

      <Field label="Měsíční sazba (Kč / měsíc)">
        <input inputMode="numeric" value={monthlyRate} onChange={(e) => setMonthlyRate(e.target.value.replace(/\D/g, ""))} placeholder="např. 1500 (nepovinné)" />
      </Field>
      <div className="card-sub" style={{ marginTop: -6, marginBottom: 12 }}>
        U výpůjčky od {MONTHLY_FROM_DAYS} dní se pak počítá každý započatý měsíc místo denní sazby.
      </div>

      <div className="modal-actions">
        <button
          className="btn btn-primary"
          disabled={!canSave}
          onClick={() => {
            const cleanTiers = tiers
              .map((t) => ({ days: Number(t.days) || 1, rate: Number(t.rate) || 0 }))
              .filter((t) => t.rate > 0);
            onSave({
              name: name.trim(),
              category,
              quantityTotal: Math.max(1, Number(quantityTotal) || 1),
              dailyRate: cleanTiers[0]?.rate || baseRate,
              monthlyRate: Number(monthlyRate) || null,
              priceTiers: cleanTiers.length ? cleanTiers : [{ days: 1, rate: baseRate }],
            });
          }}
        >
          {initial ? "Uložit změny" : "Uložit pomůcku"}
        </button>
      </div>
    </Modal>
  );
}

const NEW_CLIENT = "__new__";

function ReservationModal({ clients, items, onClose, onSave }) {
  const rentable = items.filter((i) => !i.serviceFlag);
  const [clientId, setClientId] = useState(clients[0]?.id || NEW_CLIENT);
  // nového klienta jde založit rovnou tady, bez přepínání do záložky Klienti
  const isNewClient = clientId === NEW_CLIENT || clients.length === 0;
  const [newClient, setNewClient] = useState({ name: "", phone: "", address: "" });
  const phoneDigits = newClient.phone.replace(/\D/g, "");
  const samePhoneClient =
    isNewClient && phoneDigits.length >= 6 ? clients.find((c) => (c.phone || "").replace(/\D/g, "") === phoneDigits) : null;
  // klient pomůcku zatím jen zvažuje / chce ji až později — nic se nezablokuje,
  // uloží se jako "čeká na schválení" a výpůjčkou se stane až po Schválit
  const [pendingOnly, setPendingOnly] = useState(false);
  const [startDate, setStartDate] = useState(todayISO());
  const [endDate, setEndDate] = useState(todayISO());
  // klient často předem neví, kdy pomůcku vrátí — pak se datum "Do" nevyplňuje
  // a cena se do ukončení výpůjčky počítá jen jako odhad k dnešnímu dni
  const [openEnded, setOpenEnded] = useState(false);
  const [deposit, setDeposit] = useState("");

  // "košík" pomůcek pro tuhle výpůjčku — jednomu klientovi na stejný termín
  // jde přidat víc různých pomůcek najednou, appka z nich při uložení udělá
  // samostatné výpůjčky (každá se pak vrací/eviduje zvlášť)
  const [cart, setCart] = useState([]); // [{ itemId, quantity, priceOverride, nonBindingConfirmed }]
  const pickable = rentable.filter((i) => !cart.some((c) => c.itemId === i.id));
  const [pickItemId, setPickItemId] = useState(pickable[0]?.id || "");
  const [pickQuantity, setPickQuantity] = useState("1");

  useEffect(() => {
    if (!pickable.some((i) => i.id === pickItemId)) setPickItemId(pickable[0]?.id || "");
  }, [cart]); // eslint-disable-line react-hooks/exhaustive-deps

  const days = Math.max(1, daysBetween(startDate, openEnded ? todayISO() : endDate) + 1); // inclusive

  const addToCart = () => {
    if (!pickItemId) return;
    setCart((c) => [
      ...c,
      { itemId: pickItemId, quantity: Math.max(1, Number(pickQuantity) || 1), priceOverride: null, nonBindingConfirmed: false },
    ]);
    setPickQuantity("1");
  };
  const removeFromCart = (itemId) => setCart((c) => c.filter((x) => x.itemId !== itemId));
  const updateCartEntry = (itemId, patch) => setCart((c) => c.map((x) => (x.itemId === itemId ? { ...x, ...patch } : x)));

  const cartLines = cart.map((entry) => {
    const item = rentable.find((i) => i.id === entry.itemId);
    const calc = item ? calcRentalPrice(item, startDate, openEnded ? todayISO() : endDate || startDate, entry.quantity) : null;
    const rate = calc ? calc.rate : 0;
    const computedPrice = calc ? calc.price : 0;
    const price = entry.priceOverride !== null ? Number(entry.priceOverride) || 0 : computedPrice;
    const notEnoughNow = item ? entry.quantity > item.availableQty : false;
    const overQuantity = item ? entry.quantity > item.quantityTotal : false;
    return { entry, item, rate, calc, computedPrice, price, notEnoughNow, overQuantity };
  });
  const totalPrice = cartLines.reduce((s, l) => s + l.price, 0);

  const canSave =
    (isNewClient ? newClient.name.trim() : clientId) &&
    cart.length > 0 &&
    startDate &&
    (openEnded || (endDate && endDate >= startDate)) &&
    cartLines.every((l) => l.item && !l.overQuantity && (pendingOnly || !l.notEnoughNow || l.entry.nonBindingConfirmed));

  return (
    <Modal title={pendingOnly ? "Nová nezávazná rezervace" : "Nová výpůjčka"} onClose={onClose}>
      {rentable.length === 0 ? (
        <div className="empty">Zatím nemáte žádné pomůcky.</div>
      ) : (
        <>
          <Field label="Klient *">
            <select value={isNewClient ? NEW_CLIENT : clientId} onChange={(e) => setClientId(e.target.value)}>
              <option value={NEW_CLIENT}>+ Nový klient…</option>
              {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          {isNewClient && (
            <div className="new-client-box">
              <div className="field-row">
                <Field label="Jméno a příjmení *">
                  <input value={newClient.name} onChange={(e) => setNewClient({ ...newClient, name: e.target.value })} placeholder="Jan Novák" />
                </Field>
                <Field label="Telefon">
                  <input inputMode="tel" value={newClient.phone} onChange={(e) => setNewClient({ ...newClient, phone: e.target.value })} placeholder="603 123 456" />
                </Field>
              </div>
              <Field label="Adresa">
                <input value={newClient.address} onChange={(e) => setNewClient({ ...newClient, address: e.target.value })} placeholder="Ulice 12, Vrchlabí" />
              </Field>
              {samePhoneClient && (
                <div className="price-warn" style={{ marginTop: -4 }}>
                  Tohle číslo už má klient <strong>{samePhoneClient.name}</strong>.{" "}
                  <button type="button" className="link-btn" onClick={() => setClientId(samePhoneClient.id)}>
                    Použít jeho
                  </button>
                </div>
              )}
            </div>
          )}
          <label className="checkbox-row">
            <input type="checkbox" checked={pendingOnly} onChange={(e) => setPendingOnly(e.target.checked)} />
            Jen nezávazná rezervace (klient ještě nepotvrdil / chce to až později — pomůcka se nezablokuje)
          </label>
          <div className="field-row">
            <Field label="Od *">
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </Field>
            <Field label="Do *">
              <input
                type="date"
                min={startDate}
                value={endDate}
                disabled={openEnded}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </Field>
          </div>
          <label className="checkbox-row">
            <input type="checkbox" checked={openEnded} onChange={(e) => setOpenEnded(e.target.checked)} />
            Datum vrácení zatím neznámé (klient si o termínu není jistý)
          </label>
          <Field label="Kauce (Kč)">
            <input inputMode="numeric" value={deposit} onChange={(e) => setDeposit(e.target.value.replace(/\D/g, ""))} placeholder="500" />
          </Field>

          <div className="cart-add-row">
            <Field label="Přidat pomůcku">
              <select value={pickItemId} onChange={(e) => setPickItemId(e.target.value)} disabled={pickable.length === 0}>
                {pickable.length === 0 && <option>Vše už v košíku</option>}
                {pickable.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name} {i.availableQty > 0 ? `(volno ${i.availableQty})` : "(momentálně půjčeno)"}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Ks">
              <input inputMode="numeric" value={pickQuantity} onChange={(e) => setPickQuantity(e.target.value.replace(/\D/g, ""))} />
            </Field>
            <button type="button" className="btn btn-ghost" disabled={!pickItemId} onClick={addToCart}>
              <Plus size={16} /> Přidat
            </button>
          </div>

          {cartLines.length === 0 ? (
            <Empty text="Zatím žádná pomůcka v košíku — přidej aspoň jednu." />
          ) : (
            <div className="cart-list">
              {cartLines.map(({ entry, item, rate, calc, computedPrice, price, notEnoughNow, overQuantity }) => (
                <div className="cart-item" key={entry.itemId}>
                  <div className="cart-item-head">
                    <div className="grow">
                      <strong>{item.name}</strong> × {entry.quantity}
                      {calc?.monthly ? (
                        <span className="tier-hint"> · {calc.label}</span>
                      ) : (
                        item.priceTiers &&
                        item.priceTiers.length > 1 && <span className="tier-hint"> · sazba pro {days}+ dní: {czk(rate)}/den</span>
                      )}
                    </div>
                    <button type="button" className="icon-btn danger" onClick={() => removeFromCart(entry.itemId)}>
                      <X size={14} />
                    </button>
                  </div>
                  <div className="field-row">
                    <Field label="Počet kusů">
                      <input
                        inputMode="numeric"
                        value={entry.quantity}
                        onChange={(e) =>
                          updateCartEntry(entry.itemId, { quantity: Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1) })
                        }
                      />
                    </Field>
                    <Field label="Cena k fakturaci (Kč)">
                      <input
                        inputMode="numeric"
                        className="mono"
                        value={entry.priceOverride !== null ? entry.priceOverride : String(computedPrice)}
                        onChange={(e) => updateCartEntry(entry.itemId, { priceOverride: e.target.value.replace(/\D/g, "") })}
                      />
                    </Field>
                  </div>
                  {entry.priceOverride !== null && Number(entry.priceOverride) !== computedPrice && (
                    <button type="button" className="link-btn" onClick={() => updateCartEntry(entry.itemId, { priceOverride: null })}>
                      Použít cenu dle ceníku ({czk(computedPrice)})
                    </button>
                  )}
                  {overQuantity && <div className="price-warn">Appka eviduje jen {item.quantityTotal} ks celkem.</div>}
                  {notEnoughNow && !overQuantity && !pendingOnly && (
                    <>
                      <div className="price-warn">
                        Momentálně k dispozici jen {item.availableQty} ks (celkem appka eviduje {item.quantityTotal} ks) —
                        pomůcka je teď půjčená.
                      </div>
                      <label className="checkbox-row checkbox-row-loose">
                        <input
                          type="checkbox"
                          checked={entry.nonBindingConfirmed}
                          onChange={(e) => updateCartEntry(entry.itemId, { nonBindingConfirmed: e.target.checked })}
                        />
                        Přesto vytvořit jako nezávaznou rezervaci — schválíš ji, až se pomůcka uvolní
                      </label>
                    </>
                  )}
                </div>
              ))}
              {cartLines.length > 1 && !openEnded && (
                <div className="cart-total">Celkem za {cartLines.length} pomůcky: {czk(totalPrice)}</div>
              )}
            </div>
          )}

          <div className="modal-actions">
            <button
              className="btn btn-primary"
              disabled={!canSave}
              onClick={() =>
                onSave(
                  cartLines.map((l) => ({
                    clientId: isNewClient ? undefined : clientId,
                    itemId: l.entry.itemId,
                    quantity: l.entry.quantity,
                    startDate,
                    endDate: openEnded ? null : endDate,
                    deposit: Number(deposit) || 0,
                    price: l.price,
                    nonBinding: l.notEnoughNow,
                    pendingOnly,
                  })),
                  isNewClient
                    ? { name: newClient.name.trim(), phone: newClient.phone.trim(), address: newClient.address.trim() }
                    : null
                )
              }
            >
              {pendingOnly
                ? cartLines.length > 1
                  ? `Vytvořit rezervace (${cartLines.length})`
                  : "Vytvořit rezervaci"
                : cartLines.length > 1
                  ? `Vytvořit výpůjčky (${cartLines.length})`
                  : "Vytvořit výpůjčku"}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

function EditReservationModal({ reservation, item, client, onClose, onSave }) {
  const [startDate, setStartDate] = useState(reservation?.startDate || todayISO());
  const [endDate, setEndDate] = useState(reservation?.endDate || todayISO());
  const [openEnded, setOpenEnded] = useState(!reservation?.endDate);
  const [quantity, setQuantity] = useState(String(reservation?.quantity ?? "1"));
  const [deposit, setDeposit] = useState(String(reservation?.deposit ?? ""));
  const [priceInput, setPriceInput] = useState(String(reservation?.price ?? "0"));
  // u otevřené (flexibilní) výpůjčky appka cenu dál sama přepočítává podle dnešního
  // dne, dokud ji admin ručně nezmění — u pevného termínu se nikdy sama nepřepíše
  const [priceTouched, setPriceTouched] = useState(false);

  const qtyNum = Math.max(1, Number(quantity) || 1);
  const calc = item ? calcRentalPrice(item, startDate, openEnded ? todayISO() : endDate || startDate, qtyNum) : null;
  const computedPrice = calc ? calc.price : reservation?.price || 0;

  useEffect(() => {
    if (openEnded && !priceTouched) {
      setPriceInput(String(computedPrice));
    }
  }, [openEnded, priceTouched, computedPrice]);

  if (!reservation) return null;

  const price = Number(priceInput) || 0;

  const canSave = startDate && (openEnded || (endDate && endDate >= startDate)) && qtyNum > 0;

  return (
    <Modal title="Upravit výpůjčku" onClose={onClose}>
      <div className="card-sub" style={{ marginBottom: 14 }}>
        {client?.name || "—"} · {item?.name || "—"}
      </div>

      <div className="field-row">
        <Field label="Počet kusů">
          <input inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value.replace(/\D/g, ""))} />
        </Field>
        <Field label="Kauce (Kč)">
          <input inputMode="numeric" value={deposit} onChange={(e) => setDeposit(e.target.value.replace(/\D/g, ""))} placeholder="500" />
        </Field>
      </div>
      <div className="field-row">
        <Field label="Od *">
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </Field>
        <Field label="Do *">
          <input
            type="date"
            min={startDate}
            value={endDate}
            disabled={openEnded}
            onChange={(e) => setEndDate(e.target.value)}
          />
        </Field>
      </div>
      <label className="checkbox-row">
        <input type="checkbox" checked={openEnded} onChange={(e) => setOpenEnded(e.target.checked)} />
        Datum vrácení zatím neznámé (klient si o termínu není jistý)
      </label>

      <div className="price-box">
        {openEnded && (
          <div className="price-row tier-applied">
            cena se u otevřené výpůjčky automaticky přepočítává podle dnešního dne — klidně ji ale níže kdykoli přepiš ručně
          </div>
        )}
        {item && (
          <div className="price-row">
            dle ceníku: {calc.label} = {czk(computedPrice)}
          </div>
        )}
        <Field label="Cena k fakturaci (Kč)">
          <input
            inputMode="numeric"
            className="mono"
            value={priceInput}
            onChange={(e) => {
              setPriceTouched(true);
              setPriceInput(e.target.value.replace(/\D/g, ""));
            }}
          />
        </Field>
        {item && Number(priceInput) !== computedPrice && (
          <button
            className="link-btn"
            onClick={() => {
              setPriceTouched(false);
              setPriceInput(String(computedPrice));
            }}
          >
            {openEnded ? `Přepočítat na dnešní den (${czk(computedPrice)})` : `Použít cenu dle ceníku (${czk(computedPrice)})`}
          </button>
        )}
      </div>

      <div className="modal-actions">
        <button
          className="btn btn-primary"
          disabled={!canSave}
          onClick={() =>
            onSave({ quantity: qtyNum, startDate, endDate: openEnded ? null : endDate, deposit: Number(deposit) || 0, price })
          }
        >
          Uložit změny
        </button>
      </div>
    </Modal>
  );
}

// Ukončení flexibilní výpůjčky bez pevného data vrácení — obsluha teď doplní
// skutečné datum vrácení a potvrdí (nebo ručně upraví) finální cenu.
function ReturnReservationModal({ reservation, item, client, alreadyPaid, onClose, onSave }) {
  const [endDate, setEndDate] = useState(todayISO());
  const [priceInput, setPriceInput] = useState("0");
  const [priceTouched, setPriceTouched] = useState(false);

  const calc = item ? calcRentalPrice(item, reservation?.startDate || todayISO(), endDate, reservation?.quantity || 1) : null;
  const computedPrice = calc ? calc.price : reservation?.price || 0;

  // dokud cenu nikdo ručně nezměnil, ať sleduje přepočet podle zvoleného data vrácení
  useEffect(() => {
    if (!priceTouched) setPriceInput(String(computedPrice));
  }, [computedPrice, priceTouched]);

  if (!reservation) return null;

  const price = Number(priceInput) || 0;
  const canSave = endDate && endDate >= reservation.startDate;

  return (
    <Modal title="Ukončit výpůjčku" onClose={onClose}>
      <div className="card-sub" style={{ marginBottom: 14 }}>
        {client?.name || "—"} · {item?.name || "—"} · od {fmtDate(reservation.startDate)}
      </div>

      <Field label="Skutečné datum vrácení *">
        <input type="date" min={reservation.startDate} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
      </Field>

      <div className="price-box">
        {item && (
          <div className="price-row">
            dle ceníku: {calc.label} = {czk(computedPrice)}
          </div>
        )}
        <Field label="Cena k fakturaci (Kč)">
          <input
            inputMode="numeric"
            className="mono"
            value={priceInput}
            onChange={(e) => {
              setPriceTouched(true);
              setPriceInput(e.target.value.replace(/\D/g, ""));
            }}
          />
        </Field>
        {item && price !== computedPrice && (
          <button
            className="link-btn"
            onClick={() => {
              setPriceTouched(false);
              setPriceInput(String(computedPrice));
            }}
          >
            Použít cenu dle ceníku ({czk(computedPrice)})
          </button>
        )}
        {alreadyPaid > 0 && (
          <div className="price-row paid-subtext">
            již zaplaceno {czk(alreadyPaid)} — {price - alreadyPaid > 0 ? `zbývá doplatit ${czk(price - alreadyPaid)}` : "doplaceno, nic nezbývá"}
          </div>
        )}
      </div>

      <div className="modal-actions">
        <button className="btn btn-primary" disabled={!canSave} onClick={() => onSave({ endDate, price })}>
          Ukončit a vrátit
        </button>
      </div>
    </Modal>
  );
}

function SaleModal({ clients, item: fixedItem, items = [], reservation, clientById, onClose, onSave }) {
  const fromRental = !!reservation;
  // bez předvybrané pomůcky: buď kus z půjčovny, nebo ručně zapsané jiné zboží ("")
  const [pickId, setPickId] = useState("");
  const [manualName, setManualName] = useState("");
  const item = fixedItem || items.find((i) => i.id === pickId) || null;
  const manual = !item;
  const [clientId, setClientId] = useState(reservation?.clientId || clients[0]?.id || "");
  const [quantity, setQuantity] = useState(String(reservation?.quantity || 1));
  const [price, setPrice] = useState("");
  const [date, setDate] = useState(todayISO());
  const [note, setNote] = useState("");
  const [paidNow, setPaidNow] = useState(true);
  const [method, setMethod] = useState("Hotově");
  // objednávka = klient si to vyzvedne/koupí později (např. volal, že chce postel na pondělí)
  const [ordered, setOrdered] = useState(false);
  const [newClientName, setNewClientName] = useState("");
  const [newClientPhone, setNewClientPhone] = useState("");
  const isNewClient = clientId === NEW_CLIENT || clients.length === 0;

  const setMode = (o) => {
    setOrdered(o);
    setPaidNow(!o);
  };

  // výpůjčka bez pevného data vrácení: nájem se uzavře ke dni prodeje
  const openEnded = fromRental && !reservation.endDate;
  const rentalDays = openEnded ? Math.max(1, daysBetween(reservation.startDate, date) + 1) : 0;
  const rentalComputed =
    openEnded && item ? calcRentalPrice(item, reservation.startDate, date, reservation.quantity || 1).price : 0;
  const [rentalPrice, setRentalPrice] = useState(null);
  const rentalFinal = rentalPrice !== null ? Number(rentalPrice) || 0 : rentalComputed;

  const qty = Math.max(1, Number(quantity) || 1);
  // u prodeje z výpůjčky se půjčený kus nejdřív "vrátí", takže je k dispozici i on
  const maxQty = manual ? Infinity : item.availableQty + (fromRental ? reservation.quantity || 1 : 0);
  const canSave =
    (isNewClient ? newClientName.trim() : clientId) &&
    price !== "" &&
    (ordered || qty <= maxQty) &&
    (!manual || manualName.trim()) &&
    (!fromRental || date >= reservation.startDate);

  return (
    <Modal
      title={ordered ? "Nová objednávka" : fixedItem ? `Prodat: ${fixedItem.name}` : "Nový prodej"}
      onClose={onClose}
    >
      {!fromRental && (
        <div className="segment order-toggle">
          <button type="button" className={!ordered ? "active" : ""} onClick={() => setMode(false)}>
            Prodat hned
          </button>
          <button type="button" className={ordered ? "active" : ""} onClick={() => setMode(true)}>
            Objednávka na později
          </button>
        </div>
      )}
      {fixedItem && ordered && <div className="card-sub" style={{ marginBottom: 12 }}>{fixedItem.name}</div>}
      {!fixedItem && (
        <>
          <Field label="Co klient kupuje *">
            <select value={pickId} onChange={(e) => setPickId(e.target.value)}>
              <option value="">Jiné zboží (napsat ručně)</option>
              {items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} — z půjčovny (volno {i.availableQty})
                </option>
              ))}
            </select>
          </Field>
          {manual && (
            <Field label="Název zboží *">
              <input value={manualName} onChange={(e) => setManualName(e.target.value)} placeholder="např. návleky na berle" autoFocus />
            </Field>
          )}
        </>
      )}
      {fromRental ? (
        <div className="price-box">
          <div className="price-row">
            Klient si nechá půjčenou pomůcku: <strong>{clientById(reservation.clientId)?.name || "—"}</strong>
          </div>
          <div className="price-row">
            Výpůjčka od {fmtDate(reservation.startDate)} se tím ukončí ke dni prodeje.
            {!openEnded && ` Nájem zůstává ${czk(reservation.price)}.`}
          </div>
          {openEnded && (
            <Field label={`Nájem za ${rentalDays} ${rentalDays === 1 ? "den" : rentalDays < 5 ? "dny" : "dní"} (Kč)`}>
              <input
                inputMode="numeric"
                className="mono"
                value={rentalPrice !== null ? rentalPrice : String(rentalComputed)}
                onChange={(e) => setRentalPrice(e.target.value.replace(/\D/g, ""))}
              />
            </Field>
          )}
        </div>
      ) : (
        <>
        <Field label="Klient *">
          <select value={isNewClient ? NEW_CLIENT : clientId} onChange={(e) => setClientId(e.target.value)}>
            <option value={NEW_CLIENT}>+ Nový klient…</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        {isNewClient && (
          <div className="field-row">
            <Field label="Jméno *">
              <input value={newClientName} onChange={(e) => setNewClientName(e.target.value)} placeholder="Jan Novák" />
            </Field>
            <Field label="Telefon">
              <input inputMode="tel" value={newClientPhone} onChange={(e) => setNewClientPhone(e.target.value)} placeholder="603 123 456" />
            </Field>
          </div>
        )}
        </>
      )}

      <div className="field-row">
        <Field label="Počet kusů">
          <input inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value.replace(/\D/g, ""))} />
        </Field>
        <Field label="Prodejní cena celkem (Kč) *">
          <input inputMode="numeric" className="mono" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ""))} placeholder="např. 1500" />
        </Field>
      </div>
      {qty > maxQty && (
        <div className="price-warn" style={{ marginTop: -6, marginBottom: 10 }}>
          {ordered
            ? `Teď je volných jen ${maxQty} ks — objednat jde, ale potvrdit prodej půjde, až bude kus volný.`
            : `K prodeji je teď volných jen ${maxQty} ks.`}
        </div>
      )}
      <Field label={ordered ? "Kdy si to klient vyzvedne / koupí" : "Datum prodeje"}>
        <input
          type="date"
          value={date}
          min={fromRental ? reservation.startDate : ordered ? todayISO() : undefined}
          onChange={(e) => setDate(e.target.value)}
        />
      </Field>
      <Field label="Poznámka">
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="např. faktura č. 12" />
      </Field>
      <label className="checkbox-row">
        <input type="checkbox" checked={paidNow} onChange={(e) => setPaidNow(e.target.checked)} />
        {ordered ? "Zaplaceno předem (zapíše se platba)" : "Zaplaceno hned (zapíše se i platba)"}
      </label>
      {paidNow && (
        <Field label="Způsob platby">
          <select value={method} onChange={(e) => setMethod(e.target.value)}>
            <option>Hotově</option>
            <option>Kartou</option>
            <option>Převodem</option>
          </select>
        </Field>
      )}
      <div className="card-sub" style={{ marginBottom: 12 }}>
        {manual
          ? ordered
            ? "Zboží mimo půjčovnu — až ho klient převezme, potvrdíš prodej."
            : "Zboží mimo půjčovnu — sklad pomůcek se nemění."
          : ordered
            ? "Kus bude do potvrzení prodeje zablokovaný (nepůjde půjčit), ze skladu ubude až po potvrzení."
            : `Prodaný kus ubude ze skladu půjčovny (${item.quantityTotal} → ${Math.max(0, item.quantityTotal - qty)} ks).`}
      </div>

      <div className="modal-actions">
        <button
          className="btn btn-primary"
          disabled={!canSave}
          onClick={() =>
            onSave({
              clientId: isNewClient ? undefined : clientId,
              newClient: isNewClient ? { name: newClientName.trim(), phone: newClientPhone.trim() } : undefined,
              ordered,
              itemId: item ? item.id : undefined,
              itemName: manual ? manualName.trim() : undefined,
              quantity: qty,
              price: Number(price) || 0,
              date,
              note,
              paidNow,
              method,
              reservationId: reservation?.id,
              rentalPrice: openEnded ? rentalFinal : undefined,
            })
          }
        >
          <ShoppingBag size={16} /> {ordered ? "Zapsat objednávku" : "Zapsat prodej"}
        </button>
      </div>
    </Modal>
  );
}

function SaleEditModal({ sale, clients, item, onClose, onSave }) {
  const [clientId, setClientId] = useState(sale?.clientId || "");
  const [itemName, setItemName] = useState(sale?.itemName || "");
  const [quantity, setQuantity] = useState(String(sale?.quantity || 1));
  const [price, setPrice] = useState(String(sale?.price ?? ""));
  const [date, setDate] = useState(sale?.date || todayISO());
  const [note, setNote] = useState(sale?.note || "");
  if (!sale) return null;

  const isOrder = sale.status === "ordered";
  const manual = !sale.itemId;
  const qty = Math.max(1, Number(quantity) || 1);
  const diff = qty - sale.quantity;
  // u skutečně prodané pomůcky se navýšení bere z volných kusů
  const tooMany = !isOrder && sale.status === "completed" && item && diff > item.availableQty;
  const canSave = clientId && price !== "" && (!manual || itemName.trim()) && !tooMany;

  return (
    <Modal title={isOrder ? "Upravit objednávku" : "Upravit prodej"} onClose={onClose}>
      {manual ? (
        <Field label="Název zboží *">
          <input value={itemName} onChange={(e) => setItemName(e.target.value)} />
        </Field>
      ) : (
        <div className="card-sub" style={{ marginBottom: 12 }}>
          {sale.itemName} — z půjčovny (pomůcku tu změnit nejde, případně prodej smaž a zapiš znovu)
        </div>
      )}
      <Field label="Klient *">
        <select value={clientId} onChange={(e) => setClientId(e.target.value)}>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </Field>
      <div className="field-row">
        <Field label="Počet kusů">
          <input inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value.replace(/\D/g, ""))} />
        </Field>
        <Field label="Cena celkem (Kč) *">
          <input inputMode="numeric" className="mono" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ""))} />
        </Field>
      </div>
      {tooMany && (
        <div className="price-warn" style={{ marginTop: -6, marginBottom: 10 }}>
          Navýšit jde nejvýš o {item.availableQty} ks — víc volných kusů není.
        </div>
      )}
      {!isOrder && sale.status === "completed" && item && diff !== 0 && !tooMany && (
        <div className="card-sub" style={{ marginTop: -6, marginBottom: 10 }}>
          Sklad pomůcky se upraví: {item.quantityTotal} → {item.quantityTotal - diff} ks.
        </div>
      )}
      <Field label={isOrder ? "Kdy si to klient vyzvedne / koupí" : "Datum prodeje"}>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <Field label="Poznámka">
        <input value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <div className="modal-actions">
        <button
          className="btn btn-primary"
          disabled={!canSave}
          onClick={() =>
            onSave({
              clientId,
              itemName: manual ? itemName.trim() : undefined,
              quantity: qty,
              price: Number(price) || 0,
              date,
              note,
            })
          }
        >
          Uložit změny
        </button>
      </div>
    </Modal>
  );
}

function PaymentModal({ clients, reservation, initial, clientById, onClose, onSave }) {
  const isEdit = !!initial;
  const remaining = reservation ? Math.max(0, reservation.price - reservation.alreadyPaid) : 0;
  const [clientId, setClientId] = useState(initial?.clientId || reservation?.clientId || clients[0]?.id || "");
  const [date, setDate] = useState(initial?.date || todayISO());
  const [amount, setAmount] = useState(
    initial
      ? String(initial.amount)
      : reservation
        ? String(reservation.suggestedAmount || remaining || reservation.price || "")
        : ""
  );
  const [method, setMethod] = useState(initial?.method || "Hotově");
  const [variableSymbol, setVariableSymbol] = useState(initial?.variableSymbol || "");
  const [note, setNote] = useState(
    initial?.note || (reservation?.kind === "sale" ? `Prodej: ${reservation.item?.name || ""}` : "")
  );
  return (
    <Modal title={isEdit ? "Upravit platbu" : "Nová platba"} onClose={onClose}>
      {clients.length === 0 ? (
        <div className="empty">Nejprve přidejte klienta.</div>
      ) : (
        <>
          {isEdit ? (
            <div className="card-sub" style={{ marginBottom: 14 }}>
              Klient: {clientById?.(clientId)?.name || "—"}
            </div>
          ) : reservation ? (
            <div className="price-box">
              <div className="price-row">
                Platba {reservation.kind === "sale" ? "za prodej" : "k výpůjčce"}: <strong>{reservation.item?.name || "—"}</strong> — {reservation.client?.name}
              </div>
              <div className="price-row">
                Cena {czk(reservation.price)}
                {reservation.alreadyPaid > 0 && ` · dosud zaplaceno ${czk(reservation.alreadyPaid)} · zbývá ${czk(remaining)}`}
              </div>
            </div>
          ) : (
            <Field label="Klient *">
              <select value={clientId} onChange={(e) => setClientId(e.target.value)}>
                {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
          )}
          <Field label="Datum platby">
            <input type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <div className="field-row">
            <Field label="Částka (Kč) *">
              <input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} placeholder="300" />
            </Field>
            <Field label="Způsob platby">
              <select value={method} onChange={(e) => setMethod(e.target.value)}>
                <option>Hotově</option>
                <option>Kartou</option>
                <option>Převodem</option>
              </select>
            </Field>
          </div>
          {(isEdit || !reservation) && (
            <Field label="Variabilní symbol">
              <input inputMode="numeric" value={variableSymbol} onChange={(e) => setVariableSymbol(e.target.value.replace(/\D/g, ""))} placeholder="např. telefon nebo číslo výpůjčky" />
            </Field>
          )}
          <Field label="Poznámka">
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Kauce za vozík" />
          </Field>
          <div className="modal-actions">
            <button
              className="btn btn-primary"
              disabled={!clientId || !amount}
              onClick={() =>
                onSave({
                  clientId,
                  reservationId: reservation && reservation.kind !== "sale" ? reservation.id : undefined,
                  saleId: reservation?.kind === "sale" ? reservation.id : undefined,
                  date,
                  amount: Number(amount),
                  method,
                  variableSymbol,
                  note,
                })
              }
            >
              {isEdit ? "Uložit změny" : "Uložit platbu"}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

export function Style() {
  return (
    <style>{`
      * { box-sizing: border-box; }
      .app, .loading-screen {
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
        color: #20281F;
        background: #F7F2E4;
        min-height: 100vh;
        color-scheme: light;
      }
      .mono { font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; }
      .serif { font-family: Georgia, 'Times New Roman', serif; }

      .loading-screen { display:flex; align-items:center; justify-content:center; }
      .spinner { width:28px; height:28px; border-radius:50%; border:3px solid #E3DCC5; border-top-color:#2F5D3F; animation: spin 0.8s linear infinite; }
      @keyframes spin { to { transform: rotate(360deg); } }

      .app { display: flex; }

      .sidebar {
        width: 220px;
        flex-shrink: 0;
        background: #2F5D3F;
        color: #F3EFDC;
        display: flex;
        flex-direction: column;
        padding: 20px 14px;
        min-height: 100vh;
      }
      .brand { display:flex; align-items:center; gap:10px; padding: 4px 8px 22px; }
      .brand-mark {
        width:40px; height:40px; border-radius:9px; background:#fff; padding:3px;
        object-fit:contain; flex-shrink:0;
      }
      .brand-title { font-family: Georgia, 'Times New Roman', serif; font-weight:600; font-size:15px; line-height:1.2; }
      .brand-sub { font-size:11px; color:#C7D9C0; letter-spacing:.02em; }

      .nav { display:flex; flex-direction:column; gap:2px; flex:1; }
      .mobile-logout-btn { display:none; }
      .nav-btn {
        display:flex; align-items:center; gap:10px; padding:9px 10px; border-radius:8px;
        background:transparent; border:none; color:#D7E5CE; font-size:13.5px; cursor:pointer; text-align:left;
      }
      .nav-btn:hover { background: rgba(255,255,255,0.06); color:#fff; }
      .nav-btn.active { background:#24492D; color:#fff; }
      .nav-badge {
        margin-left:auto; background:#E0A343; color:#2F5D3F; font-size:10px; font-weight:700;
        line-height:1; padding:3px 6px; border-radius:10px;
      }
      .sidebar-foot { font-size:10.5px; color:#8FAA8A; padding: 10px 8px 0; border-top: 1px solid rgba(255,255,255,0.08); margin-top: 12px; }
      .logout-link { background:none; border:none; color:#C7D9C0; font-size:10.5px; text-decoration:underline; cursor:pointer; padding:2px 0 0; }
      .logout-link:hover { color:#fff; }

      .main { flex:1; min-width:0; }
      .topbar {
        display:flex; align-items:center; justify-content:space-between; gap:16px;
        padding: 20px 28px; border-bottom: 1px solid #E8E0C8; flex-wrap: wrap;
      }
      .topbar h1 { font-family: Georgia, 'Times New Roman', serif; font-weight:600; font-size:22px; margin:0; }
      .topbar-actions { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }

      .public-contact { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
      .public-contact-link {
        display:flex; align-items:center; gap:7px; font-size:13.5px; font-weight:600;
        color:#2F5D3F; background:#EAF4EE; border:1px solid #CDE7D8; border-radius:20px;
        padding:8px 14px; text-decoration:none;
      }
      .public-contact-link:hover { background:#DCEEE3; }

      .search { display:flex; align-items:center; gap:6px; background:#fff; border:1px solid #DDD3B8; border-radius:8px; padding:7px 10px; color:#6B6555; }
      .search input { border:none; outline:none; font-size:13px; background:transparent; width: 140px; }

      .btn { display:inline-flex; align-items:center; gap:6px; border:none; border-radius:8px; padding:9px 14px; font-size:13.5px; font-weight:500; cursor:pointer; white-space:nowrap; }
      .btn-primary { background:#2F5D3F; color:#fff; }
      .btn-primary:disabled { opacity:.4; cursor:not-allowed; }
      .btn-ghost { background:#fff; color:#2F5D3F; border:1px solid #DDD3B8; }

      .content { padding: 24px 28px 60px; }

      .stat-grid { display:grid; grid-template-columns: repeat(auto-fit, minmax(150px,1fr)); gap:14px; margin-bottom: 30px; }
      .stat-card { background:#fff; border:1px solid #E8E0C8; border-radius:12px; padding:16px 18px; }
      .stat-num { font-family: Georgia, 'Times New Roman', serif; font-size:26px; font-weight:600; }
      .stat-label { font-size:12px; color:#6B6555; margin-top:2px; }
      .accent-danger .stat-num { color:#B5482F; }
      .accent-primary { background:#2F5D3F; }
      .accent-primary .stat-num, .accent-primary .stat-label { color:#F3EFDC; }

      .section-title { font-family: Georgia, 'Times New Roman', serif; font-size:15px; font-weight:600; margin: 8px 0 12px; }

      .grid-cards { display:grid; grid-template-columns: repeat(auto-fill, minmax(240px,1fr)); gap:14px; }
      .card { background:#fff; border:1px solid #E8E0C8; border-radius:12px; padding:16px; position:relative; }
      .card-row { display:flex; align-items:flex-start; gap:10px; }
      .grow { flex:1; min-width:0; }
      .card-title { font-weight:600; font-size:14.5px; }
      .card-sub { font-size:12px; color:#6B6555; margin-top:1px; }
      .card-line { font-size:12.5px; color:#2E3A2C; margin-top:10px; }
      .card-note { font-size:12px; color:#6B6555; margin-top:8px; background:#F7F2E4; padding:6px 8px; border-radius:6px; }
      .card-note.warn { background:#FAECE7; color:#B5482F; }
      .card-foot { font-size:11.5px; color:#8C8470; margin-top:10px; border-top:1px dashed #E8E0C8; padding-top:8px; }
      .card-foot-actions { display:flex; align-items:center; justify-content:space-between; margin-top:10px; border-top:1px dashed #E8E0C8; padding-top:8px; }

      .avatar { width:32px; height:32px; border-radius:50%; background:#EAF1F6; color:#3B6E8F; display:flex; align-items:center; justify-content:center; font-size:12px; font-weight:600; flex-shrink:0; }

      .stamp {
        display:inline-block; font-family:'IBM Plex Mono', monospace; font-size:10.5px; font-weight:500;
        padding:3px 8px; border-radius:5px; border:1.5px dashed currentColor; letter-spacing:.02em;
        transform: rotate(-1.5deg); white-space:nowrap;
      }

      .link-btn { display:inline-flex; align-items:center; gap:4px; background:none; border:none; color:#2F5D3F; font-size:12.5px; font-weight:500; cursor:pointer; text-decoration:underline; padding:0; }
      .link-btn:disabled { color:#B4BEBB; cursor:not-allowed; text-decoration:none; }
      .link-btn-danger { color:#B5482F; }
      .link-btn.link-btn-ok {
        color:#2E6E47; font-weight:700; text-decoration:none; background:#EAF4EE;
        border:1.5px solid #3F8D5E; border-radius:8px; padding:4px 10px;
      }
      .link-btn.link-btn-ok:hover { background:#D6EBDD; }
      .row-actions { display:flex; align-items:center; gap:10px; white-space:nowrap; }
      .card-click { cursor:pointer; border-radius:8px; }
      .card-click:hover .card-title { text-decoration:underline; text-decoration-color:#C9BE9C; }
      .dash-actions { justify-content:flex-start; flex-wrap:wrap; gap:16px; }
      .row-actions.sale-actions { flex-wrap:wrap; row-gap:6px; max-width:200px; }
      .table-subtext { font-size:11px; color:#8C8470; margin-top:2px; }
      .tel-link { color:inherit; text-decoration:underline; text-decoration-color:#C9BE9C; }

      .segment { display:inline-flex; background:#F1ECD8; border:1px solid #E8E0C8; border-radius:10px; padding:3px; margin-bottom:12px; }
      .segment button {
        display:inline-flex; align-items:center; gap:6px; border:none; background:none; padding:7px 14px; border-radius:8px;
        font-size:13px; font-family:inherit; color:#6B6555; cursor:pointer;
      }
      .segment button.active { background:#fff; color:#2F5D3F; font-weight:600; box-shadow:0 1px 2px rgba(32,40,31,0.12); }
      .segment-badge { font-size:10.5px; background:#F6F0E4; color:#8A6D3B; border:1px solid #EADFC4; border-radius:20px; padding:1px 7px; }
      .stock-pill.stock-ordered { background:#F6F0E4; color:#8A6D3B; border-color:#EADFC4; }
      .order-tag { color:#8A6D3B; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
      .order-tag.order-late { color:#B5482F; font-weight:600; }
      .row-muted td { opacity:0.55; }
      .order-toggle { display:flex; margin-bottom:14px; }
      .order-toggle button { flex:1; justify-content:center; }
      .new-client-box { background:#F7F2E4; border:1px solid #E8E0C8; border-radius:10px; padding:10px 12px 2px; margin:-4px 0 14px; }
      .segment-hint { font-size:12px; color:#8C8470; margin:-4px 0 12px; }
      .paid-subtext { color:#3F8D5E; font-weight:600; }
      .payment-due-subtext { color:#8A6D3B; font-weight:600; }

      .icon-btn { background:none; border:none; color:#8C8470; cursor:pointer; padding:4px; border-radius:6px; display:flex; }
      .icon-btn:hover { background:#F1ECD8; }
      .icon-btn.danger:hover { background:#FAECE7; color:#B5482F; }

      .empty { color:#8C8470; font-size:13.5px; padding: 30px 0; text-align:center; border: 1px dashed #DDD3B8; border-radius: 10px; }

      .table-wrap { background:#fff; border:1px solid #E8E0C8; border-radius:12px; overflow-x:auto; -webkit-overflow-scrolling:touch; }
      .table { width:100%; border-collapse:collapse; font-size:13px; }
      .table th { text-align:left; font-size:11px; text-transform:uppercase; letter-spacing:.04em; color:#8C8470; padding:10px 14px; border-bottom:1px solid #E8E0C8; white-space:nowrap; }
      .table td { padding:11px 14px; border-bottom:1px solid #F1ECD8; white-space:nowrap; }
      .table tr:last-child td { border-bottom:none; }

      .quick-links { display:flex; flex-wrap:wrap; gap:10px; margin-top: 26px; }

      .modal-backdrop { position:fixed; inset:0; background:rgba(20,30,28,0.45); display:flex; align-items:center; justify-content:center; z-index:50; padding: 16px; }
      .modal { background:#fff; color:#20281F; border-radius:14px; width: 100%; max-width: 380px; max-height: 88vh; overflow-y:auto; color-scheme: light; }
      .modal-wide { max-width: 520px; }
      .modal-head { display:flex; align-items:center; justify-content:space-between; padding: 16px 18px; border-bottom:1px solid #E8E0C8; }
      .modal-head h3 { font-family: Georgia, 'Times New Roman', serif; font-size:16px; margin:0; font-weight:600; }
      .modal-body { padding: 16px 18px 20px; }
      .modal-actions { margin-top: 6px; }
      .modal-actions .btn { width:100%; justify-content:center; }

      .field { display:block; margin-bottom: 12px; }
      .field-label { display:block; font-size:12px; color:#6B6555; margin-bottom:5px; }
      .field-row { display:flex; gap:10px; }
      .field-row .field { flex:1; }
      .field input, .field select, .field textarea {
        width:100%; border:1px solid #DDD3B8; border-radius:8px; padding:9px 10px; font-size:13.5px; font-family:inherit; outline:none;
        background:#fff; color:#20281F; color-scheme: light;
      }
      .field input:focus, .field select:focus, .field textarea:focus { border-color:#2F5D3F; }
      .field input::placeholder, .field textarea::placeholder { color:#9AA6A3; opacity:1; }

      .photo-row { display:flex; gap:6px; flex-wrap:wrap; margin-top:10px; }
      .photo-thumb { position:relative; width:56px; height:56px; border-radius:8px; overflow:hidden; border:1px solid #E8E0C8; flex-shrink:0; }
      .photo-thumb { background:#F7F2E4; }
      .photo-thumb img { width:100%; height:100%; object-fit:contain; padding:3px; display:block; }
      .photo-thumb-remove {
        position:absolute; top:2px; right:2px; width:16px; height:16px; border-radius:50%;
        background:rgba(32,40,31,0.75); color:#fff; border:none; display:flex; align-items:center; justify-content:center; cursor:pointer; padding:0;
      }
      .photo-add {
        width:56px; height:56px; border-radius:8px; border:1px dashed #C9BE9C; flex-shrink:0;
        display:flex; align-items:center; justify-content:center; color:#8C8470; cursor:pointer; background:#F7F2E4;
      }
      .photo-add:hover { background:#F1ECD8; }

      .stock-row { display:flex; gap:6px; flex-wrap:wrap; margin-top:10px; }
      .stock-pill { font-family:'IBM Plex Mono', monospace; font-size:10.5px; background:#F7F2E4; color:#2E3A2C; padding:3px 8px; border-radius:20px; border:1px solid #E8E0C8; }
      .stock-pill.stock-empty { background:#FAECE7; color:#B5482F; border-color:#F0CFC4; }
      .mini-list { display:flex; flex-direction:column; gap:5px; margin-top:8px; }

      .price-box { background:#F7F2E4; border:1px solid #E8E0C8; border-radius:10px; padding:12px 14px; margin: 4px 0 14px; }
      .price-box .field { margin-top: 8px; margin-bottom: 6px; }
      .price-row { font-size:12px; color:#6B6555; }
      .price-total { font-family: Georgia, 'Times New Roman', serif; font-size:18px; font-weight:600; margin-top:4px; }
      .price-warn { font-size:12px; color:#B5482F; margin-top:6px; }
      .tier-applied { color:#2F5D3F; font-weight:600; margin-top:2px; }
      .tier-hint { color:#8C8470; font-weight:400; }
      .checkbox-row {
        display:flex; align-items:center; gap:8px; font-size:12.5px; color:#6B6555;
        margin: -4px 0 14px;
      }
      .checkbox-row input { margin:0; }
      .checkbox-row.checkbox-row-loose { margin-top: 12px; }

      .cart-add-row { display:flex; gap:8px; align-items:flex-end; margin-bottom:12px; }
      .cart-add-row .field { flex:1; margin-bottom:0; }
      .cart-add-row .field:first-child { flex:2; }
      .cart-add-row .btn { flex-shrink:0; }
      .cart-list { display:flex; flex-direction:column; gap:10px; margin-bottom:14px; }
      .cart-item { background:#F7F2E4; border:1px solid #E8E0C8; border-radius:10px; padding:10px 12px; }
      .cart-item .field { margin-bottom:0; }
      .cart-item-head { display:flex; align-items:flex-start; gap:8px; margin-bottom:8px; font-size:13.5px; }
      .cart-total { text-align:right; font-family: Georgia, 'Times New Roman', serif; font-size:16px; font-weight:600; padding:6px 2px 2px; }

      .tiers-box { background:#F7F2E4; border:1px solid #E8E0C8; border-radius:10px; padding:10px 12px; margin-bottom:14px; }

      .services-box { background:#F7F2E4; border:1px solid #E8E0C8; border-radius:10px; padding:12px 14px; margin-bottom:18px; }
      .services-box-title { font-size:12px; text-transform:uppercase; letter-spacing:.05em; color:#8C8470; font-weight:600; margin-bottom:8px; }
      .services-box-row { display:flex; justify-content:space-between; gap:12px; font-size:13px; padding:4px 0; }
      .tier-row { display:flex; align-items:center; gap:8px; margin-bottom:8px; }
      .tier-from { font-size:12.5px; color:#6B6555; display:flex; align-items:center; gap:5px; flex-shrink:0; }
      .tier-days { width:44px; border:1px solid #DDD3B8; border-radius:6px; padding:4px 6px; font-size:12.5px; text-align:center; background:#fff; color:#20281F; }
      .tier-rate { flex:1; border:1px solid #DDD3B8; border-radius:6px; padding:6px 8px; font-size:13px; background:#fff; color:#20281F; }

      .pay-pill { display:inline-block; white-space:nowrap; cursor:default; }
      .pay-select {
        font-size:11.5px; border-radius:20px; padding:3px 8px; border:1px solid; font-family:inherit; cursor:pointer;
      }
      .pay-nezaplaceno { background:#FAECE7; color:#B5482F; border-color:#F0CFC4; }
      .pay-zaloha { background:#F6F0E4; color:#8A6D3B; border-color:#EADFC4; }
      .pay-zaplaceno { background:#EAF4EE; color:#3F8D5E; border-color:#CDE7D8; }

      .nav-divider { height:1px; background:rgba(255,255,255,0.1); margin: 10px 6px; }

      .public-header {
        display:flex; align-items:center; gap:14px;
        background:#2F5D3F; color:#F3EFDC;
        padding: 22px 28px;
      }
      .public-header .brand-mark { width:52px; height:52px; border-radius:11px; padding:4px; }
      .public-header-title { font-family: Georgia, 'Times New Roman', serif; font-weight:600; font-size:20px; line-height:1.25; color:#fff; }
      .public-header-sub { font-size:12.5px; color:#C7D9C0; margin-top:2px; }

      .public-page { max-width: 900px; }
      .public-note {
        display:flex; align-items:center; gap:8px; font-size:12px; color:#8A6D3B;
        background:#F6F0E4; border:1px solid #EADFC4; border-radius:8px; padding:8px 12px; margin-bottom:20px;
      }
      .public-hero { margin-bottom: 24px; }
      .public-hero h2 { font-family: Georgia, 'Times New Roman', serif; font-size:22px; margin:0 0 4px; }
      .public-hero p { font-size:13px; color:#6B6555; margin:0; }
      .public-section { margin-bottom: 26px; }
      .public-cat-title { font-size:12px; text-transform:uppercase; letter-spacing:.05em; color:#8C8470; margin-bottom:10px; font-weight:600; }
      .public-card { display:flex; flex-direction:column; gap:8px; }
      .public-card-photos { display:flex; gap:6px; height:170px; padding:12px; background:#F7F2E4; border-radius:8px; margin-bottom:2px; }
      .public-card-photos img { flex:1 1 0; min-width:0; height:100%; object-fit:contain; object-position:center; }
      .public-ok { background:#EAF4EE; color:#3F8D5E; border-color:#CDE7D8; align-self:flex-start; }
      .public-reserve-btn { margin-top:2px; }
      .reservation-success { text-align:center; padding: 10px 4px 4px; }
      .reservation-success svg { margin-bottom: 10px; }
      .reservation-success p { color:#6B6555; font-size:13.5px; margin: 6px 0 18px; }

      .avail-cal { background:#F7F2E4; border:1px solid #E8E0C8; border-radius:10px; padding:12px 14px; margin: 4px 0 14px; }
      .avail-cal-hint { font-size:11.5px; color:#8C8470; margin-bottom:8px; }
      .avail-cal-head { display:flex; align-items:center; justify-content:space-between; margin-bottom:10px; }
      .avail-cal-head-title { font-size:13.5px; font-weight:600; color:#20281F; text-transform:capitalize; }
      .avail-cal-nav { background:none; border:1px solid #DDD3B8; border-radius:6px; width:26px; height:26px; display:flex; align-items:center; justify-content:center; cursor:pointer; color:#6B6555; }
      .avail-cal-nav:disabled { opacity:0.35; cursor:default; }
      .avail-cal-grid { display:grid; grid-template-columns: repeat(7, 1fr); gap:3px; }
      .avail-cal-dow { font-size:10.5px; color:#8C8470; text-align:center; padding-bottom:4px; }
      .avail-day {
        aspect-ratio: 1; border:1px solid #E3DCC5; border-radius:6px; font-size:12px; font-family:inherit;
        display:flex; align-items:center; justify-content:center; cursor:pointer; background:#fff; color:#2F5D3F;
      }
      .avail-day-blank { visibility:hidden; cursor:default; border-color:transparent; }
      .avail-day-past { background:transparent; color:#C9C1AA; border-color:transparent; cursor:default; }
      .avail-day-booked { background:#DE7A5C; color:#fff; border-color:#DE7A5C; cursor:default; }
      .avail-day-open { background:repeating-linear-gradient(45deg, #F3D9A0, #F3D9A0 4px, #ECC97C 4px, #ECC97C 8px); color:#5C4A1F; border-color:#E0B968; cursor:default; font-weight:600; }
      .avail-day-inrange { background:#B9DDC4; border-color:#B9DDC4; font-weight:600; }
      .avail-day-selected { background:#2F5D3F; border-color:#2F5D3F; color:#fff; font-weight:700; }
      .avail-legend { display:flex; flex-wrap:wrap; gap:12px; margin-top:10px; }
      .avail-legend-item { display:flex; align-items:center; gap:5px; font-size:11px; color:#6B6555; }
      .avail-legend-dot { width:10px; height:10px; border-radius:3px; flex-shrink:0; }

      .login-card {
        background:#fff; border:1px solid #E8E0C8; border-radius:14px; padding:28px 26px;
        width:100%; max-width:340px; color-scheme:light;
      }
      .login-brand { display:flex; align-items:center; gap:10px; margin-bottom:22px; }
      .login-brand .brand-mark { width:52px; height:52px; border-radius:11px; padding:4px; }
      .login-error {
        font-size:12.5px; color:#B5482F; background:#FAECE7; border:1px solid #F0CFC4;
        border-radius:8px; padding:8px 10px; margin-bottom:12px;
      }

      .toast {
        position:fixed; bottom: 22px; left:50%; transform:translateX(-50%);
        background:#2F5D3F; color:#fff; padding:10px 18px; border-radius:8px; font-size:13px; z-index:60;
      }

      @media (max-width: 720px) {
        .app { flex-direction:column; }
        .sidebar { width:100%; min-height:auto; flex-direction:row; align-items:center; padding: 12px 14px; }
        .brand { padding: 0; }
        .brand-sub { display:none; }
        .nav {
          flex-direction:row; flex:0 1 auto; margin-left:auto; min-width:0;
          overflow-x:auto; -webkit-overflow-scrolling:touch; gap:0;
        }
        .nav-btn { padding:8px 7px; flex-shrink:0; }
        .nav-btn .nav-label { display:none; }
        .nav-badge { margin-left:0; }
        .nav-divider { display:none; }
        .mobile-logout-btn { display:flex; }
        .sidebar-foot { display:none; }
        .content { padding: 18px 16px 50px; }
        .topbar { padding: 16px; }
        .public-header { padding: 16px; }
      }

      /* Tabulka výpůjček se na mobilu na výšku vodorovně roluje — klient
         zůstává "přilepený" vlevo, zbytek (pomůcka, data, cena, stav, akce)
         se posouvá pod ním. Na šířku (landscape) i na počítači zůstává
         tabulka úplně beze změny (border-collapse:collapse jako původně —
         se sticky nefunguje spolehlivě, proto se tu přepíná na separate). */
      @media (max-width: 720px) and (orientation: portrait) {
        .table { border-collapse:separate; border-spacing:0; }
        .table th:nth-child(1), .table td:nth-child(1) {
          position: sticky;
          left: 0;
          background: #fff;
          z-index: 2;
          white-space: normal;
          overflow-wrap: anywhere;
          width: 104px;
          min-width: 104px;
          max-width: 104px;
          box-shadow: 4px 0 6px -4px rgba(46,58,44,0.3);
        }
      }
    `}</style>
  );
}
